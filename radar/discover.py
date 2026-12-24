# -*- coding: utf-8 -*-
"""Поиск ссылок на товары по картам сайтов (sitemap.xml), адреса которых магазины указывают в robots.txt.

Карта дает только адреса страниц. Подходящие по словам адреса открываются, и ссылка попадает
в каталог, если название на странице прошло ту же проверку модели, что и при обычном сборе.
"""
import gzip
import re
import urllib.parse

from . import parse
from .fetcher import Fetcher

# как выглядит адрес карточки товара
CARD = {'technodom': '/p/', 'sulpak': '/g/', 'alser': '/p/', 'shopkz': '/offer/'}
MAX_MAPS = 60
MAX_CANDIDATES = 5


class MapFetcher(Fetcher):
    """Карты сайтов часто лежат в сжатом виде (.xml.gz)."""

    def _get(self, url):
        import urllib.request
        req = urllib.request.Request(url, headers={'User-Agent': self.ua, 'Accept': '*/*'})
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read()
            while body[:2] == b'\x1f\x8b':
                body = gzip.decompress(body)
            return r.status, body.decode('utf-8', errors='replace')


def card_urls(fetcher, shop, site, log=print):
    """Все адреса карточек товаров из карт одного магазина."""
    start = fetcher.robots(site).site_maps() or [urllib.parse.urljoin(site, '/sitemap.xml')]
    todo, seen, cards = list(start), set(), set()
    while todo and len(seen) < MAX_MAPS:
        url = todo.pop(0)
        if url in seen:
            continue
        seen.add(url)
        status, text = fetcher.fetch(url)
        if text is None:
            log('  карта %s: %s' % (url, status))
            continue
        links = [m.strip().replace('&amp;', '&') for m in re.findall(r'<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)', text)]
        if '<sitemapindex' in text:
            todo.extend(links)
        else:
            cards.update(u for u in links if CARD[shop] in u)
        log('  карта %s: ссылок %d, карточек всего %d' % (url, len(links), len(cards)))
    return cards


def slug_fits(url, must, never):
    """Грубый отбор по адресу: в нем слова бывают слеплены («8256gb6750»), поэтому ищем вхождения."""
    slug = urllib.parse.unquote(urllib.parse.urlsplit(url).path).lower()
    words = re.split(r'[^a-zа-я0-9]+', slug)
    return all(parse.normalize(w).replace(' ', '') in slug.replace('-', '') for w in must) and \
        not any(parse.normalize(w) in words for w in never)


def find(fetcher, shop, cards, product, log=print):
    """Лучшая карточка для товара: сначала в наличии, потом более дешевая. None, если не нашлось."""
    fits = sorted((u for u in cards if slug_fits(u, product['match'], product.get('exclude', []))), key=len)
    best = None
    for url in fits[:MAX_CANDIDATES]:
        status, page = fetcher.fetch(url)
        offer = parse.extract(page, shop) if page else None
        if not offer or not parse.matches(offer['name'], product['match'], product.get('exclude', [])):
            continue
        rank = (offer['availability'] != 'in_stock', offer['price'])
        if best is None or rank < best[0]:
            best = (rank, url, offer)
    log('  %-16s подходящих адресов %d, %s' % (product['id'], len(fits), best[1] if best else 'не найден'))
    return best and {'url': best[1], 'offer': best[2]}


def wanted_products(catalog, wanted_path):
    """Товары каталога, у которых есть не все магазины, и новые товары из списка желаемых."""
    import json
    import os
    known = {p['id'] for p in catalog['products']}
    extra = []
    if os.path.exists(wanted_path):
        with open(wanted_path, encoding='utf-8') as f:
            extra = [dict(p, urls={}) for p in json.load(f) if p['id'] not in known]
    return catalog['products'] + extra


def run(catalog_path, catalog, wanted_path, make_fetcher, only_shops=None, only_products=None, log=print):
    """Дополняет config/catalog.json найденными ссылками. Новый товар попадает в каталог,
    если его продают хотя бы два магазина: иначе сравнивать нечего."""
    import concurrent.futures
    products = [p for p in wanted_products(catalog, wanted_path) if not only_products or p['id'] in only_products]
    shops = [s for s in catalog['shops'] if s['status'] == 'active' and (not only_shops or s['id'] in only_shops)]

    def visit(shop):
        fetcher, lines = make_fetcher(), []
        cards = card_urls(fetcher, shop['id'], shop['site'], lines.append)
        found = {}
        for p in products:
            if shop['id'] not in p['urls']:
                hit = find(fetcher, shop['id'], cards, p, lines.append)
                if hit:
                    found[p['id']] = hit['url']
        return shop['id'], found, lines

    with concurrent.futures.ThreadPoolExecutor(len(shops) or 1) as pool:
        for shop_id, found, lines in pool.map(visit, shops):
            log('%s: найдено ссылок %d' % (shop_id, len(found)))
            for line in lines:
                log(line)
            for p in products:
                if p['id'] in found:
                    p['urls'][shop_id] = found[p['id']]
    known = {p['id'] for p in catalog['products']}
    fresh = [p for p in products if p['id'] not in known and len(p['urls']) >= 2]
    catalog['products'].extend(fresh)
    save(catalog_path, catalog)
    log('Новых товаров: %d' % len(fresh))
    return 0


def save(path, catalog):
    """Каталог хранится так, чтобы в истории Git было видно каждую правку: одна запись - одна строка."""
    import json
    parts = []
    for key in ('categories', 'specs'):
        parts.append('"%s": [\n  %s\n]' % (key, ',\n  '.join(json.dumps(x, ensure_ascii=False) for x in catalog[key])))
    items = []
    for p in catalog['products']:
        head = {k: p[k] for k in ('id', 'title', 'brand', 'category', 'added') if p.get(k)}
        lines = [json.dumps(head, ensure_ascii=False)[1:-1]]
        lines.append('"match": %s, "exclude": %s' % (json.dumps(p['match'], ensure_ascii=False),
                                                     json.dumps(p.get('exclude', []), ensure_ascii=False)))
        lines.append('"specs": ' + json.dumps(p.get('specs', {}), ensure_ascii=False))
        urls = ',\n            '.join('%s: %s' % (json.dumps(k), json.dumps(v, ensure_ascii=False))
                                       for k, v in p['urls'].items())
        lines.append('"urls": {%s}' % urls)
        items.append('  {' + ',\n   '.join(lines) + '}')
    parts.append('"products": [\n%s\n]' % ',\n'.join(items))
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('{\n' + ',\n'.join(parts) + '\n}\n')
