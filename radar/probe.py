# -*- coding: utf-8 -*-
"""Проверка, можно ли подключить магазин: пускает ли robots.txt, есть ли карта сайта
и находится ли цена в исходном HTML карточки товара."""
import re
import urllib.error
import urllib.parse

from . import parse

MAX_MAPS = 40


def sample_cards(fetcher, site, words, limit, log):
    """Несколько адресов карточек из карты сайта, в которых встречаются слова words."""
    todo = list(fetcher.robots(site).site_maps() or [urllib.parse.urljoin(site, '/sitemap.xml')])
    seen, total, cards = set(), 0, []
    while todo and len(seen) < MAX_MAPS and len(cards) < limit:
        url = todo.pop(0)
        if url in seen:
            continue
        seen.add(url)
        status, text = fetcher.fetch(url)
        if text is None:
            log('  карта %s: %s' % (url, status))
            continue
        links = [m.strip().replace('&amp;', '&') for m in
                 re.findall(r'<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)', text)]
        if '<sitemapindex' in text:
            goods = [u for u in links if re.search(r'product|goods|item|offer|tovar|catalog', u, re.I)]
            todo = goods + [u for u in links if u not in goods] + todo
            log('  карта %s: вложенных карт %d' % (url, len(links)))
            continue
        total += len(links)
        slug = lambda u: urllib.parse.unquote(urllib.parse.urlsplit(u).path).lower()
        cards += [u for u in links if any(all(w in slug(u) for w in group) for group in words)]
    log('  просмотрено карт %d, ссылок %d, подходящих %d' % (len(seen), total, len(cards)))
    return cards[:limit]


def shop(fetcher, site, words=(('iphone', '17', '256'), ('galaxy', 's26'), ('iphone', '16')), limit=3, log=print):
    """Возвращает число карточек, с которых удалось прочитать цену."""
    site = site.rstrip('/')
    log('%s' % site)
    try:
        status, text = fetcher._get(site + '/robots.txt')
        log('  robots.txt: %s, строк %d, пауза %.0f с' % (status, text.count('\n') + 1, fetcher.delay_for(site)))
    except urllib.error.HTTPError as e:
        log('  robots.txt: HTTP %d' % e.code)
        if e.code not in (404, 410):
            return 0
    except Exception as e:
        log('  robots.txt: %s' % type(e).__name__)
        return 0
    good = 0
    for url in sample_cards(fetcher, site, words, limit, log):
        good += card(fetcher, url, log) is not None
    log('  карточек с ценой: %d' % good)
    return good


def card(fetcher, url, log=print):
    """Что сборщик видит на странице товара."""
    status, page = fetcher.fetch(url)
    offer = parse.extract(page, None) if page else None
    if offer is None:
        log('  %s %s: %s' % (status, url, 'цены в HTML нет' if page else 'страница не получена'))
        return None
    log('  %s %s\n      %s | %s %s | %s | %s' % (status, url, offer['name'], offer['price'], offer['currency'],
                                               offer['availability'], offer['source']))
    return offer
