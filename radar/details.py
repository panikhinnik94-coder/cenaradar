# -*- coding: utf-8 -*-
"""Дополнительные сведения с карточки: характеристики товара и старая цена.

Technodom хранит их в JSON, из которого собирается страница, ITMag - в списке <dl>.
"""
import html
import json
import re

from . import parse

_NEXT = re.compile(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
_DL = re.compile(r'<dt[^>]*>(.*?)</dt>\s*<dd[^>]*>(.*?)</dd>', re.S)


def _clean(text):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', str(text)))).strip()


def next_product(page):
    """Описание товара из данных страницы на Next.js или пустой словарь."""
    m = _NEXT.search(page)
    try:
        return json.loads(m.group(1))['props']['pageProps']['initialState']['productInfoStore']['productInfo'] or {}
    except (AttributeError, KeyError, TypeError, ValueError):
        return {}


def technodom_extra(page, offer):
    """Старая цена есть только в данных страницы; доверяем ей, если совпала действующая цена."""
    info = next_product(page)
    if info.get('price') == offer['price']:
        old = parse.parse_price(info.get('oldPrice'))
        offer['old_price'] = old if old and old > offer['price'] else None
    return offer


parse.EXTRAS['technodom'] = technodom_extra


def pairs(page):
    """[(название характеристики, значение), ...] в том виде, как их показывает магазин."""
    result = []
    for group in next_product(page).get('attributes') or []:
        result += [(_clean(i.get('title', '')), _clean(i.get('value', ''))) for i in group.get('items') or []]
    if not result:
        result = [(_clean(a).rstrip(' :'), _clean(b)) for a, b in _DL.findall(page)]
    seen, unique = set(), []
    for title, value in result:
        if title and value and title not in seen:
            seen.add(title)
            unique.append((title, value))
    return unique


# ---- Перевод названий магазинов в характеристики каталога --------------------------

def _number(text):
    m = re.search(r'\d+(?:[.,]\d+)?', text.replace('\u00a0', ' '))
    if not m:
        return None
    v = float(m.group(0).replace(',', '.'))
    return int(v) if v == int(v) else v


def _gigabytes(text):
    v = _number(text)
    return v * 1000 if v and re.search(r'tb|тб', text, re.I) and v < 100 else v


def _grams(text):
    v = _number(text)
    if v is None:
        return None
    return round(v * 1000) if re.search(r'кг|kg', text, re.I) or v < 5 else v


def _flag(text):
    if re.search(r'^(нет|no)\b|отсутств', text, re.I):
        return 0
    return 1


def _text(text):
    return text.replace('x', '×') if re.fullmatch(r'\d+\s*x\s*\d+', text) else text


# (характеристика, что искать в названии, чего в нем быть не должно, как прочитать значение)
RULES = [
    ('year', r'модельный год|год выпуска', None, _number),
    ('screen', r'диагональ', r'дополн|внешн|сложенн|см\b', _number),
    ('resolution', r'разрешение', r'камер|видео|фронт|сенсор|матрицы фото', _text),
    ('refresh', r'частота обновления|частота развертки', None, _number),
    ('matrix', r'тип матрицы|технология экрана|тип экрана|тип дисплея', None, _text),
    ('cpu', r'^модель процессора|^процессор|серия процессора|чип', r'количество|частота', _text),
    ('cores', r'количество ядер', r'граф|gpu|видео', _number),
    ('ram', r'оперативн', r'тип|макс|слот|частота', _gigabytes),
    ('storage', r'встроенн\w* памят|объем (ssd|накопител|памяти|встроенной)|емкость (ssd|накопителя)', r'тип|макс|карт', _gigabytes),
    ('gpu', r'видеокарт|графическ', r'объем|тип|памят', _text),
    ('camera', r'основная камера|разрешение основной', r'апертур|видео', _number),
    ('camera_all', r'основная камера', r'апертур|видео', _text),
    ('front', r'фронтальн', r'апертур|видео', _number),
    ('video', r'запись видео|видеосъемк', None, _text),
    ('battery', r'(емкость|ёмкость) (аккумулятора|батареи)', r'кейс|футляр|вт', _number),
    ('hours', r'время (автономной )?работы|время прослушивания', r'кейс|футляр', _number),
    ('hours_case', r'время.*(кейс|футляр)', None, _number),
    ('fast_charge', r'быстрая зарядка', None, _flag),
    ('wireless_charge', r'беспроводная зарядка', None, _flag),
    ('noise', r'шумоподавлен', r'микрофон', _flag),
    ('power', r'мощность (звука|динамик|звучания)|выходная мощность|^мощность', r'потреб', _number),
    ('hdr', r'\bhdr\b', None, _text),
    ('smart', r'smart tv|операционная система tv', None, _text),
    ('hdmi', r'hdmi', r'arc|версия|кабель', _number),
    ('case_size', r'размер корпуса|размер часов|диаметр корпуса', None, _number),
    ('height', r'^высота', r'подставк|упаковк|см', _number),
    ('width', r'^ширина', r'подставк|упаковк|см', _number),
    ('thickness', r'^толщина|^глубина', r'подставк|упаковк|см', _number),
    ('weight', r'^вес', r'упаковк|брутто|подставк|кейс', _grams),
    ('protection', r'защита от|степень защиты|водозащит|влагозащит', r'экран|стекл', _text),
    ('sim', r'sim-карт|тип sim', r'количество', _text),
    ('os', r'операционная система', r'верси', _text),
    ('network', r'поддержка сетей|стандарт связи|поддержка 5g', None, _text),
    ('bluetooth', r'bluetooth', None, _text),
]


def specs(page, wanted):
    """Характеристики каталога, которые удалось прочитать на карточке: {id: значение}."""
    found = {}
    for title, value in pairs(page):
        low = title.lower()
        for spec, need, avoid, read in RULES:
            if spec in found or spec not in wanted or not re.search(need, low) or (avoid and re.search(avoid, low)):
                continue
            v = read(value + (' кг' if spec == 'weight' and re.search(r',\s*кг', low) else ''))
            if v not in (None, ''):
                found[spec] = v
    return found
