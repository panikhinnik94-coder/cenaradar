# -*- coding: utf-8 -*-
"""Проверка заявки посетителя: открывает присланные ссылки и пишет ответ для Issues.

Текст заявки приходит от постороннего человека, поэтому открываются только ссылки
на сайты магазинов из config/shops.json, а в ответ не попадает разметка из чужих страниц.
"""
import re

from . import catalog, parse
from .export import money

MAX_LINKS = 8
STOCK = {'in_stock': 'в наличии', 'out_of_stock': 'нет в наличии', 'preorder': 'под заказ', 'unknown': 'наличие не указано'}


def links(text, shops):
    """[(магазин, ссылка), ...] без повторов."""
    hosts = {catalog.host(s['site']): s for s in shops}
    result = []
    for url in re.findall(r'https://[^\s<>"\')\]]+', text or ''):
        shop = hosts.get(catalog.host(url))
        if shop and all(url != u for _, u in result):
            result.append((shop, url))
    return result[:MAX_LINKS]


def plain(text):
    """Чужой текст без разметки и упоминаний."""
    return re.sub(r'[|`<>\[\]*_@#\\\r\n]+', ' ', str(text)).strip()[:160]


def answer(body, shops, make_fetcher):
    found = links(body, shops)
    if not found:
        names = ', '.join(s['name'] for s in shops if s['status'] != 'unsupported')
        return ('В заявке нет ссылок на магазины, которые сравнивает сайт. '
                'Пришлите ссылку на карточку товара. Подходят: %s.' % names)
    fetcher, rows, good = make_fetcher(), [], 0
    for shop, url in found:
        if shop['status'] == 'unsupported':
            rows.append((shop['name'], 'магазин не подключен', ''))
            continue
        if shop['status'] == 'home':
            rows.append((shop['name'], 'проверяется только вручную', ''))
            continue
        status, page = fetcher.fetch(url)
        offer = parse.extract(page, shop['id']) if page else None
        if not offer:
            rows.append((shop['name'], 'цену прочитать не удалось (%s)' % plain(status), ''))
            continue
        good += 1
        rows.append((shop['name'], plain(offer['name']), '%s, %s' % (money(offer['price']), STOCK[offer['availability']])))
    table = '\n'.join('| %s | %s | %s |' % r for r in rows)
    end = ('Ссылки рабочие, модель можно добавить в каталог.' if good > 1 else
           'Цена нашлась только в одном магазине. Чтобы было что сравнивать, пришлите ссылку еще на один.' if good else
           'Ни по одной ссылке цену прочитать не удалось.')
    return 'Проверил ссылки.\n\n| Магазин | Что на странице | Цена |\n|---|---|---|\n%s\n\n%s' % (table, end)
