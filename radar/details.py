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
    if re.search(r'^(нет|no|без)\b|отсутств', text, re.I):
        return 0
    return 1


def _text(text):
    return text


def _resolution(text):
    m = re.search(r'(\d{3,4})\s*[xх×*]\s*(\d{3,4})', text)
    return '%s×%s' % tuple(sorted(m.groups(), key=int, reverse=True)) if m else None


def _cpu(text):
    text = re.sub(r'\s*(for Galaxy|\(SM\d+\))|^Qualcomm (?=Snapdragon)|N-series ', '', text).replace('MTK ', 'Dimensity ')
    if re.fullmatch(r'\d{4}', text):                     # «1610» без названия серии - это Exynos
        return 'Exynos ' + text
    return 'Apple ' + text if re.match(r'[AM]\d+\b', text) else text


def _gpu(text):
    return None if re.match(r'[AM]\d+\b', text) else text   # у Apple вместо видеокарты пишут процессор


def _cameras(text):
    return re.sub(r'\s*\+\s*', ' + ', text)


def _hours(text):
    v = _number(text)
    return v * 24 if v and re.search(r'дн|сут|day', text, re.I) else v


def _capacity(text):
    m = re.search(r'(\d[\d ]{2,5})\s*(?:м|m)', text.replace('\u00a0', ' ')) or re.search(r'(\d{3,5})', text)
    return int(m.group(1).replace(' ', '')) if m else None


def _version(text):
    m = re.search(r'\d\.\d', text)
    return m and m.group(0)


def _network(text):
    m = re.findall(r'([345])\s?G', text, re.I)
    return max(m) + 'G' if m else None


def _protection(text):
    m = re.search(r'IP\d\d|IPX\d', text, re.I)
    if m:
        return m.group(0).upper()
    m = re.search(r'(\d+)\s*[АA][ТT][МM]', text, re.I)
    return m and m.group(1) + ' ATM'


SYSTEMS = {'ios': 'iOS', 'ipad ос': 'iPadOS', 'ipados': 'iPadOS', 'watchos': 'watchOS', 'watch os': 'watchOS', 'webos': 'webOS',
           'harmony os': 'HarmonyOS', 'без ос': 'DOS'}


def _system(text):
    return SYSTEMS.get(text.lower(), re.sub(r'^Win\b', 'Windows', text))


def _video(text):
    m = re.search(r'([248])\s*[KК]\b', text, re.I)
    return m.group(1) + 'K' if m else 'Full HD' if re.search(r'full', text, re.I) else text


def _matrix(text):
    return 'OLED' if text.lower() == 'super retina xdr' else text        # так Apple называет свои OLED


# (характеристика, что искать в названии, чего в нем быть не должно, как прочитать значение).
# Если для характеристики несколько правил, главнее то, что выше.
RULES = [
    ('year', r'модельный год|год выпуска', None, _number),
    ('screen', r'диагональ', r'дополн|внешн|сложенн|см\b', _number),
    ('screen', r'размер дисплея', r'дополн|внешн|сложенн|см\b', _number),
    ('resolution', r'разрешение', r'камер|видео|фронт|сенсор|матрицы фото', _resolution),
    ('refresh', r'частота обновления|частота развертки', None, _number),
    ('matrix', r'тип дисплея|led дисплей', None, _matrix),
    ('matrix', r'тип матрицы|технология экрана|тип экрана', None, _matrix),
    ('cpu', r'^процессор$', None, _cpu),
    ('cpu', r'^модель процессора|^процессор|серия процессора|чип', r'количество|частота', _cpu),
    ('cores', r'количество ядер', r'граф|gpu|видео', _number),
    ('ram', r'оперативн', r'тип|макс|слот|частота', _gigabytes),
    ('storage', r'^ssd$|встроенн\w* памят|память устройства|объем (ssd|жесткого|накопител|памяти|встроенной)|емкость (ssd|накопителя)', r'тип|макс|карт', _gigabytes),
    ('gpu', r'дискретной видеокарты', r'объем|тип|памят', _gpu),
    ('gpu', r'встроенная видеокарта|^видеокарта|графический процессор', r'объем|тип|памят', _gpu),
    ('camera', r'основная камера|разрешение основной', r'апертур|видео', _number),
    ('camera_all', r'основная камера', r'апертур|видео', _cameras),
    ('front', r'фронтальн', r'апертур|видео', _number),
    ('video', r'запись видео|видеосъемк', None, _video),
    ('battery', r'(емкость|ёмкость) (аккумулятора|батареи)', r'кейс|футляр|вт|а/ч', _capacity),
    ('hours', r'время (автономной )?работы|время прослушивания', r'кейс|футляр', _hours),
    ('hours_case', r'время.*(кейс|футляр)', None, _hours),
    ('fast_charge', r'быстрая зарядка', None, _flag),
    ('wireless_charge', r'беспроводная зарядка', None, _flag),
    ('noise', r'шумоподавлен|уровень шума', r'микрофон', _flag),
    ('power', r'мощность (звука|динамик|звучания)|выходная мощность|^мощность', r'потреб', _number),
    ('hdr', r'\bhdr\b', None, _flag),
    ('smart', r'smart tv', None, _flag),
    ('hdmi', r'hdmi', r'arc|версия|кабель', _number),
    ('case_size', r'размер корпуса|размер часов|диаметр корпуса', None, _number),
    ('height', r'^высота', r'подставк|упаковк|см', _number),
    ('width', r'^ширина', r'подставк|упаковк|см', _number),
    ('thickness', r'^толщина|^глубина', r'подставк|упаковк|см', _number),
    ('weight', r'^вес', r'упаковк|брутто|подставк|кейс', _grams),
    ('protection', r'защита от|степень защиты|водозащит|влагозащит|чувствительность к нажатию', r'экран|стекл', _protection),
    ('os', r'операционная система', r'верси', _system),
    ('network', r'поддержка сетей|стандарт связи|поддержка 5g', None, _network),
    ('bluetooth', r'bluetooth', None, _version),
]


def _sim(found_pairs):
    """Вид и количество SIM-карт магазины пишут в разных строках."""
    rows = [(t.lower(), v) for t, v in found_pairs if 'sim' in t.lower()]
    text = ' '.join(v for _, v in rows).lower()
    count = max([int(n) for t, v in rows if 'количество' in t for n in re.findall(r'\d', v)] or [1])
    kinds = [name for name, sign in (('Nano-SIM', 'nano'), ('eSIM', 'esim')) if sign in text]
    if len(kinds) == 1 and count > 1:
        return '%d × %s' % (count, kinds[0])
    return ', '.join(kinds) or ('%d SIM' % count if count > 1 else None)


def _size(found_pairs, category):
    """«149.6 x 71.5 x 7.9»: порядок сторон у магазинов разный, поэтому смотрим на величину."""
    text = next((v for t, v in found_pairs if re.search(r'размеры без упаковки|^габариты', t, re.I)), '')
    sides = sorted((float(x.replace(',', '.')) for x in re.findall(r'\d+(?:[.,]\d+)?', text)[:3]), reverse=True)
    if len(sides) != 3:
        return {}
    big, middle, small = (int(v) if v == int(v) else v for v in sides)
    if category in ('smartphone', 'tablet'):
        return {'height': big, 'width': middle, 'thickness': small}
    if category == 'laptop':
        return {'width': big, 'thickness': small}
    return {'thickness': small} if category == 'watch' else {'width': big} if category == 'tv' else {}


def read_specs(found_pairs, wanted, category=None):
    """Характеристики каталога, которые удалось понять: {id: значение}."""
    found = {}
    for spec, need, avoid, read in RULES:
        if spec in found or spec not in wanted:
            continue
        for title, value in found_pairs:
            low = title.lower()
            if not re.search(need, low) or (avoid and re.search(avoid, low)):
                continue
            v = read(value + (' кг' if spec == 'weight' and re.search(r',\s*кг', low) else ''))
            if v not in (None, ''):
                found[spec] = v
                break
    version = next((v for t, v in found_pairs if re.search(r'версия операционной', t, re.I)), '')
    if found.get('os') and re.fullmatch(r'\d+', version):
        found['os'] += ' ' + version
    extra = dict(_size(found_pairs, category), sim=_sim(found_pairs))
    for spec, v in extra.items():
        if v and spec in wanted:
            found.setdefault(spec, v)
    if category in ('smartphone', 'tablet') and found.get('height', 0) < found.get('width', 0):
        found['height'], found['width'] = found['width'], found['height']
    return found
