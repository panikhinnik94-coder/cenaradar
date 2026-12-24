# -*- coding: utf-8 -*-
"""Поиск ссылок на товары по картам сайтов (sitemap.xml).

Карта дает только адреса страниц. Подходящие по словам адреса открываются, и ссылка попадает
в каталог, если название на странице прошло ту же проверку модели, что и при обычном сборе.
Адреса карт и вид ссылок на карточки описаны в config/shops.json.
"""
import concurrent.futures
import gzip
import json
import os
import re
import urllib.parse
import urllib.request

from . import details, parse
from .fetcher import Fetcher

MAX_MAPS = 600
MAX_CANDIDATES = 5
SLOW = 10          # если магазин просит паузу больше, проверяем меньше карточек


class MapFetcher(Fetcher):
    """Карты сайтов часто лежат в сжатом виде (.xml.gz)."""

    def _get(self, url):
        req = urllib.request.Request(url, headers={'User-Agent': self.ua, 'Accept': '*/*', 'Accept-Language': 'ru-KZ,ru;q=0.9'})
        with urllib.request.urlopen(req, timeout=max(self.timeout, 60)) as r:
            body = r.read()
            while body[:2] == b'\x1f\x8b':
                body = gzip.decompress(body)
            return r.status, body.decode('utf-8', errors='replace')


def links(text):
    return [m.replace('&amp;', '&') for m in re.findall(r'<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)', text)]


def card_urls(fetcher, shop, log=print):
    """Все адреса карточек товаров из карт одного магазина."""
    todo = list(shop.get('maps') or fetcher.robots(shop['site']).site_maps() or [urllib.parse.urljoin(shop['site'], '/sitemap.xml')])
    seen, cards, card = set(), set(), re.compile(shop.get('card', '/'))
    never = re.compile(shop['never']) if shop.get('never') else None     # например, витринные образцы
    while todo and len(seen) < MAX_MAPS:
        url = todo.pop(0)
        if url in seen or (shop.get('skip') and shop['skip'] in url):
            continue
        seen.add(url)
        status, text = fetcher.fetch(url)
        if text is None:
            log('  карта %s: %s' % (url, status))
            continue
        for u in links(text):
            if re.search(r'\.xml(\.gz)?$', u):
                todo.append(u)
                continue
            if shop.get('drop'):                      # адреса с городом приводим к общему виду
                u = u.replace(shop['drop'] + '/', '/', 1)
            if card.search(urllib.parse.urlsplit(u).path) and not (never and never.search(u)):
                cards.add(u)
    log('  карт прочитано %d, карточек %d' % (len(seen), len(cards)))
    return cards


def slug_fits(url, must, never):
    """Грубый отбор по адресу: в нем слова бывают слеплены («8256gb6750»), поэтому ищем вхождения."""
    slug = urllib.parse.unquote(urllib.parse.urlsplit(url).path).lower()
    words = re.split(r'[^a-zа-я0-9]+', slug)
    glued = re.sub(r'[^a-zа-я0-9]+', '', slug)
    return all(parse.normalize(w).replace(' ', '') in glued for w in must) and \
        not any(parse.normalize(w) in words for w in never)


def find(fetcher, shop, cards, product, log=print):
    """Лучшая карточка для товара: сначала в наличии, потом более дешевая. None, если не нашлось."""
    must, never = product['match'], product.get('exclude', [])
    fits = sorted((u for u in cards if slug_fits(u, must, never)), key=lambda u: (len(u), u))
    limit = MAX_CANDIDATES if fetcher.delay_for(shop['site']) <= SLOW else 2
    best, wrong = None, []
    for url in fits[:limit]:
        status, page = fetcher.fetch(url)
        offer = parse.extract(page, shop['id']) if page else None
        if not offer:
            wrong.append(str(status))
            continue
        if not parse.matches(offer['name'], must, never):
            wrong.append(offer['name'])
            continue
        rank = (offer['availability'] != 'in_stock', offer['price'])
        if best is None or rank < best[0]:
            best = (rank, {'url': url, 'offer': offer, 'pairs': details.pairs(page)})
    log('  %-18s адресов %-3d %s' % (product['id'], len(fits), '%(price)d %(availability)s %(name)s' % best[1]['offer'] if best
                                    else 'не найден %s' % wrong[:2]))
    return best and best[1]


def wanted_products(catalog, wanted_path):
    """Товары каталога и новые товары из списка желаемых."""
    known = {p['id'] for p in catalog['products']}
    extra = []
    if os.path.exists(wanted_path):
        with open(wanted_path, encoding='utf-8') as f:
            extra = [dict(p, urls={}) for p in json.load(f) if p['id'] not in known]
    return catalog['products'] + extra


def run(catalog_path, catalog, wanted_path, make_fetcher, only_shops=None, only_products=None, log=print, dump=None, today=None):
    """Дополняет config/catalog.json найденными ссылками и недостающими характеристиками.
    Новый товар попадает в каталог, если его продают хотя бы два магазина: иначе сравнивать нечего."""
    products = [p for p in wanted_products(catalog, wanted_path) if not only_products or p['id'] in only_products]
    shops = [s for s in catalog['shops'] if s['status'] == 'active' and (not only_shops or s['id'] in only_shops)]
    spec_ids = {s['id'] for s in catalog['specs']}

    def visit(shop):
        fetcher, lines, found = make_fetcher(), [], {}
        cards = card_urls(fetcher, shop, lines.append)
        for p in products:
            if shop['id'] not in p['urls']:
                hit = find(fetcher, shop, cards, p, lines.append)
                if hit:
                    found[p['id']] = hit
        return shop['id'], found, lines

    raw = {}
    with concurrent.futures.ThreadPoolExecutor(len(shops) or 1) as pool:
        for shop_id, found, lines in pool.map(visit, shops):
            log('%s: найдено ссылок %d' % (shop_id, len(found)))
            for line in lines:
                log(line)
            for p in products:
                if p['id'] in found:
                    hit = found[p['id']]
                    p['urls'][shop_id] = hit['url']
                    raw.setdefault(p['id'], {})[shop_id] = hit
                    for spec, value in details.read_specs(hit['pairs'], spec_ids, p['category']).items():
                        p.setdefault('specs', {}).setdefault(spec, value)
    if dump:
        with open(dump, 'w', encoding='utf-8') as f:
            json.dump(raw, f, ensure_ascii=False, indent=1)
    known = {p['id'] for p in catalog['products']}
    fresh = [p for p in products if p['id'] not in known and len(p['urls']) >= 2]
    for p in fresh:
        p['added'] = today or p.get('added')
    catalog['products'].extend(fresh)
    save(catalog_path, catalog)
    log('Новых товаров: %d' % len(fresh))
    return 0


def save(path, catalog):
    """Каталог хранится так, чтобы в истории Git было видно каждую правку: одна запись - одна строка."""
    line = lambda x: json.dumps(x, ensure_ascii=False)
    parts = ['"%s": [\n  %s\n]' % (key, ',\n  '.join(map(line, catalog[key]))) for key in ('categories', 'specs')]
    items = []
    for p in catalog['products']:
        head = {k: p[k] for k in ('id', 'title', 'brand', 'category', 'added') if p.get(k)}
        items.append('  {' + ',\n   '.join([
            line(head)[1:-1],
            '"match": %s, "exclude": %s' % (line(p['match']), line(p.get('exclude', []))),
            '"specs": ' + line(p.get('specs', {})),
            '"urls": {%s}' % ',\n            '.join('%s: %s' % (line(k), line(v)) for k, v in p['urls'].items())]) + '}')
    parts.append('"products": [\n%s\n]' % ',\n'.join(items))
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('{\n' + ',\n'.join(parts) + '\n}\n')
