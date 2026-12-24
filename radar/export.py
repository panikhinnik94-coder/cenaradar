# -*- coding: utf-8 -*-
"""Выгрузка из базы данных: данные для страниц сайта, открытый JSON API, таблицы CSV и ленты Atom."""
import csv
import html
import io
import json

LAST_EVENTS = 400
LAST_RUNS = 90


def rows(con, sql, *args):
    return [dict(r) for r in con.execute(sql, args)]


# ---- Данные для страниц сайта -------------------------------------------------

def site_data(con, site):
    """Все, что нужно страницам, кроме полной истории цен."""
    specs = {}
    for r in con.execute('SELECT product_id, spec_id, value_num, value_text FROM product_specs'):
        value = r['value_text'] if r['value_num'] is None else r['value_num']
        if isinstance(value, float) and value == int(value):
            value = int(value)
        specs.setdefault(r['product_id'], {})[r['spec_id']] = value
    products = rows(con, 'SELECT p.id, p.title, b.name AS brand, p.category_id AS category, '
                         'substr(p.added_at, 1, 10) AS added FROM products p JOIN brands b ON b.id = p.brand_id '
                         'WHERE p.active = 1 ORDER BY b.name, p.title')
    for p in products:
        p['specs'] = specs.get(p['id'], {})
    used = {p['category'] for p in products}
    offers = rows(con, 'SELECT o.product_id AS product, o.shop_id AS shop, o.url, o.page_title AS name, o.price, '
                       'o.old_price AS old, o.availability AS av, o.return_days AS ret, o.status, '
                       'o.checked_at AS checked, o.ok_at AS ok, '
                       'coalesce(julianday((SELECT max(ok_at) FROM offers)) - julianday(o.ok_at) <= 3, 0) AS fresh '
                       'FROM offers o JOIN products p ON p.id = o.product_id JOIN shops s ON s.id = o.shop_id '
                       "WHERE o.active = 1 AND p.active = 1 AND s.status <> 'unsupported' "
                       'ORDER BY o.product_id, o.price')
    last_run = con.execute('SELECT max(id) FROM runs').fetchone()[0]
    rates = {r['currency']: r['tenge'] for r in con.execute(
        'SELECT currency, tenge FROM rates WHERE day = (SELECT max(day) FROM rates)')}
    rates_day = con.execute('SELECT max(day) FROM rates').fetchone()[0]
    return {
        'site': site['url'],
        'repo': site['repo'],
        'updated': con.execute('SELECT max(ok_at) FROM offers').fetchone()[0],
        'since': con.execute('SELECT min(seen_from) FROM price_points').fetchone()[0],
        'shops': [{'id': r['id'], 'name': r['name'], 'name_in': r['name_in'], 'site': r['site'], 'status': r['status'],
                   'method': r['method'],
                   'note': {'ru': r['note_ru'], 'kk': r['note_kk'], 'en': r['note_en']}}
                  for r in con.execute('SELECT * FROM shops ORDER BY position')],
        'categories': [{'id': r['id'], 'ru': r['title_ru'], 'kk': r['title_kk'], 'en': r['title_en']}
                       for r in con.execute('SELECT * FROM categories ORDER BY position') if r['id'] in used],
        'specs': [{'id': r['id'], 'ru': r['title_ru'], 'kk': r['title_kk'], 'en': r['title_en'],
                   'unit': r['unit'], 'kind': r['kind'], 'better': r['better']}
                  for r in con.execute('SELECT * FROM specs ORDER BY position')],
        'products': products,
        'offers': offers,
        'events': rows(con, 'SELECT e.id, o.product_id AS product, o.shop_id AS shop, e.at, e.kind, '
                            'e.price_was AS was, e.price_now AS now FROM events e '
                            'JOIN offers o ON o.id = e.offer_id JOIN products p ON p.id = o.product_id '
                            'WHERE p.active = 1 ORDER BY e.at DESC, e.id DESC LIMIT ?', LAST_EVENTS),
        'runs': rows(con, 'SELECT * FROM runs WHERE finished IS NOT NULL ORDER BY id DESC LIMIT ?', LAST_RUNS),
        'errors': rows(con, 'SELECT o.product_id AS product, o.shop_id AS shop, r.status, r.detail '
                            'FROM run_errors r JOIN offers o ON o.id = r.offer_id WHERE r.run_id = ?', last_run),
        'rates': dict(rates, day=rates_day) if rates else None,
    }


AV_CODE = {'out_of_stock': 0, 'in_stock': 1, 'preorder': 2, 'unknown': 3}


def history(con):
    """{'товар:магазин': [[с какого времени, по какое, цена, наличие, старая цена], ...]}"""
    result = {}
    for r in con.execute('SELECT o.product_id, o.shop_id, h.* FROM price_points h '
                         'JOIN offers o ON o.id = h.offer_id JOIN products p ON p.id = o.product_id '
                         'WHERE p.active = 1 ORDER BY o.id, h.seen_from, h.id'):
        point = [r['seen_from'][:16], r['seen_to'][:16], r['price'], AV_CODE[r['availability']]]
        if r['old_price']:
            point.append(r['old_price'])
        result.setdefault('%s:%s' % (r['product_id'], r['shop_id']), []).append(point)
    return result


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


# ---- Открытый API: готовые файлы JSON -----------------------------------------

def api_files(con, site):
    """{путь: содержимое} для папки api/v1."""
    data = site_data(con, site)
    hist = history(con)
    names = {s['id']: s['name'] for s in data['shops']}
    best = {r['product_id']: dict(r) for r in con.execute('SELECT * FROM v_best_prices')}
    meta = {'updated': data['updated'], 'currency': 'KZT'}

    def brief(p):
        b = best.get(p['id'])
        return {'id': p['id'], 'title': p['title'], 'brand': p['brand'], 'category': p['category'],
                'best_price': b and b['best_price'], 'worst_price': b and b['worst_price'],
                'spread': b and b['spread'], 'shops_in_stock': b['shops_in_stock'] if b else 0,
                'details': 'products/%s.json' % p['id']}

    files = {'products.json': dict(meta, products=[brief(p) for p in data['products']])}
    for p in data['products']:
        offers = []
        for o in data['offers']:
            if o['product'] != p['id'] or o['price'] is None:
                continue
            offers.append({
                'shop': o['shop'], 'shop_name': names[o['shop']], 'price': o['price'], 'old_price': o['old'],
                'availability': o['av'], 'confirmed_at': o['ok'], 'fresh': bool(o['fresh']), 'url': o['url'],
                'history': [{'from': h[0], 'to': h[1], 'price': h[2],
                             'availability': next(k for k, v in AV_CODE.items() if v == h[3]),
                             'old_price': h[4] if len(h) > 4 else None}
                            for h in hist.get('%s:%s' % (p['id'], o['shop']), [])]})
        files['products/%s.json' % p['id']] = dict(meta, **dict(brief(p), specs=p['specs'], offers=offers))
        files['products/%s.json' % p['id']].pop('details')
    files['shops.json'] = dict(meta, shops=[
        {k: s[k] for k in ('id', 'name', 'site', 'status', 'method')} for s in data['shops']],
        rating=rows(con, 'SELECT * FROM v_shop_rating'))
    files['changes.json'] = dict(meta, changes=data['events'])
    files['runs.json'] = dict(meta, runs=data['runs'], last_errors=data['errors'])
    files['rates.json'] = dict(meta, rates=rows(con, 'SELECT * FROM rates ORDER BY day DESC, currency LIMIT 400'))
    files['openapi.json'] = openapi(site, [p['id'] for p in data['products']])
    return files


def openapi(site, ids):
    def get(path, summary, **extra):
        return {path: {'get': dict({'summary': summary, 'responses': {
            '200': {'description': 'OK', 'content': {'application/json': {'schema': {'type': 'object'}}}}}}, **extra)}}
    paths = {}
    paths.update(get('/products.json', 'Все товары с лучшей ценой и разницей между магазинами'))
    paths.update(get('/products/{id}.json', 'Один товар: характеристики, предложения магазинов и история цен',
                     parameters=[{'name': 'id', 'in': 'path', 'required': True,
                                  'schema': {'type': 'string', 'enum': ids}}]))
    paths.update(get('/shops.json', 'Магазины и их место по ценам'))
    paths.update(get('/changes.json', 'Последние изменения цен и наличия'))
    paths.update(get('/runs.json', 'Журнал запусков сборщика'))
    paths.update(get('/rates.json', 'Официальные курсы валют'))
    return {'openapi': '3.1.0',
            'info': {'title': 'ЦенаРадар', 'version': '1',
                     'description': 'Готовые файлы JSON, которые обновляются после каждого сбора цен. Ключ не нужен.'},
            'servers': [{'url': site['url'] + 'api/v1'}], 'paths': paths}


# ---- Таблицы CSV ---------------------------------------------------------------

def csv_text(header, records):
    """CSV, который без вопросов открывает русский Excel: точка с запятой и BOM."""
    out = io.StringIO()
    w = csv.writer(out, delimiter=';', lineterminator='\r\n')
    w.writerow(header)
    w.writerows(records)
    return '\ufeff' + out.getvalue()


def csv_files(con):
    return {
        'prices.csv': csv_text(
            ['Товар', 'Бренд', 'Магазин', 'Цена, тг', 'Старая цена, тг', 'Наличие', 'Подтверждена', 'Ссылка'],
            con.execute('SELECT product, brand, shop, price, old_price, availability, ok_at, url '
                        'FROM v_offers ORDER BY brand, product, price').fetchall()),
        'history.csv': csv_text(
            ['Товар', 'Магазин', 'Впервые', 'Последний раз', 'Цена, тг', 'Старая цена, тг', 'Наличие'],
            con.execute('SELECT p.title, s.name, h.seen_from, h.seen_to, h.price, h.old_price, h.availability '
                        'FROM price_points h JOIN offers o ON o.id = h.offer_id '
                        'JOIN products p ON p.id = o.product_id JOIN shops s ON s.id = o.shop_id '
                        'ORDER BY p.title, s.name, h.seen_from').fetchall()),
        'changes.csv': csv_text(
            ['Время', 'Товар', 'Магазин', 'Событие', 'Было, тг', 'Стало, тг', 'Разница, тг', 'Разница, %'],
            con.execute('SELECT at, product, shop, kind, price_was, price_now, delta, delta_pct '
                        'FROM v_price_changes ORDER BY at DESC').fetchall()),
    }


# ---- Ленты Atom ----------------------------------------------------------------

def feed(title, self_url, page_url, updated, entries):
    e = html.escape
    out = ['<?xml version="1.0" encoding="utf-8"?>', '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ru">',
           '<title>%s</title>' % e(title), '<id>%s</id>' % e(self_url), '<updated>%s</updated>' % updated,
           '<link rel="self" href="%s"/>' % e(self_url), '<link href="%s"/>' % e(page_url),
           '<author><name>ЦенаРадар</name></author>']
    for item in entries:
        out.append('<entry><title>%s</title><id>%s</id><updated>%s</updated><link href="%s"/>'
                   '<summary>%s</summary></entry>' % tuple(e(str(x)) for x in item))
    out.append('</feed>')
    return '\n'.join(out) + '\n'


def money(value):
    return '{:,}'.format(value).replace(',', '\u00a0') + '\u00a0₸'


def feed_files(con, site):
    """Общая лента изменений и отдельная лента каждого товара."""
    data = site_data(con, site)
    shops = {s['id']: s['name_in'] or s['name'] for s in data['shops']}
    titles = {p['id']: p['title'] for p in data['products']}

    def entry(ev):
        page = '%sp/%s.html' % (site['url'], ev['product'])
        title, shop, now = titles[ev['product']], shops[ev['shop']], money(ev['now'])
        if ev['kind'] == 'price_down':
            text = '%s: в %s подешевел на %s' % (title, shop, money(ev['was'] - ev['now']))
        elif ev['kind'] == 'price_up':
            text = '%s: в %s подорожал на %s' % (title, shop, money(ev['now'] - ev['was']))
        elif ev['kind'] == 'in_stock':
            text = '%s: снова в наличии в %s' % (title, shop)
        elif ev['kind'] == 'gone':
            text = '%s: закончился в %s' % (title, shop)
        else:
            text = '%s: новое предложение в %s' % (title, shop)
        was = ', раньше %s' % money(ev['was']) if ev['was'] and ev['was'] != ev['now'] else ''
        return (text, '%s#event-%d' % (page, ev['id']), ev['at'], page, 'Цена сейчас %s%s.' % (now, was))

    changes = [ev for ev in data['events'] if ev['kind'] != 'new']
    files = {'feed.xml': feed('ЦенаРадар: изменения цен', site['url'] + 'feed.xml', site['url'] + 'changes.html',
                              data['updated'], [entry(ev) for ev in changes[:100]])}
    for pid, title in titles.items():
        path = 'feeds/%s.xml' % pid
        files[path] = feed('ЦенаРадар: ' + title, site['url'] + path, '%sp/%s.html' % (site['url'], pid),
                           data['updated'], [entry(ev) for ev in data['events'] if ev['product'] == pid][:50])
    return files
