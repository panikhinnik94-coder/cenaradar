# -*- coding: utf-8 -*-
"""Общее для тестов: маленький каталог, база в памяти и веб-сервер вместо магазина."""
import contextlib
import http.server
import os
import threading

from radar import catalog, db

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = {'name': 'Тест', 'repo': 'owner/repo', 'url': 'https://example.kz/radar/'}


def fixture(name):
    with open(os.path.join(HERE, 'fixtures', name), encoding='utf-8') as f:
        return f.read()


def small_catalog(site='https://shop-a.kz', urls=None):
    return {
        'categories': [{'id': 'smartphone', 'ru': 'Смартфоны', 'kk': 'Смартфондар', 'en': 'Smartphones'}],
        'specs': [{'id': 'ram', 'ru': 'Память', 'kk': 'Жады', 'en': 'RAM', 'unit': 'gb', 'kind': 'number', 'better': 'high'},
                  {'id': 'os', 'ru': 'Система', 'kk': 'Жүйе', 'en': 'OS', 'unit': None, 'kind': 'text', 'better': 'none'}],
        'shops': [{'id': 'a', 'name': 'Магазин А', 'site': site, 'status': 'active'},
                  {'id': 'b', 'name': 'Магазин Б', 'site': 'https://shop-b.kz', 'status': 'active'},
                  {'id': 'c', 'name': 'Без цен', 'site': 'https://shop-c.kz', 'status': 'unsupported'}],
        'products': [{'id': 'a57', 'title': 'Samsung Galaxy A57', 'brand': 'Samsung', 'category': 'smartphone',
                      'added': '2026-12-01', 'match': ['galaxy', 'a57', '256'], 'exclude': [],
                      'specs': {'ram': 8, 'os': 'Android'},
                      'urls': urls or {'a': 'https://shop-a.kz/p/a57', 'b': 'https://shop-b.kz/p/a57'}}]}


def make_db(test, data=None):
    con = db.connect(':memory:')
    test.addCleanup(con.close)
    catalog.sync(con, data or small_catalog(), '2026-12-01T10:00:00+05:00')
    return con


def offer_id(con, shop, product='a57'):
    return con.execute('SELECT id FROM offers WHERE product_id = ? AND shop_id = ?', (product, shop)).fetchone()[0]


@contextlib.contextmanager
def web_server(answer):
    """answer(метод, путь, тело) -> (код, текст). Отдает (адрес, список запросов)."""
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            body = self.rfile.read(int(self.headers.get('Content-Length') or 0)).decode()
            seen.append((self.command, self.path, body, dict(self.headers)))
            code, text = answer(self.command, self.path, body)
            data = text if isinstance(text, bytes) else text.encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        do_POST = do_GET

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield 'http://127.0.0.1:%d' % server.server_port, seen
    finally:
        server.shutdown()
        server.server_close()
