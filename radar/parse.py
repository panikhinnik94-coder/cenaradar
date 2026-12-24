# -*- coding: utf-8 -*-
"""Извлечение цены из страницы товара.

Основной источник - разметка schema.org (JSON-LD) типа Product/Offer, которую магазины
размещают для поисковых систем. Она стандартна, поэтому один парсер подходит
для разных магазинов. Дополнительно поддержаны микроразметка itemprop и мета-теги.
"""
import html
import json
import re

# Тип скрипта бывает записан с закодированным "+": application/ld&#x2B;json (Sulpak)
_LD_RE = re.compile(
    r'<script[^>]*type\s*=\s*["\']application/ld(?:\+|&#x2B;|&#43;|&plus;)json'
    r'["\'][^>]*>(.*?)</script>', re.S | re.I)
_TRAILING_COMMA = re.compile(r',\s*([}\]])')

AVAILABILITY = {
    'instock': 'in_stock', 'instoreonly': 'in_stock', 'onlineonly': 'in_stock',
    'limitedavailability': 'in_stock',
    'preorder': 'preorder', 'backorder': 'preorder',
    'outofstock': 'out_of_stock', 'soldout': 'out_of_stock',
    'discontinued': 'out_of_stock',
}


def parse_price(value):
    """'699 890' / '28900' / 699890 / '1 234,00' -> целое число тенге или None."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(round(value)) if value > 0 else None
    s = re.sub(r'[\s  ₸]|KZT|тг\.?', '', str(value), flags=re.I)
    if not s:
        return None
    # отбрасываем дробную часть: последний разделитель с 1-2 цифрами после него
    s = re.sub(r'[.,]\d{1,2}$', '', s)
    s = re.sub(r'[.,]', '', s)
    return int(s) if s.isdigit() and int(s) > 0 else None


def _loads(text):
    text = text.strip().replace('<!--', '').replace('-->', '')
    text = text.replace('//<![CDATA[', '').replace('//]]>', '')
    for candidate in (text, _TRAILING_COMMA.sub(r'\1', text)):
        try:
            return json.loads(candidate)
        except ValueError:
            continue
    return None


def jsonld_objects(page):
    """Все объекты JSON-LD страницы (с учетом @graph и массивов)."""
    out = []
    for raw in _LD_RE.findall(page):
        data = _loads(raw)
        stack = [data]
        while stack:
            item = stack.pop()
            if isinstance(item, list):
                stack.extend(item)
            elif isinstance(item, dict):
                out.append(item)
                if '@graph' in item:
                    stack.append(item['@graph'])
    return out


def _is_product(obj):
    t = obj.get('@type')
    types = t if isinstance(t, list) else [t]
    return any(isinstance(x, str) and x.lower() in ('product', 'productgroup')
               for x in types)


def _availability(value):
    key = str(value or '').rstrip('/').split('/')[-1].lower()
    return AVAILABILITY.get(key, 'unknown' if not key else 'unknown')


def _first_offer(offers):
    if isinstance(offers, list):
        offers = [o for o in offers if isinstance(o, dict)]
        def price_of(o):
            return parse_price(o.get('price') or o.get('lowPrice'))
        priced = [o for o in offers if price_of(o)]
        if priced:
            return min(priced, key=price_of)
        return offers[0] if offers else {}
    return offers if isinstance(offers, dict) else {}


def from_jsonld(page):
    """Товар и предложение из JSON-LD или None."""
    for obj in jsonld_objects(page):
        if not _is_product(obj):
            continue
        offer = _first_offer(obj.get('offers'))
        price = parse_price(offer.get('price') or offer.get('lowPrice'))
        if not price:
            continue
        ship = (offer.get('shippingDetails') or {})
        if isinstance(ship, list):
            ship = ship[0] if ship else {}
        rate = (ship.get('shippingRate') or {}) if isinstance(ship, dict) else {}
        ret = offer.get('hasMerchantReturnPolicy') or {}
        if isinstance(ret, list):
            ret = ret[0] if ret else {}
        return {
            'name': html.unescape(str(obj.get('name') or '')).strip(),
            'price': price,
            'currency': offer.get('priceCurrency') or 'KZT',
            'availability': _availability(offer.get('availability')),
            'shipping': parse_price(rate.get('value'))
            if rate.get('value') not in (None, '') else None,
            'free_shipping': rate.get('value') in (0, '0', 0.0),
            'return_days': ret.get('merchantReturnDays')
            if isinstance(ret, dict) else None,
            'source': 'json-ld',
        }
    return None


_META_PRICE = re.compile(
    r'<meta[^>]+(?:property|itemprop|name)\s*=\s*'
    r'["\'](?:product:price:amount|price)["\'][^>]*'
    r'content\s*=\s*["\']([^"\']+)["\']', re.I)
_ITEMPROP_PRICE = re.compile(r'itemprop\s*=\s*["\']price["\'][^>]*?'
                             r'(?:content\s*=\s*["\']([^"\']+)["\'])?'
                             r'[^>]*>([^<]*)', re.I)
_TITLE = re.compile(r'<h1[^>]*>(.*?)</h1>', re.S | re.I)


def from_markup(page):
    """Запасной вариант: мета-теги или микроразметка itemprop=price."""
    m = _META_PRICE.search(page)
    price = parse_price(m.group(1)) if m else None
    if not price:
        m = _ITEMPROP_PRICE.search(page)
        if m:
            price = parse_price(m.group(1) or m.group(2))
    if not price:
        return None
    t = _TITLE.search(page)
    name = re.sub(r'<[^>]+>|\s+', ' ', t.group(1)).strip() if t else ''
    return {'name': html.unescape(name), 'price': price, 'currency': 'KZT',
            'availability': 'unknown', 'shipping': None, 'free_shipping': False,
            'return_days': None, 'source': 'markup'}


# ---- Дополнения по магазинам (только публичная разметка страницы) ----
_SULPAK_DIV = re.compile(r'<div[^>]+id="product-page"[^>]*>', re.I)


def sulpak_extra(page, offer):
    """Sulpak хранит скидку в атрибуте data-discount: старая цена = цена + скидка."""
    m = _SULPAK_DIV.search(page)
    if m:
        d = re.search(r'data-discount\s*=\s*"(\d+)"', m.group(0))
        if d:
            discount = int(d.group(1))
            offer['old_price'] = offer['price'] + discount if discount else None
    return offer


EXTRAS = {'sulpak': sulpak_extra}


def extract(page, shop_id=None):
    """Главная функция: цена и сведения о предложении со страницы товара."""
    offer = from_jsonld(page) or from_markup(page)
    if offer and shop_id in EXTRAS:
        offer = EXTRAS[shop_id](page, offer)
    return offer


# ---- Проверка, что страница соответствует нужной модели ----
# Чехлы и ремешки называются так же, как сама техника, а «SN:...» магазины пишут у уцененных вещей
NOT_GOODS = ('чехол', 'ремешок', 'пленка', 'накладка', 'кабель', 'держатель', 'переходник', 'амбушюры', 'муляж', 'уцененный',
             'уценка', 'sn', 'demo', 'dem', 'демо')


def normalize(text):
    t = str(text).lower().replace('ё', 'е')
    t = re.sub(r'(?<=[a-z0-9])\+(?![a-zа-я0-9])', ' plus', t)          # Galaxy S26+ и Galaxy S26 - разные модели
    t = re.sub(r'(\d+)\s*(gb|гб)\b', r'\1gb', t)
    t = re.sub(r'(\d+)\s*(tb|тб)\b', r'\1tb', t)
    t = re.sub(r'(\d+)\s*(mm|мм)\b', r'\1mm', t)
    t = re.sub(r'\b(\d+)(st|nd|rd|th)\b', r'\1', t)                  # AirPods Pro 3rd Generation
    return re.sub(r'[^a-zа-я0-9]+', ' ', t).strip()


def matches(name, keywords, exclude=()):
    """Проверка модели по названию на странице.

    keywords - слова, которые обязаны быть (['galaxy', 'a57', '256']);
    exclude - слова, которых быть не должно (для iPhone 17: ['pro', 'max', 'air']).
    Число совпадает и с единицей измерения: '256' == '256gb'.
    Подчеркивание означает, что слово пишут и слитно, и раздельно: 'fold_8' == 'Fold8' == 'Fold 8'.
    """
    tokens = normalize(name).split()
    text = ' %s ' % ' '.join(tokens)

    def has(k):
        k = normalize(k)
        if ' ' in k:
            return ' %s ' % k in text or k.replace(' ', '') in tokens
        return any(t == k or (t.startswith(k) and t[len(k):] in ('gb', 'tb', 'g'))
                   for t in tokens)

    extra = [k for k in NOT_GOODS if k not in keywords]
    return all(has(k) for k in keywords) and not any(has(k) for k in list(exclude) + extra)
