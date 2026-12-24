# -*- coding: utf-8 -*-
"""Каталог: чтение файлов config/*.json, проверка и перенос в базу данных."""
import json
import re
import urllib.parse


def load(catalog_path, shops_path):
    with open(catalog_path, encoding='utf-8') as f:
        catalog = json.load(f)
    with open(shops_path, encoding='utf-8') as f:
        catalog['shops'] = json.load(f)
    return catalog


def host(url):
    """www.sulpak.kz -> sulpak.kz"""
    name = urllib.parse.urlsplit(url).netloc.lower()
    return name[4:] if name.startswith('www.') else name


def validate(catalog):
    """Список ошибок каталога. Те же правила повторяет админ-панель на сайте."""
    errors = []
    shops = {s['id']: s for s in catalog['shops']}
    categories = {c['id'] for c in catalog['categories']}
    specs = {s['id']: s for s in catalog['specs']}
    seen_ids, seen_urls = set(), {}
    for p in catalog['products']:
        pid = p.get('id') or '?'
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]*', pid):
            errors.append('%s: в коде товара допустимы строчные латинские буквы, цифры и дефис' % pid)
        if pid in seen_ids:
            errors.append('%s: код товара повторяется' % pid)
        seen_ids.add(pid)
        for field in ('title', 'brand'):
            if not str(p.get(field) or '').strip():
                errors.append('%s: не заполнено поле %s' % (pid, field))
        if p.get('category') not in categories:
            errors.append('%s: неизвестная категория %s' % (pid, p.get('category')))
        if not p.get('match'):
            errors.append('%s: нет слов для проверки модели' % pid)
        for word in set(p.get('match', [])) & set(p.get('exclude', [])):
            errors.append('%s: слово «%s» одновременно обязательное и запрещенное' % (pid, word))
        for spec, value in p.get('specs', {}).items():
            if spec not in specs:
                errors.append('%s: неизвестная характеристика %s' % (pid, spec))
            elif specs[spec]['kind'] != 'text' and not isinstance(value, (int, float)):
                errors.append('%s: характеристика %s должна быть числом' % (pid, spec))
        for shop, url in p.get('urls', {}).items():
            if shop not in shops:
                errors.append('%s: неизвестный магазин %s' % (pid, shop))
            elif not url.startswith('https://') or host(url) != host(shops[shop]['site']):
                errors.append('%s: ссылка %s не ведет на сайт магазина %s' % (pid, url, shop))
            if url in seen_urls:
                errors.append('%s: такая же ссылка уже есть у товара %s' % (pid, seen_urls[url]))
            seen_urls[url] = pid
    return errors


def sync(con, catalog, at):
    """Приводит справочники и товары базы к каталогу. История цен при этом не удаляется:
    убранный из каталога товар или магазин только помечается неактивным."""
    for i, c in enumerate(catalog['categories']):
        con.execute('INSERT INTO categories VALUES (?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET '
                    'title_ru=excluded.title_ru, title_kk=excluded.title_kk, '
                    'title_en=excluded.title_en, position=excluded.position',
                    (c['id'], c['ru'], c['kk'], c['en'], i))
    for i, s in enumerate(catalog['specs']):
        con.execute('INSERT INTO specs VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET '
                    'title_ru=excluded.title_ru, title_kk=excluded.title_kk, title_en=excluded.title_en, '
                    'unit=excluded.unit, kind=excluded.kind, better=excluded.better, '
                    'position=excluded.position',
                    (s['id'], s['ru'], s['kk'], s['en'], s['unit'], s['kind'], s['better'], i))
    for i, s in enumerate(catalog['shops']):
        note = s.get('note', {})
        con.execute('INSERT INTO shops VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET '
                    'name=excluded.name, name_in=excluded.name_in, site=excluded.site, status=excluded.status, '
                    'method=excluded.method, note_ru=excluded.note_ru, note_kk=excluded.note_kk, '
                    'note_en=excluded.note_en, position=excluded.position',
                    (s['id'], s['name'], s.get('name_in'), s['site'], s['status'], s.get('method'),
                     note.get('ru'), note.get('kk'), note.get('en'), i))
    con.execute('UPDATE products SET active = 0')
    con.execute('UPDATE offers SET active = 0')
    kinds = {s['id']: s['kind'] for s in catalog['specs']}
    for p in catalog['products']:
        con.execute('INSERT OR IGNORE INTO brands (name) VALUES (?)', (p['brand'],))
        brand = con.execute('SELECT id FROM brands WHERE name = ?', (p['brand'],)).fetchone()[0]
        con.execute('INSERT INTO products VALUES (?,?,?,?,?,1) ON CONFLICT (id) DO UPDATE SET '
                    'title=excluded.title, brand_id=excluded.brand_id, '
                    'category_id=excluded.category_id, active=1',
                    (p['id'], p['title'], brand, p['category'], p.get('added') or at))
        con.execute('DELETE FROM product_specs WHERE product_id = ?', (p['id'],))
        for spec, value in p.get('specs', {}).items():
            num, text = (None, str(value)) if kinds[spec] == 'text' else (value, None)
            con.execute('INSERT INTO product_specs VALUES (?,?,?,?)', (p['id'], spec, num, text))
        con.execute('DELETE FROM match_words WHERE product_id = ?', (p['id'],))
        for kind, field in (('must', 'match'), ('never', 'exclude')):
            con.executemany('INSERT INTO match_words VALUES (?,?,?)',
                            [(p['id'], w, kind) for w in p.get(field, [])])
        for shop, url in p.get('urls', {}).items():
            con.execute('INSERT INTO offers (product_id, shop_id, url) VALUES (?,?,?) '
                        'ON CONFLICT (product_id, shop_id) DO UPDATE SET url=excluded.url, active=1',
                        (p['id'], shop, url))
    con.commit()
