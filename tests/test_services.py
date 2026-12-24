# -*- coding: utf-8 -*-
"""Уведомления, курсы валют, поиск ссылок и выгрузка данных."""
import gzip
import json
import os
import re
import tempfile
import unittest
import urllib.parse
import xml.etree.ElementTree as ET

from radar import catalog, collect, details, discover, export, notify, parse, rates, request
from tests.helpers import SITE, fixture, make_db, offer_id, small_catalog, web_server

RULES = {'kinds': ['price_down', 'in_stock'], 'min_drop': 3000, 'min_drop_pct': 1, 'products': []}


def filled(test):
    con = make_db(test)
    run = collect.start_run(con, 'test', '2026-12-23T10:00:00+05:00')
    for shop, at, price in (('a', '2026-12-23', 300000), ('b', '2026-12-23', 280000), ('a', '2026-12-24', 270000)):
        collect.record(con, offer_id(con, shop), run, at + 'T10:00:00+05:00',
                       {'name': 'Galaxy A57 256GB', 'price': price, 'availability': 'in_stock'})
    con.execute("UPDATE offers SET ok_at = '2026-12-24T10:00:00+05:00', status = 'ok'")
    collect.finish_run(con, run, '2026-12-24T10:05:00+05:00', {'checked': 3, 'ok': 3, 'changed': 3, 'failed': 0})
    return con


class Telegram(unittest.TestCase):
    NOW = '2026-12-24T12:00:00+05:00'

    def test_only_important_and_fresh(self):
        con = filled(self)
        self.assertEqual([e['kind'] for e in notify.pending(con, RULES, self.NOW)], ['price_down'])
        self.assertEqual(notify.pending(con, dict(RULES, min_drop=50000), self.NOW), [])
        self.assertEqual(notify.pending(con, dict(RULES, products=['other']), self.NOW), [])
        self.assertEqual(notify.pending(con, RULES, '2026-12-26T12:00:00+05:00'), [])

    def test_text(self):
        text = notify.compose(notify.pending(filled(self), RULES, self.NOW), SITE['url'])
        self.assertIn('<a href="https://example.kz/radar/p/a57.html">Samsung Galaxy A57</a> подешевел в Магазин А', text)
        self.assertIn('270\u00a0000\u00a0₸ вместо 300\u00a0000\u00a0₸ (минус 30\u00a0000\u00a0₸)', text)
        self.assertIn('Сейчас это лучшая цена', text)

    def test_sends_each_event_once(self):
        con = filled(self)
        con.execute('UPDATE events SET at = ?', (notify.db.now(),))
        env = {'TELEGRAM_BOT_TOKEN': '1:test', 'TELEGRAM_CHAT_ID': '@radar'}
        with web_server(lambda *a: (200, '{"ok": true}')) as (api, seen):
            self.assertEqual(notify.run(con, RULES, SITE['url'], {}, api, lambda *a: None), 0)     # бот не подключен
            self.assertEqual(notify.run(con, RULES, SITE['url'], env, api, lambda *a: None), 1)
            self.assertEqual(notify.run(con, RULES, SITE['url'], env, api, lambda *a: None), 0)
        self.assertEqual(len(seen), 1)
        self.assertEqual(seen[0][1], '/bot1:test/sendMessage')
        self.assertEqual(urllib.parse.parse_qs(seen[0][2])['chat_id'], ['@radar'])


class Rates(unittest.TestCase):
    XML = ('<rss><channel><item><title>USD</title><pubDate>24.12.2026</pubDate><description>512.34</description><quant>1</quant></item>'
           '<item><title>JPY</title><pubDate>24.12.2026</pubDate><description>3.3</description><quant>1</quant></item>'
           '<item><title>RUB</title><pubDate>24.12.2026</pubDate><description>61.2</description><quant>10</quant></item></channel></rss>')

    def test_update(self):
        con = make_db(self)
        with web_server(lambda *a: (200, self.XML)) as (base, _):
            rates.update(con, base)
        self.assertEqual([tuple(r) for r in con.execute('SELECT * FROM rates ORDER BY currency')],
                         [('2026-12-24', 'RUB', 6.12), ('2026-12-24', 'USD', 512.34)])


class Details(unittest.TestCase):
    """Технические данные карточки: так их публикуют Technodom (JSON страницы) и ITMag (список dl)."""
    NEXT = ('<script type="application/ld+json">{"@type":"Product","name":"Galaxy Z Fold8 256GB","offers":{"price":949990}}</script>'
            '<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"initialState":{"productInfoStore":{"productInfo":'
            '{"price":949990,"oldPrice":%s,"attributes":[{"title":"Экран","items":[{"title":"Диагональ дисплея, дюйм","value":"7.6"},'
            '{"title":"Частота обновления экрана","value":"120 Гц"}]},{"title":"Память","items":[{"title":"Оперативная память","value":"12 GB"},'
            '{"title":"Встроенная память","value":"1 TB"},{"title":"Вес, кг","value":"0.215"}]}]}}}}}}</script>')
    LIST = ('<dl><dt>Модель процессора :</dt><dd>A18</dd><dt>Емкость аккумулятора, мА*ч</dt><dd>3477</dd><dt>Беспроводная зарядка</dt><dd>есть</dd>'
            '<dt>Разрешение</dt><dd>2556x1179</dd><dt>Фронтальная камера, МПикс</dt><dd>12</dd><dt>Основная камера, МПикс</dt><dd>48 + 12</dd></dl>')
    ALL = {'screen', 'refresh', 'ram', 'storage', 'weight', 'cpu', 'battery', 'wireless_charge', 'resolution', 'front', 'camera', 'camera_all'}

    def test_old_price_of_technodom(self):
        self.assertEqual(parse.extract(self.NEXT % 1029890, 'technodom')['old_price'], 1029890)
        self.assertIsNone(parse.extract(self.NEXT % 949990, 'technodom')['old_price'])
        self.assertNotIn('old_price', parse.extract((self.NEXT % 1029890).replace('"price":949990,"old', '"price":900000,"old'), 'technodom'))

    def test_specs(self):
        self.assertEqual(details.read_specs(details.pairs(self.NEXT % 1), self.ALL),
                         {'screen': 7.6, 'refresh': 120, 'ram': 12, 'storage': 1000, 'weight': 215})
        self.assertEqual(details.read_specs(details.pairs(self.LIST), self.ALL),
                         {'cpu': 'Apple A18', 'battery': 3477, 'wireless_charge': 1, 'resolution': '2556×1179', 'front': 12, 'camera': 48, 'camera_all': '48 + 12'})


class Requests(unittest.TestCase):
    SHOPS = small_catalog()['shops']

    class Fake:
        def __init__(self, pages):
            self.pages, self.seen = pages, []

        def fetch(self, url):
            self.seen.append(url)
            return self.pages.get(url, (404, None))

    def test_links_only_to_known_shops(self):
        text = 'https://shop-a.kz/p/1 и https://evil.example/p/2 (https://www.shop-b.kz/p/3) http://shop-a.kz/4 https://shop-a.kz/p/1'
        self.assertEqual([(s['id'], u) for s, u in request.links(text, self.SHOPS)],
                         [('a', 'https://shop-a.kz/p/1'), ('b', 'https://www.shop-b.kz/p/3')])

    def test_answer(self):
        page = '<script type="application/ld+json">{"@type":"Product","name":"Honor | 600 @user [x](y)","offers":{"price":199990,"availability":"InStock"}}</script>'
        fake = self.Fake({'https://shop-a.kz/p/1': (200, page), 'https://shop-b.kz/p/2': (200, page)})
        text = request.answer('https://shop-a.kz/p/1\nhttps://shop-b.kz/p/2\nhttps://shop-c.kz/p/3', self.SHOPS, lambda: fake)
        self.assertIn('| Магазин А | Honor 600 user x (y) | 199\u00a0990\u00a0₸, в наличии |', re.sub(' +', ' ', text))
        self.assertIn('| Без цен | магазин не подключен |', text)
        self.assertIn('модель можно добавить', text)
        self.assertEqual(len(fake.seen), 2)

    def test_no_links(self):
        self.assertIn('нет ссылок на магазины', request.answer('просто текст', self.SHOPS, lambda: self.Fake({})))


class Discover(unittest.TestCase):
    def test_finds_card_through_sitemaps(self):
        def answer(method, path, body):
            if path == '/robots.txt':
                return 200, 'User-agent: *\nAllow: /\nSitemap: %s/map.xml\n' % self.base
            if path == '/map.xml':
                return 200, '<sitemapindex><sitemap><loc>%s/goods.xml.gz</loc></sitemap></sitemapindex>' % self.base
            if path == '/goods.xml.gz':
                urls = ['/p/samsung-galaxy-a57-8256gb-gray', '/p/samsung-galaxy-a57-case-256', '/p/iphone-17-256gb', '/news/a57-256']
                return 200, gzip.compress(('<urlset>%s</urlset>' % ''.join(
                    '<url><loc>%s%s</loc></url>' % (self.base, u) for u in urls)).encode())
            if path == '/p/samsung-galaxy-a57-8256gb-gray':
                return 200, fixture('technodom.html')
            return 404, ''

        with web_server(answer) as (base, seen), tempfile.TemporaryDirectory() as folder:
            self.base = base
            data = small_catalog(base, {'b': 'https://shop-b.kz/p/a57'})
            data['shops'][1]['status'] = 'home'
            data['shops'][0]['card'] = '^/p/'
            path = os.path.join(folder, 'catalog.json')
            discover.run(path, data, os.path.join(folder, 'no.json'),
                         lambda: discover.MapFetcher('TestBot/1.0', 0.0, sleep=lambda s: None), log=lambda *a: None)
            with open(path, encoding='utf-8') as f:
                saved = json.load(f)
        self.assertEqual(saved['products'][0]['urls']['a'], base + '/p/samsung-galaxy-a57-8256gb-gray')
        self.assertNotIn('/p/iphone-17-256gb', [s[1] for s in seen])

    def test_slug(self):
        fits = discover.slug_fits
        self.assertTrue(fits('https://x.kz/p/smartfon-apple-iphone-17-pro-12256gb6348-silver', ['iphone', '17', 'pro', '256'], ['max']))
        self.assertFalse(fits('https://x.kz/p/smartfon-apple-iphone-17-pro-max-256gb', ['iphone', '17', 'pro', '256'], ['max']))


class Export(unittest.TestCase):
    def setUp(self):
        self.con = filled(self)

    def test_site_data(self):
        data = export.site_data(self.con, SITE)
        self.assertEqual([s['id'] for s in data['shops']], ['a', 'b', 'c'])
        self.assertEqual(data['products'][0]['specs'], {'os': 'Android', 'ram': 8})
        self.assertEqual([(o['shop'], o['price'], o['fresh']) for o in data['offers']], [('a', 270000, 1), ('b', 280000, 1)])
        self.assertEqual(data['events'][0]['kind'], 'price_down')

    def test_history(self):
        self.assertEqual(export.history(self.con)['a57:a'],
                         [['2026-12-23T10:00', '2026-12-23T10:00', 300000, 1], ['2026-12-24T10:00', '2026-12-24T10:00', 270000, 1]])

    def test_api(self):
        files = export.api_files(self.con, SITE)
        self.assertEqual(files['products.json']['products'][0]['best_price'], 270000)
        offer = files['products/a57.json']['offers'][0]
        self.assertEqual((offer['shop_name'], [h['price'] for h in offer['history']]), ('Магазин А', [300000, 270000]))
        self.assertEqual(files['openapi.json']['paths']['/products/{id}.json']['get']['parameters'][0]['schema']['enum'], ['a57'])
        json.dumps(files, ensure_ascii=False)

    def test_csv_opens_in_excel(self):
        text = export.csv_files(self.con)['prices.csv']
        self.assertTrue(text.startswith('\ufeffТовар;Бренд;'))
        self.assertIn('Samsung Galaxy A57;Samsung;Магазин А;270000;;in_stock;', text)

    def test_feeds_are_valid_xml(self):
        for name, text in export.feed_files(self.con, SITE).items():
            root = ET.fromstring(text.encode())
            self.assertTrue(root.tag.endswith('feed'), name)
        self.assertIn('в Магазин А подешевел на 30\u00a0000\u00a0₸', export.feed_files(self.con, SITE)['feed.xml'])


class ProjectCatalog(unittest.TestCase):
    """Настоящий каталог проекта и сохраненные срезы цен должны загружаться без ошибок."""

    def test_catalog_and_seeds(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        data = catalog.load(os.path.join(root, 'config', 'catalog.json'), os.path.join(root, 'config', 'shops.json'))
        self.assertEqual(catalog.validate(data), [])
        con = make_db(self, data)
        folder = os.path.join(root, 'data', 'seed')
        total = sum(collect.import_points(con, os.path.join(folder, n), lambda *a: None) for n in sorted(os.listdir(folder)))
        self.assertGreaterEqual(total, 47)
        self.assertEqual(con.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
        self.assertEqual(con.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_saving_catalog_loses_nothing(self):
        data = small_catalog()
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'c.json')
            discover.save(path, data)
            with open(path, encoding='utf-8') as f:
                saved = json.load(f)
        self.assertEqual(saved, {k: data[k] for k in ('categories', 'specs', 'products')})


if __name__ == '__main__':
    unittest.main()
