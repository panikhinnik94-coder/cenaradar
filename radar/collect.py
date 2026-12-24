# -*- coding: utf-8 -*-
"""Сбор цен: обход карточек товаров, проверка модели и запись в базу данных.

Магазины обходятся параллельно, каждый в своем потоке. Внутри одного магазина запросы
идут по очереди с паузой, которую требует robots.txt (но не меньше трех секунд).
"""
import json
import queue
import threading

from . import db, parse
from .fetcher import Fetcher

SUSPICIOUS_DROP = 0.45      # новая цена ниже 45 % прежней: похоже на платеж в рассрочку
SUSPICIOUS_RISE = 2.2


def plan(con, only=None, home=False, new=False):
    """Какие карточки проверять: {магазин: [предложение, ...]}.

    Некоторые магазины отвечают домашнему интернету, но не серверам GitHub. У них статус home,
    и без прямой просьбы (home или only) сборщик их не трогает."""
    words = {}
    for r in con.execute('SELECT product_id, word, kind FROM match_words'):
        words.setdefault(r['product_id'], {'must': [], 'never': []})[r['kind']].append(r['word'])
    result = {}
    for r in con.execute("SELECT o.id, o.product_id, o.shop_id, o.url FROM offers o "
                         "JOIN products p ON p.id = o.product_id JOIN shops s ON s.id = o.shop_id "
                         "WHERE o.active = 1 AND p.active = 1 AND (s.status = ? OR (? AND s.status <> 'unsupported')) "
                         'AND (NOT ? OR o.checked_at IS NULL) ORDER BY o.shop_id, o.product_id',
                         ('home' if home else 'active', bool(only), new)):
        if only and r['shop_id'] not in only:
            continue
        w = words.get(r['product_id'], {'must': [], 'never': []})
        result.setdefault(r['shop_id'], []).append(dict(r, must=w['must'], never=w['never']))
    return result


def check(fetcher, offer):
    """Загружает одну карточку. Возвращает (статус, подробность, данные предложения)."""
    status, page = fetcher.fetch(offer['url'])
    if page is None:
        if status == 'robots':
            return 'robots', None, None
        return ('http %s' % status if isinstance(status, int) else 'error'), str(status), None
    found = parse.extract(page, offer['shop_id'])
    if not found:
        return 'no price', None, None
    if not parse.matches(found['name'], offer['must'], offer['never']):
        return 'mismatch', found['name'][:200], None
    return 'ok', None, found


def last_point(con, offer_id):
    return con.execute('SELECT * FROM price_points WHERE offer_id = ? '
                       'ORDER BY seen_from DESC, id DESC LIMIT 1', (offer_id,)).fetchone()


def record(con, offer_id, run_id, at, found):
    """Записывает удачную проверку. Возвращает 'new', 'changed', 'same' или 'suspect'."""
    last = last_point(con, offer_id)
    price = found['price']
    if last is not None:
        if at < last['seen_to']:
            raise ValueError('проверка от %s старше последней записи %s' % (at, last['seen_to']))
        ratio = price / last['price']
        if not SUSPICIOUS_DROP <= ratio <= SUSPICIOUS_RISE:
            # резкому скачку верим только после второй проверки с той же ценой
            pending = con.execute('SELECT pending_price FROM offers WHERE id = ?', (offer_id,)).fetchone()[0]
            if pending != price:
                con.execute("UPDATE offers SET pending_price = ?, checked_at = ?, status = 'suspect', "
                            'fails = fails + 1 WHERE id = ?', (price, at, offer_id))
                return 'suspect'
    if 'old_price' in found:
        old = found['old_price']
    else:                       # магазин не сообщает старую цену: помним прежнюю, пока цена не изменилась
        old = last['old_price'] if last is not None and last['price'] == price else None
    if old is not None and old <= price:
        old = None
    availability = found.get('availability') or 'unknown'
    same = last is not None and (last['price'], last['old_price'], last['availability']) == (
        price, old, availability)
    if same:
        con.execute('UPDATE price_points SET seen_to = ? WHERE id = ?', (at, last['id']))
    else:
        con.execute('INSERT INTO price_points (offer_id, run_id, seen_from, seen_to, price, old_price, '
                    'availability) VALUES (?,?,?,?,?,?,?)',
                    (offer_id, run_id, at, at, price, old, availability))
    con.execute("UPDATE offers SET status = 'ok', checked_at = ?, ok_at = ?, fails = 0, "
                'pending_price = NULL, page_title = ?, return_days = coalesce(?, return_days) '
                'WHERE id = ?', (at, at, found.get('name'), found.get('return_days'), offer_id))
    if last is None:
        return 'new'
    return 'same' if same else 'changed'


def start_run(con, source, at):
    return con.execute('INSERT INTO runs (started, source) VALUES (?, ?)', (at, source)).lastrowid


def finish_run(con, run_id, at, totals):
    con.execute('UPDATE runs SET finished = ?, checked = ?, ok = ?, changed = ?, failed = ? WHERE id = ?',
                (at, totals['checked'], totals['ok'], totals['changed'], totals['failed'], run_id))
    con.commit()


def save_failure(con, run_id, offer_id, at, status, detail):
    con.execute('UPDATE offers SET status = ?, checked_at = ?, fails = fails + 1 WHERE id = ?',
                (status, at, offer_id))
    con.execute('INSERT OR REPLACE INTO run_errors VALUES (?,?,?,?)', (run_id, offer_id, status, detail))


def collect(con, only=None, source='manual', make_fetcher=Fetcher, clock=db.now, log=print, home=False, new=False):
    """Полный обход. Возвращает итоги запуска."""
    tasks = plan(con, only, home, new)
    if not tasks:                                  # пустой обход в журнал не пишем
        log('проверять нечего')
        return {'run_id': None, 'checked': 0, 'ok': 0, 'changed': 0, 'failed': 0}
    run_id = start_run(con, source, clock())
    con.commit()
    results = queue.Queue()

    def visit(shop, offers):
        fetcher = make_fetcher()
        for offer in offers:
            try:
                answer = check(fetcher, offer)
            except Exception as e:                 # ошибка разбора одной страницы не останавливает обход
                answer = ('error', '%s: %s' % (type(e).__name__, e), None)
            results.put((offer, answer))

    threads = [threading.Thread(target=visit, args=item, daemon=True) for item in tasks.items()]
    for t in threads:
        t.start()
    totals = {'run_id': run_id, 'checked': 0, 'ok': 0, 'changed': 0, 'failed': 0}
    for _ in range(sum(len(offers) for offers in tasks.values())):
        offer, (status, detail, found) = results.get()
        at = clock()
        if status == 'ok':
            outcome = record(con, offer['id'], run_id, at, found)
            if outcome == 'suspect':
                status, detail = 'suspect', str(found['price'])
                con.execute('INSERT OR REPLACE INTO run_errors VALUES (?,?,?,?)',
                            (run_id, offer['id'], status, detail))
            else:
                totals['ok'] += 1
                totals['changed'] += outcome in ('new', 'changed')
        else:
            save_failure(con, run_id, offer['id'], at, status, detail)
        totals['checked'] += 1
        totals['failed'] += status != 'ok'
        con.commit()
        log('{:<14} {:<10} {:<9} {}'.format(offer['product_id'], offer['shop_id'], status,
                                            found['price'] if found else (detail or '')))
    for t in threads:
        t.join()
    finish_run(con, run_id, clock(), totals)
    return totals


def import_points(con, path, log=print):
    """Загружает готовый срез цен из data/seed. Каждый момент проверки становится отдельным запуском."""
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    words = {}
    for r in con.execute('SELECT product_id, word, kind FROM match_words'):
        words.setdefault(r['product_id'], {'must': [], 'never': []})[r['kind']].append(r['word'])
    moments = {}
    for p in sorted(data['points'], key=lambda p: p['at']):
        moments.setdefault(p['at'][:10], []).append(p)
    count = 0
    for points in moments.values():
        run_id = start_run(con, data['source'], points[0]['at'])
        totals = {'checked': 0, 'ok': 0, 'changed': 0, 'failed': 0}
        for p in points:
            offer = con.execute('SELECT id FROM offers WHERE product_id = ? AND shop_id = ?',
                                (p['product'], p['shop'])).fetchone()
            w = words[p['product']]
            if offer is None or not parse.matches(p['name'], w['must'], w['never']):
                raise ValueError('срез %s: %s не подходит к товару %s' % (path, p['name'], p['product']))
            outcome = record(con, offer['id'], run_id, p['at'], p)
            totals['checked'] += 1
            totals['ok'] += 1
            totals['changed'] += outcome in ('new', 'changed')
            count += 1
        finish_run(con, run_id, points[-1]['at'], totals)
    log('%s: загружено цен %d' % (path, count))
    return count
