# -*- coding: utf-8 -*-
"""Сквозная проверка сайта в настоящем браузере: python tests/browser_test.py

Нужны пакет playwright и Chrome. Другой браузер: ENGINE=firefox или ENGINE=webkit (движок Safari).
Вместо GitHub для админ-панели отвечает заглушка,
поэтому тест ничего не меняет в репозитории.
"""
import base64
import contextlib
import functools
import http.server
import json
import os
import re
import sys
import tempfile
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright  # noqa: E402

from radar import cli  # noqa: E402

ENGINE = os.environ.get('ENGINE', 'chrome')
CHROME = os.environ.get('CHROME') or next((p for p in ('/usr/bin/google-chrome', '/usr/bin/chromium') if os.path.exists(p)), None)
FLAGS = ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run']


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Browser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        dist = os.path.join(folder.name, 'dist')
        with contextlib.redirect_stdout(open(os.devnull, 'w')):
            cli.main(['build', '--db', os.path.join(folder.name, 'radar.db'), '--out', dist])
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=dist))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.shutdown)
        cls.base = 'http://127.0.0.1:%d/' % server.server_port
        play = sync_playwright().start()
        cls.addClassCleanup(play.stop)
        cls.browser = play.chromium.launch(executable_path=CHROME, args=FLAGS) if ENGINE == 'chrome' else getattr(play, ENGINE).launch()
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.errors = []
        self.new_window()

    def new_window(self, **more):
        extra = {'permissions': ['clipboard-read', 'clipboard-write']} if ENGINE == 'chrome' else {}
        self.context = self.browser.new_context(viewport={'width': 1280, 'height': 900}, locale='ru-RU', **extra, **more)
        self.addCleanup(self.context.close)
        self.page = self.open_page()

    def open_page(self):
        page = self.context.new_page()
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' and 'favicon.ico' not in m.location['url'] else None)
        return page

    def tearDown(self):
        # Firefox пишет так о запросах, которые прервал уход со страницы
        self.assertEqual([e for e in self.errors if 'ServiceWorker intercepted the request' not in e], [])

    def wait(self, condition, page=None, seconds=8):
        """Ждет, пока выражение станет истинным. Встроенное ожидание Playwright запрещено политикой страницы."""
        page = page or self.page
        for _ in range(seconds * 20):
            with contextlib.suppress(Exception):              # во время перехода страницы еще нет
                if page.evaluate(condition):
                    return
            page.wait_for_timeout(50)
        self.fail('не дождались: ' + condition)

    def until(self, happened, seconds=8):
        for _ in range(seconds * 20):
            if happened():
                return
            self.page.wait_for_timeout(50)
        self.fail('не дождались события')

    def go(self, path, page=None):
        page = page or self.page
        page.goto(self.base + path)
        self.wait('!!(window.CR && CR.D)', page)
        page.wait_for_timeout(120)
        return page

    def data(self):
        return self.page.evaluate('JSON.parse(JSON.stringify(CR.store.data))')

    def text(self, selector):
        return re.sub(r'\s+', ' ', self.page.locator(selector).first.inner_text())

    # ---- Страницы --------------------------------------------------------------

    def test_all_pages_open_without_errors(self):
        names = [n for n in os.listdir(os.path.join(ROOT, 'web', 'pages')) if n != '404.html']
        for lang in ('', 'kk/', 'en/'):
            for name in sorted(names) + ['p/iph17.html']:
                self.go(lang + name)
                self.assertEqual(self.page.locator('#banner [data-error]').count(), 0, lang + name)
                self.assertNotIn('undefined', self.text('main'), lang + name)
                self.assertNotIn('NaN', self.text('main'), lang + name)

    def test_nothing_is_wider_than_the_phone(self):
        self.page.set_viewport_size({'width': 360, 'height': 740})
        for name in ['index', 'catalog', 'p/iph17', 'compare', 'basket', 'pick', 'kit', 'analytics', 'shops', 'watch', 'cabinet', 'changes', 'sources', 'database', 'api', 'admin']:
            self.go(name + '.html' + ('?ids=iph17,s26u,a57' if name == 'compare' else ''))
            self.assertLessEqual(self.page.evaluate('document.documentElement.scrollWidth'), 360, name)

    def test_old_product_address_still_works(self):
        self.go('product.html?id=iph17')
        self.assertIn('iPhone 17', self.text('h1'))
        self.go('product.html?id=nothing')
        self.assertIn('Такого товара в каталоге нет', self.text('#body'))

    def test_widget(self):
        self.go('p/iph17.html')
        self.page.click('#embed')
        self.assertIn('<iframe', self.page.input_value('dialog textarea'))
        self.go('widget.html?id=iph17')
        self.assertIn('iPhone 17', self.text('.widget'))

    # ---- Поиск и каталог -------------------------------------------------------

    def test_search_palette(self):
        self.go('index.html')
        self.page.keyboard.press('Control+k')
        self.page.fill('#find', 'айфон 17')
        self.assertIn('iPhone 17', self.text('#find-0'))
        self.page.keyboard.press('ArrowDown')
        self.assertEqual(self.page.get_attribute('#find', 'aria-activedescendant'), 'find-1')
        self.page.keyboard.press('ArrowUp')
        self.page.keyboard.press('Enter')
        self.page.wait_for_url('**/p/*.html')

    def test_filters_live_in_the_address(self):
        self.go('catalog.html')
        total = self.page.locator('.label').count()
        self.page.check('input[name=brands][value=Apple]')
        self.assertIn('b=Apple', self.page.url)
        shown = self.page.locator('.label').count()
        self.assertLess(shown, total)
        self.page.reload()
        self.wait('window.CR && CR.D')
        self.assertEqual(self.page.locator('.label').count(), shown)
        self.page.fill('#q', 'самсунг')
        self.page.wait_for_selector('.empty')
        self.page.click('[data-clear]')
        self.wait('document.querySelectorAll(".label").length === %d' % total)
        self.page.click('[data-view=table]')
        self.assertEqual(self.page.locator('.cat-table tbody tr').count(), total)

    def test_saved_search(self):
        self.go('catalog.html?b=Samsung')
        self.page.click('#save')
        self.page.evaluate("document.querySelector('dialog .btn').click(); location.href = 'cabinet.html'")
        self.page.wait_for_url('**/cabinet.html')
        self.wait('!!(window.CR && CR.D)')
        self.assertTrue(self.page.is_checked('[data-tell]'))
        self.assertIn('a57', self.data()['searches'][0]['known'])
        self.page.click('#searches a')
        self.page.wait_for_url('**/catalog.html?b=Samsung')

    def test_kit_goes_to_the_basket(self):
        self.go('kit.html?c=smartphone&max=300000')
        self.assertGreater(self.page.locator('.kit').count(), 0)
        self.page.locator('[data-take]').last.click()
        self.assertEqual(sum(self.data()['basket'].values()), 1)
        self.page.uncheck('input[name=category][value=smartphone]')
        self.assertIn('Отметьте хотя бы одну', self.text('#result'))

    def test_two_shops_and_a_price_from_elsewhere(self):
        self.go('shops.html')
        rows = self.page.locator('#duel-result tbody tr').count()
        self.assertGreater(rows, 0)
        first, second = self.page.input_value('[data-side=a]'), self.page.input_value('[data-side=b]')
        self.page.select_option('[data-side=a]', second)                 # тот же магазин с другой стороны: меняем местами
        self.assertEqual(self.page.input_value('[data-side=b]'), first)
        self.assertEqual(self.page.locator('#duel-result tbody tr').count(), rows)
        self.go('p/iph17.html')
        self.page.fill('#seen-price', '900 000')
        self.assertIn('Дороже лучшей цены', self.text('#seen-answer'))
        self.page.fill('#seen-price', '300 000')
        self.assertIn('Дешевле лучшей цены', self.text('#seen-answer'))

    # ---- Личные данные ---------------------------------------------------------

    def test_watching_a_price(self):
        self.go('p/iph17.html')
        self.page.fill('#target', '900 000')
        self.page.click('#watch .btn')
        self.assertEqual(self.data()['watch']['iph17']['target'], 900000)
        self.page.evaluate('CR.store.saved()')
        self.go('watch.html')
        self.assertIn('Можно покупать', self.text('.watch.hit'))
        self.assertIn('iPhone 17', self.text('#inbox li'))
        self.assertEqual(len(self.data()['inbox']), 1)
        self.go('index.html')
        self.assertEqual(len(self.data()['inbox']), 1)                 # второй раз о том же не сообщаем
        self.go('watch.html')
        self.page.click('[data-del]')
        self.assertEqual(self.data()['watch'], {})
        self.page.click('.toast button')
        self.assertIn('iph17', self.data()['watch'])

    def test_leaving_the_page_at_once_loses_nothing(self):
        self.go('index.html')
        for path in ('p/iph17.html', 'p/a57.html', 'p/s26u.html'):
            self.go(path)
            self.page.evaluate("document.querySelector('.actions [data-fav]').click(); location.href = '../cabinet.html'")
            self.page.wait_for_url('**/cabinet.html')
            self.wait('!!(window.CR && CR.D)')
        self.assertEqual(sorted(self.data()['favorites']), ['a57', 'iph17', 's26u'])

    def test_basket_and_link(self):
        self.go('p/iph17.html')
        self.page.click('.actions [data-basket]')
        self.page.evaluate('CR.store.saved()')
        self.go('basket.html')
        self.page.click('[data-more=iph17]')
        self.assertEqual(self.data()['basket'], {'iph17': 2})
        cost = self.page.locator('[data-cost]').first
        cost.fill('1500')
        cost.dispatch_event('change')
        self.assertEqual(list(self.data()['delivery'].values())[0]['cost'], 1500)
        self.go('basket.html?items=a57:3')
        self.assertEqual(self.page.locator('.basket-list output').inner_text(), '3')
        self.assertEqual(self.data()['basket'], {'iph17': 2})           # чужая корзина не затирает свою
        self.page.click('[data-take]')
        self.assertEqual(self.data()['basket'], {'iph17': 2, 'a57': 3})

    def test_compare(self):
        self.go('catalog.html')
        for i in range(3):
            self.page.locator('[data-cmp]').nth(i).click()
        self.page.evaluate('CR.store.saved()')
        self.go('compare.html')
        self.assertEqual(self.page.locator('.compare thead th').count(), 3)
        before = self.page.locator('.compare tbody tr').count()
        self.page.check('#diff')
        self.assertLessEqual(self.page.locator('.compare tbody tr').count(), before)
        self.page.locator('[data-remove]').first.click()
        self.assertEqual(self.page.locator('.compare thead th').count(), 2)

    def test_password_protects_the_profile(self):
        self.go('p/iph17.html')
        self.page.click('.actions [data-fav]')
        self.go('cabinet.html')
        self.page.click('[data-password]')
        self.page.fill('#p1', 'секрет-123')
        self.page.fill('#p2', 'секрет-124')
        self.page.click('dialog .dlg-foot .btn')
        self.assertIn('не совпали', self.text('dialog .wrong'))
        self.page.fill('#p2', 'секрет-123')
        self.page.click('dialog .dlg-foot .btn')
        self.page.wait_for_selector('dialog', state='detached')
        raw = self.page.evaluate('''new Promise((ok) => { const r = indexedDB.open('cenaradar'); r.onsuccess = () => { const q = r.result.transaction('profiles').objectStore('profiles').getAll(); q.onsuccess = () => ok(JSON.stringify(q.result)); }; })''')
        self.assertNotIn('iph17', raw)                                   # на диске только шифр
        other = self.go('cabinet.html', self.open_page())                # новая вкладка пароля не знает
        self.assertTrue(other.evaluate('CR.store.locked'))
        other.click('#banner [data-unlock]')
        other.fill('dialog input', 'не тот')
        other.click('dialog .dlg-foot .btn')
        self.wait('document.querySelector("dialog .wrong").textContent', other)
        other.fill('dialog input', 'секрет-123')
        other.click('dialog .dlg-foot .btn')
        self.wait('!CR.store.locked', other)
        self.assertIn('iph17', other.evaluate('CR.store.data.favorites'))

    def test_moving_to_another_device(self):
        self.go('p/iph17.html')
        self.page.click('.actions [data-fav]')
        self.page.fill('#target', '500000')
        self.page.click('#watch .btn')
        self.go('cabinet.html')
        self.page.click('[data-move]')
        self.page.wait_for_selector('dialog svg.qr')
        link = self.page.input_value('dialog input')
        phone = self.browser.new_context()
        self.addCleanup(phone.close)
        page = phone.new_page()
        page.goto(link)
        page.click('[data-as=merge]')
        self.wait('!!CR.store.data.watch.iph17', page)
        self.assertEqual(page.evaluate('CR.store.data.watch.iph17.target'), 500000)
        self.assertNotIn('take=', page.url)

    def test_purchase_backup_and_profiles(self):
        self.go('p/iph17.html')
        self.page.click('#bought')
        self.page.fill('#buy-price', '580 000')
        self.page.click('dialog .dlg-foot .btn')
        self.page.evaluate('CR.store.saved()')
        self.go('cabinet.html')
        self.assertIn('580 000', self.text('#purchases tbody'))
        with self.page.expect_download() as got:
            self.page.click('[data-save]')
        with open(got.value.path(), encoding='utf-8') as f:
            saved = f.read()
        self.assertEqual(json.loads(saved)['data']['purchases'][0]['price'], 580000)
        self.page.click('[data-new]')
        self.page.fill('dialog input', 'Второй')
        self.page.click('dialog .dlg-foot .btn')
        self.wait('CR.store.name === "Второй"')
        self.assertEqual(self.data()['purchases'], [])
        self.page.set_input_files('#file', {'name': 'copy.json', 'mimeType': 'application/json', 'buffer': saved.encode()})
        self.page.click('[data-as=merge]')
        self.wait('CR.store.data.purchases.length === 1')

    def test_data_of_the_first_version_is_kept(self):
        self.page.goto(self.base + 'robots.txt')
        self.page.evaluate("localStorage.setItem('cr:watch', JSON.stringify({iph17: 555000}))")
        self.go('watch.html')
        self.assertEqual(self.data()['watch']['iph17']['target'], 555000)

    def test_tabs_share_data(self):
        self.go('index.html')
        other = self.go('p/iph17.html', self.open_page())
        other.click('.actions [data-fav]')
        self.wait('CR.store.data.favorites.iph17')

    # ---- Данные и инструменты --------------------------------------------------

    def test_sql_console(self):
        self.go('database.html')
        self.page.wait_for_selector('.sql-result table')
        self.page.fill('#sql', "SELECT name FROM shops WHERE id = 'technodom'")
        self.page.press('#sql', 'Control+Enter')
        self.wait('document.querySelector("#out tbody") && document.querySelector("#out tbody").innerText.trim() === "Technodom"')
        self.page.fill('#sql', 'SELECT нет')
        self.page.click('#run')
        self.page.wait_for_selector('#out [role=alert]')
        for key in self.page.eval_on_selector_all('#samples option', 'o => o.map(x => x.value).filter(Boolean)'):
            self.page.select_option('#samples', key)
            self.wait('!document.querySelector("#run").disabled')
            self.assertEqual(self.page.locator('#out [role=alert]').count(), 0, key)

    def test_endless_query_is_stopped(self):
        self.page.add_init_script('window.setTimeout = ((old) => (f, ms, ...a) => old(f, ms === 15000 ? 400 : ms, ...a))(window.setTimeout)')
        self.go('database.html')
        self.page.wait_for_selector('.sql-result table')
        self.page.fill('#sql', 'WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM t) SELECT count(*) FROM t')
        self.page.click('#run')
        self.page.wait_for_selector('#out [role=alert]')
        self.assertIn('Запрос остановлен', self.text('#out'))
        self.page.fill('#sql', 'SELECT 2 + 2 AS four')
        self.page.click('#run')
        self.wait('document.querySelector("#out tbody") && document.querySelector("#out tbody").innerText.trim() === "4"')

    def test_demo_history_is_marked(self):
        self.go('analytics.html')
        self.page.click('#demo-on')
        self.page.wait_for_selector('#banner .note.tag')
        self.assertIn('выдумана', self.text('#banner'))
        self.wait('document.querySelectorAll("#index-chart svg path").length > 0')
        self.page.click('[data-demo-off]')
        self.wait('window.CR && CR.D && !CR.D.raw.demo')

    @unittest.skipUnless(ENGINE == 'chrome', 'в этом движке Playwright не отключает сеть у фонового обработчика')
    def test_works_offline(self):
        self.go('index.html')
        self.page.evaluate('navigator.serviceWorker.ready')
        self.wait('caches.keys().then((k) => k.length > 0)')
        self.page.wait_for_timeout(500)
        self.page.reload()
        self.context.set_offline(True)
        self.go('catalog.html')
        self.assertGreater(self.page.locator('.label').count(), 5)
        self.assertIn('Нет подключения', self.text('#banner'))
        self.page.goto(self.base + 'api.html')
        self.assertIn('Нет подключения', self.text('h1'))
        self.errors = [e for e in self.errors if 'ERR_INTERNET_DISCONNECTED' not in e and 'Failed to load' not in e]

    # ---- Админ-панель ----------------------------------------------------------

    def test_admin_panel(self):
        with open(os.path.join(ROOT, 'config', 'catalog.json'), encoding='utf-8') as f:
            catalog = f.read()
        calls = []

        def github(route):
            r, path = route.request, route.request.url.split('api.github.com')[1]
            body = r.post_data_json if r.post_data else None
            calls.append((r.method, path, body, r.headers.get('authorization')))
            answer = {}
            if path == '/user':
                answer = {'login': 'owner'}
            elif path.endswith('/cenaradar'):
                answer = {'permissions': {'push': True}}
            elif '/contents/config/catalog.json' in path and r.method == 'GET':
                answer = {'sha': 'one', 'content': base64.b64encode(catalog.encode()).decode()}
            elif '/contents/' in path and r.method == 'PUT':
                answer = {'content': {'sha': 'two'}}
            elif '/actions/runs' in path:
                answer = {'workflow_runs': []}
            elif '/issues' in path and r.method == 'GET':
                answer = [{'number': 5, 'title': 'Заявка: Honor', 'html_url': 'https://github.com/x', 'created_at': '2026-12-24T10:00:00Z', 'user': {'login': 'guest'},
                           'body': '### Название модели\n\nHonor 700, 256 ГБ\n\n### Ссылки на магазины\n\nhttps://www.technodom.kz/p/honor-700'}]
            if path.endswith('/dispatches'):
                route.fulfill(status=204, body='')
            else:
                route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=json.dumps(answer))
        self.new_window(service_workers='block')                          # иначе WebKit не дает подменить ответы GitHub
        self.context.route('https://api.github.com/**', github)
        self.go('admin.html')
        self.page.click('#do-build')
        self.assertFalse([c for c in calls if c[0] == 'POST'])            # без входа ничего не запускается
        self.page.fill('#token', 'test-token')
        self.page.click('#login .btn')
        self.page.wait_for_selector('#logout')
        self.page.click('#do-build')
        self.until(lambda: [c for c in calls if c[0] == 'POST'])
        self.assertIn('/actions/workflows/site.yml/dispatches', [c for c in calls if c[0] == 'POST'][0][1])
        self.page.click('#tab-requests')
        self.page.click('[data-take]')
        self.assertEqual(self.page.input_value('dialog [name=match]'), 'honor 700 256')
        self.page.fill('dialog [name=brand]', 'Honor')
        self.page.click('dialog .dlg-foot .btn')
        self.page.click('#save')
        self.wait('!document.querySelector("#save")')
        put = [c for c in calls if c[0] == 'PUT'][0]
        saved = json.loads(base64.b64decode(put[2]['content']))
        self.assertEqual((put[3], put[2]['sha'], saved['products'][-1]['urls']), ('Bearer test-token', 'one', {'technodom': 'https://www.technodom.kz/p/honor-700'}))
        self.assertEqual(saved['products'][:-1], json.loads(catalog)['products'])


if __name__ == '__main__':
    unittest.main()
