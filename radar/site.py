# -*- coding: utf-8 -*-
"""Генератор сайта: собирает папку dist из шаблонов web/, переводов и базы данных.

Шаблоны понимают пять записей:
  {{> имя}}      вставить файл web/partials/имя.html
  {{t ключ}}     строка перевода
  {{icon имя}}   значок из общего набора
  {{root}}       путь к корню сайта на текущем языке, {{base}} - к общему корню
  {{имя}}        переменная страницы
"""
import hashlib
import html
import json
import os
import re
import shutil
import urllib.parse

from . import db, export

LANGS = ('ru', 'kk', 'en')
LANG_NAMES = {'ru': ('Русский', 'Рус'), 'kk': ('Қазақша', 'Қаз'), 'en': ('English', 'Eng')}
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WEB = os.path.join(ROOT, 'web')


def read(*path):
    with open(os.path.join(*path), encoding='utf-8') as f:
        return f.read()


def write(out, path, text):
    full = os.path.join(out, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8', newline='') as f:
        f.write(text)


def files(*folder, ext):
    path = os.path.join(*folder)
    return [os.path.join(path, n) for n in sorted(os.listdir(path)) if n.endswith(ext)]


# ---- Переводы ------------------------------------------------------------------

def load_strings(folder=None):
    """Строки вида «ключ = русский | казахский | английский» из файлов web/i18n/*.txt."""
    strings = {}
    for path in files(folder or os.path.join(WEB, 'i18n'), ext='.txt'):
        for n, line in enumerate(read(path).splitlines(), 1):
            if not line.strip() or line.startswith('#'):
                continue
            key, _, rest = line.partition(' = ')
            parts = [p.strip() for p in rest.split(' | ')]
            if len(parts) != len(LANGS) or not all(parts):
                raise ValueError('%s:%d: нужны три перевода: %s' % (path, n, line))
            if key in strings:
                raise ValueError('%s:%d: ключ %s уже есть' % (path, n, key))
            strings[key] = dict(zip(LANGS, parts))
    return strings


# ---- Шаблоны -------------------------------------------------------------------

def load_icons():
    """web/img/icons.svg: по одному символу на строку."""
    return ''.join(re.findall(r'<symbol.*?</symbol>', read(WEB, 'img', 'icons.svg'), re.S))


class Templates:
    def __init__(self, strings):
        self.strings = strings
        self.partials = {os.path.basename(p)[:-5]: read(p) for p in files(WEB, 'partials', ext='.html')}

    def text(self, key, lang):
        if key not in self.strings:
            raise KeyError('нет строки перевода ' + key)
        return self.strings[key][lang]

    def render(self, source, lang, ctx):
        def sub(m):
            kind, name = m.group(1), m.group(2)
            if kind == '> ':
                return self.render(self.partials[name], lang, ctx)
            if kind == 't ':
                return html.escape(self.text(name, lang), quote=True)
            if kind == 'icon ':
                return '<svg class="ico" aria-hidden="true"><use href="#i-%s"/></svg>' % name
            return str(ctx[name])
        return re.sub(r'\{\{(> |t |icon )?([\w.-]+)\}\}', sub, source)


def parse_page(source):
    """Первая строка страницы - комментарий с настройками в JSON."""
    m = re.match(r'<!--(\{.*?\})-->\s*', source, re.S)
    return json.loads(m.group(1)), source[m.end():]


# ---- Стили и сценарии ----------------------------------------------------------

def squeeze_css(css):
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    css = re.sub(r'\s+', ' ', css)
    return re.sub(r'\s*([{};,>])\s*', r'\1', css).replace(';}', '}').strip()


def squeeze_js(js):
    """Убирает только отступы и строки, целиком занятые комментарием: код остается читаемым."""
    js = re.sub(r'(?m)^[ \t]*/\*(?:(?!\*/).)*\*/[ \t]*$', '', js, flags=re.S)
    lines = (line.strip() for line in js.splitlines())
    return '\n'.join(line for line in lines if line and not line.startswith('//')) + '\n'


def asset(out, name, ext, text):
    """Файл с отпечатком содержимого в имени: после обновления браузер не возьмет старую копию."""
    path = 'assets/%s.%s.%s' % (name, hashlib.sha256(text.encode()).hexdigest()[:8], ext)
    write(out, path, text)
    return path


def build_assets(out, strings):
    paths = {}
    css = ''.join(read(p) for p in files(WEB, 'css', ext='.css'))
    paths['css'] = asset(out, 'app', 'css', squeeze_css(css))
    app = files(WEB, 'js', 'core', ext='.js') + files(WEB, 'js', 'app', ext='.js')
    paths['app'] = asset(out, 'app', 'js', squeeze_js('\n'.join(read(p) for p in app)))
    paths['core'] = asset(out, 'core', 'js', squeeze_js('\n'.join(
        read(p) for p in files(WEB, 'js', 'core', ext='.js'))))          # для фонового обработчика
    for p in files(WEB, 'js', 'pages', ext='.js'):
        name = os.path.basename(p)[:-3]
        paths['page-' + name] = asset(out, name, 'js', squeeze_js(read(p)))
    for lang in LANGS:
        table = {k: v[lang] for k, v in strings.items()}
        paths['t-' + lang] = asset(out, 't-' + lang, 'js', 'window.CR_T=' + export.compact(table) + ';\n')
    for folder in ('fonts', 'img', 'vendor'):
        shutil.copytree(os.path.join(WEB, folder), os.path.join(out, 'assets', folder), dirs_exist_ok=True)
    shutil.copytree(os.path.join(WEB, 'js', 'workers'), os.path.join(out, 'assets', 'workers'), dirs_exist_ok=True)
    return paths


# ---- Страницы ------------------------------------------------------------------

def lang_prefix(lang):
    return '' if lang == 'ru' else lang + '/'


def page_context(site, assets, lang, path, meta, stamp):
    """Переменные шаблона для страницы path (например, «p/iph17.html») на языке lang."""
    depth = path.count('/')
    root = '../' * depth
    base = '../' * (depth + (lang != 'ru'))
    url = site['url'] + lang_prefix(lang) + ('' if path == 'index.html' else path)
    alternates = ''.join('<link rel="alternate" hreflang="%s" href="%s">' % (
        code, site['url'] + lang_prefix(code) + ('' if path == 'index.html' else path)) for code in LANGS)
    switch = ''.join('<li><a href="%s%s%s" hreflang="%s" lang="%s"%s>%s</a></li>' % (
        base, lang_prefix(code), path, code, code, ' aria-current="true"' if code == lang else '',
        LANG_NAMES[code][0]) for code in LANGS)
    scripts = ['data/data.js?v=' + stamp] + (['data/history.js?v=' + stamp] if meta.get('history') else [])
    tags = ''.join('<script defer src="%s%s"></script>' % (base, s) for s in
                   [assets['t-' + lang]] + scripts + [assets['app']] +
                   ['assets/vendor/' + v for v in meta.get('vendor', [])] + [assets['page-' + meta['script']]])
    return {'lang': lang, 'root': root, 'base': base, 'url': url, 'alternates': alternates, 'switch': switch,
            'lang_short': LANG_NAMES[lang][1], 'scripts': tags, 'css': base + assets['css'],
            'page': meta['script'], 'nav': meta.get('nav', ''), 'repo': 'https://github.com/' + site['repo'],
            'extra_head': '', 'og_type': 'website', 'robots': meta.get('robots', 'index, follow'),
            'body_attrs': '', 'site': site['url'], 'csp': CSP}


# Страница может загружать только свои файлы. Соединения разрешены с собственным сайтом
# и с GitHub: через него работает админ-панель.
CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
       "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
       "connect-src 'self' https://api.github.com; worker-src 'self'; manifest-src 'self'; "
       "base-uri 'none'; form-action 'self'; object-src 'none'")


def noscript_table(offers, shops, money, t, lang):
    body = ''.join('<tr><td>%s</td><td>%s</td><td>%s</td></tr>' % (
        html.escape(shops[o['shop']]), money(o['price']), html.escape(t('av.' + o['av'], lang))) for o in offers)
    return ('<noscript><div class="wrap"><table class="table"><tr><th>%s</th><th>%s</th><th>%s</th></tr>%s</table>'
            '</div></noscript>') % (html.escape(t('table.shop', lang)), html.escape(t('table.price', lang)),
                                    html.escape(t('table.stock', lang)), body)


def crumbs(product, category, lang, tpl):
    query = 'c=' + category['id']
    items = [('', tpl.text('nav.catalog', lang)), ('?' + query, category[lang]),
             ('?%s&b=%s' % (query, urllib.parse.quote(product['brand'])), product['brand'])]
    return ''.join('<li><a href="../catalog.html%s">%s</a></li>' % (html.escape(q), html.escape(text)) for q, text in items)


def product_extra(site, product, offers, shops, best, lang, tpl):
    """Разметка schema.org: сам сайт публикует цены в том же виде, в каком их читает сборщик."""
    data = {'@context': 'https://schema.org', '@type': 'Product', 'name': product['title'],
            'brand': {'@type': 'Brand', 'name': product['brand']},
            'url': site['url'] + 'p/%s.html' % product['id']}
    live = [o for o in offers if o['fresh'] and o['av'] == 'in_stock']
    if live:
        prices = [o['price'] for o in live]
        data['offers'] = {'@type': 'AggregateOffer', 'priceCurrency': 'KZT', 'lowPrice': min(prices),
                          'highPrice': max(prices), 'offerCount': len(live)}
    return '<script type="application/ld+json">%s</script>' % json.dumps(data, ensure_ascii=False).replace('</', '<\\/')


def build(con, out, site, log=print):
    if os.path.exists(out):
        shutil.rmtree(out)
    os.makedirs(out)
    strings = load_strings()
    tpl = Templates(strings)
    assets = build_assets(out, strings)
    data = export.site_data(con, site)
    stamp = re.sub(r'\D', '', data['updated'])[:12]
    icons = load_icons()
    shops = {s['id']: s['name'] for s in data['shops']}
    best = {r['product_id']: r for r in con.execute('SELECT * FROM v_best_prices')}
    categories = {c['id']: c for c in data['categories']}
    made = []

    def render(name, path, lang, title, desc, extra=None):
        meta, source = parse_page(read(WEB, 'pages', name))
        ctx = page_context(site, assets, lang, path, meta, stamp)
        ctx.update(title=html.escape(title), desc=html.escape(desc, quote=True), icons=icons)
        ctx.update(extra or {})
        ctx['content'] = tpl.render(source, lang, ctx)
        write(out, lang_prefix(lang) + path, tpl.render(tpl.partials[meta.get('layout', 'layout')], lang, ctx))
        if 'noindex' not in ctx['robots']:
            made.append((lang, path))

    for lang in LANGS:
        for p in files(WEB, 'pages', ext='.html'):
            name = os.path.basename(p)
            meta, _ = parse_page(read(p))
            if name == 'product.html':
                continue
            title = tpl.text(meta['title'], lang)
            if name != 'index.html':
                title += ' | ' + tpl.text('brand.name', lang)
            render(name, name, lang, title, tpl.text(meta['desc'], lang))
        for product in data['products']:
            offers = [o for o in data['offers'] if o['product'] == product['id'] and o['price']]
            b = best.get(product['id'])
            title = product['title'] if lang != 'en' else product['title'].replace('ГБ', 'GB')
            desc = tpl.text('product.desc', lang).replace('{title}', title)
            if b:
                desc = tpl.text('product.desc.price', lang).replace('{title}', title).replace(
                    '{price}', export.money(b['best_price']))
            render('product.html', 'p/%s.html' % product['id'], lang,
                   '%s | %s' % (title, tpl.text('brand.name', lang)), desc,
                   {'extra_head': product_extra(site, product, offers, shops, b, lang, tpl), 'og_type': 'product',
                    'body_attrs': ' data-product="%s"' % product['id'], 'product_title': html.escape(title),
                    'crumbs': crumbs(product, categories[product['category']], lang, tpl),
                    'noscript': noscript_table(offers, shops, export.money, tpl.text, lang)})
        render('product.html', 'product.html', lang, tpl.text('product.unknown', lang), tpl.text('product.unknown.text', lang),
               {'robots': 'noindex', 'product_title': '', 'noscript': '', 'crumbs': ''})

    build_data(con, out, site, data)
    build_service_files(out, site, assets, data, made, stamp, tpl)
    log('сайт собран: страниц %d, товаров %d, папка %s' % (
        sum(n.endswith('.html') for _, _, names in os.walk(out) for n in names), len(data['products']), out))
    return assets


def build_data(con, out, site, data):
    write(out, 'data/data.js', 'window.CR_DATA=' + export.compact(data) + ';\n')
    write(out, 'data/history.js', 'window.CR_HISTORY=' + export.compact(export.history(con)) + ';\n')
    write(out, 'data/data.json', export.compact(data))                     # для фоновой проверки цен
    for name, text in export.csv_files(con).items():
        write(out, 'data/' + name, text)
    for name, content in export.api_files(con, site).items():
        write(out, 'api/v1/' + name, json.dumps(content, ensure_ascii=False, indent=1) + '\n')
    for name, text in export.feed_files(con, site).items():
        write(out, name, text)
    copy = os.path.join(out, 'data', 'radar.db')
    con.execute('VACUUM INTO ?', (copy,))


def build_service_files(out, site, assets, data, made, stamp, tpl):
    urls = ''.join('<url><loc>%s</loc><lastmod>%s</lastmod></url>' % (
        site['url'] + lang_prefix(lang) + ('' if path == 'index.html' else path), data['updated'][:10])
        for lang, path in made)
    write(out, 'sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">%s</urlset>\n' % urls)
    write(out, 'robots.txt', 'User-agent: *\nAllow: /\nSitemap: %ssitemap.xml\n' % site['url'])
    write(out, '.nojekyll', '')
    manifest = {
        'name': 'ЦенаРадар: сравнение цен', 'short_name': 'ЦенаРадар', 'lang': 'ru', 'start_url': 'index.html',
        'scope': './', 'display': 'standalone', 'background_color': '#EDEFF2', 'theme_color': '#16181D',
        'description': tpl.text('home.desc', 'ru'), 'categories': ['shopping'],
        'icons': [{'src': 'assets/img/icon-%d.png' % n, 'sizes': '%dx%d' % (n, n), 'type': 'image/png'}
                  for n in (192, 512)] +
                 [{'src': 'assets/img/icon-mask.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'}],
        'shortcuts': [{'name': tpl.text('nav.' + k, 'ru'), 'url': k + '.html'} for k in ('catalog', 'watch', 'basket')]}
    write(out, 'manifest.webmanifest', json.dumps(manifest, ensure_ascii=False, indent=1))
    keep = ['index.html', 'offline.html', 'catalog.html', 'watch.html', 'basket.html', 'changes.html', 'cabinet.html',
            'compare.html', 'manifest.webmanifest', assets['css'], assets['app'], assets['core'], assets['t-ru'],
            'data/data.js', 'data/history.js', 'data/data.json', 'assets/img/favicon.svg', 'assets/img/icon-192.png'] + \
        ['assets/fonts/' + n for n in sorted(os.listdir(os.path.join(WEB, 'fonts'))) if n.endswith('.woff2')] + \
        [v for k, v in assets.items() if k.startswith('page-') and k[5:] in (
            'home', 'catalog', 'watch', 'basket', 'changes', 'cabinet', 'compare', 'product', 'plain')]
    worker = read(WEB, 'sw.js').replace('__CORE__', assets['core']).replace('__KEEP__', json.dumps(keep, indent=0))
    version = hashlib.sha256((worker + stamp).encode()).hexdigest()[:10]
    write(out, 'sw.js', worker.replace('__VERSION__', version))
    # GitHub Pages отдает 404.html по любому неверному адресу, поэтому пути в ней полные
    page = read(out, '404.html')
    prefix = re.sub(r'^https?://[^/]+', '', site['url'])
    page = re.sub(r'(href|src)="(?!https?:|#|data:|/|mailto:)([^"]*)"', r'\1="%s\2"' % prefix, page)
    page = page.replace('data-base=""', 'data-base="%s"' % prefix).replace('data-root=""', 'data-root="%s"' % prefix)
    write(out, '404.html', page)
