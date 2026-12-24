# -*- coding: utf-8 -*-
"""Готовый сайт: собирается целиком, ссылки ведут на существующие файлы, строки переведены."""
import glob
import html.parser
import json
import os
import re
import tempfile
import unittest
import urllib.parse

from radar import site
from tests.helpers import SITE
from tests.test_services import filled

VOID = {'base', 'meta', 'link', 'img', 'input', 'br', 'hr', 'use', 'path', 'circle', 'ellipse'}


class Page(html.parser.HTMLParser):
    """Собирает ссылки, id и проверяет, что теги закрыты в правильном порядке."""

    def __init__(self, text):
        super().__init__()
        self.stack, self.links, self.ids, self.errors, self.images = [], [], [], [], []
        self.feed(text)
        self.errors += ['не закрыт <%s>' % t for t in self.stack if t not in ('html', 'body', 'p', 'li')]

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.links += [a[k] for k in ('href', 'src', 'action') if a.get(k)]
        if a.get('id'):
            self.ids.append(a['id'])
        if tag == 'img' and 'alt' not in a:
            self.images.append(a.get('src'))
        if tag not in VOID and not self.get_starttag_text().endswith('/>'):
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack or self.stack[-1] != tag:
            self.errors.append('лишний </%s> после %s' % (tag, self.stack[-3:]))
            if tag in self.stack:
                while self.stack.pop() != tag:
                    pass
        else:
            self.stack.pop()


class Build(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.folder.cleanup)
        cls.out = os.path.join(cls.folder.name, 'dist')
        holder = unittest.TestCase()
        con = filled(holder)
        site.build(con, cls.out, SITE, log=lambda *a: None)
        holder.doCleanups()
        cls.pages = {}
        for path in glob.glob(cls.out + '/**/*.html', recursive=True):
            with open(path, encoding='utf-8') as f:
                cls.pages[os.path.relpath(path, cls.out).replace(os.sep, '/')] = f.read()

    def test_every_page_in_three_languages(self):
        names = [os.path.basename(p) for p in glob.glob(os.path.join(site.WEB, 'pages', '*.html'))]
        for prefix, lang in (('', 'ru'), ('kk/', 'kk'), ('en/', 'en')):
            for name in names + ['p/a57.html']:
                self.assertIn('<html lang="%s"' % lang, self.pages[prefix + name], prefix + name)

    def test_markup(self):
        for name, text in self.pages.items():
            page = Page(text)
            self.assertEqual(page.errors, [], name)
            self.assertEqual(page.images, [], name + ': картинка без alt')
            self.assertEqual(len(page.ids), len(set(page.ids)), name + ': повторяется id')
            self.assertEqual(text.count('<h1'), 1, name)
            self.assertFalse('{{' in text, name + ': осталась метка шаблона')
            self.assertTrue(re.search(r'<meta name="description" content="[^"]{20,}"', text), name + ': нет описания')

    def test_links(self):
        for name, text in self.pages.items():
            for link in Page(text).links:
                url = urllib.parse.urlsplit(link)
                if url.scheme or link.startswith(('#', 'data:')):
                    continue
                path = url.path
                if name == '404.html':                     # у нее полные пути от корня сайта
                    self.assertTrue(path.startswith('/radar/'), link)
                    target = path[len('/radar/'):]
                else:
                    target = os.path.normpath(os.path.join(os.path.dirname(name), path)).replace(os.sep, '/')
                self.assertTrue(os.path.exists(os.path.join(self.out, target)), '%s: нет файла %s' % (name, link))

    def test_worker_and_manifest_files_exist(self):
        with open(os.path.join(self.out, 'sw.js'), encoding='utf-8') as f:
            worker = f.read()
        keep = json.loads(re.search(r'const KEEP = (\[.*?\]);', worker, re.S).group(1))
        with open(os.path.join(self.out, 'manifest.webmanifest'), encoding='utf-8') as f:
            manifest = json.load(f)
        self.assertNotIn('__', worker.replace('__proto__', ''))
        for path in keep + [i['src'] for i in manifest['icons']] + [s['url'] for s in manifest['shortcuts']]:
            self.assertTrue(os.path.exists(os.path.join(self.out, path)), path)

    def test_product_markup_can_be_read_by_our_own_parser(self):
        from radar import parse
        offer = parse.extract(self.pages['p/a57.html'])
        self.assertEqual((offer['name'], offer['price']), ('Samsung Galaxy A57', 270000))

    def test_sitemap(self):
        with open(os.path.join(self.out, 'sitemap.xml'), encoding='utf-8') as f:
            urls = re.findall(r'<loc>(.*?)</loc>', f.read())
        self.assertIn(SITE['url'], urls)
        self.assertIn(SITE['url'] + 'kk/p/a57.html', urls)
        self.assertFalse([u for u in urls if 'admin' in u or '404' in u])

    def test_database_copy_opens(self):
        import sqlite3
        con = sqlite3.connect(os.path.join(self.out, 'data', 'radar.db'))
        self.addCleanup(con.close)
        self.assertEqual(con.execute('SELECT best_price FROM v_best_prices').fetchone()[0], 270000)


class Strings(unittest.TestCase):
    def setUp(self):
        self.strings = site.load_strings()
        self.sources = {p: site.read(p) for pattern in ('js/*/*.js', 'pages/*.html', 'partials/*.html')
                        for p in glob.glob(os.path.join(site.WEB, pattern))}

    def test_used_keys_exist(self):
        for path, text in self.sources.items():
            used = re.findall(r"CR\.t\('([\w.-]+)'[,)]", text) + re.findall(r'\{\{t ([\w.-]+)\}\}', text)
            for key in used:
                self.assertIn(key, self.strings, '%s: нет строки %s' % (os.path.basename(path), key))

    def test_no_unused_keys(self):
        text = '\n'.join(self.sources.values()) + site.read(os.path.join(site.HERE, 'site.py')) + site.read(site.WEB, 'sw.js')
        prefixes = set(re.findall(r"'([\w.]+\.)' \+", text)) | {'unit.', 'date.'}
        dead = [k for k in self.strings if "'%s'" % k not in text and '"%s"' % k not in text and '{{t %s}}' % k not in text and not any(k.startswith(p) for p in prefixes)]
        self.assertEqual(dead, [])

    def test_used_icons_exist(self):
        with open(os.path.join(site.WEB, 'img', 'icons.svg'), encoding='utf-8') as f:
            known = set(re.findall(r'id="i-([a-z]+)"', f.read()))
        used = set(re.findall(r"CR\.icon\('([a-z]+)'\)|\{\{icon ([a-z]+)\}\}", '\n'.join(self.sources.values())))
        self.assertEqual({a or b for a, b in used} - known, set())

    def test_same_placeholders_in_all_languages(self):
        names = lambda s: set(re.findall(r'\{(\w+)', s))
        for key, value in self.strings.items():
            self.assertEqual(names(value['ru']), names(value['kk']), key)
            self.assertEqual(names(value['ru']), names(value['en']), key)

    def test_typography(self):
        for key, value in self.strings.items():
            for lang, text in value.items():
                self.assertNotRegex(text, '[ёЁ—]', key)
                self.assertNotRegex(text, r'\s{2,}| [.,;:!?]', key)
                for word in re.findall(r'[^\W\d_]+', re.sub(r'\{[^}]*\}', '', text)):
                    mixed = re.search('[a-zA-Z]', word) and re.search('[а-яА-ЯәғқңөұүһіӘҒҚҢӨҰҮҺІ]', word)
                    self.assertFalse(mixed, '%s: в слове «%s» смешаны русские и латинские буквы' % (key, word))
            self.assertNotRegex(value['en'], '[а-яА-Я]', key)


if __name__ == '__main__':
    unittest.main()
