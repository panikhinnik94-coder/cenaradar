# -*- coding: utf-8 -*-
"""Полный цикл сбора: вместо магазина работает локальный веб-сервер."""
import unittest

from radar import collect
from radar.fetcher import Fetcher
from tests.helpers import fixture, make_db, offer_id, small_catalog, web_server


def day(n, hour=10):
    return '2026-12-%02dT%02d:00:00+05:00' % (n, hour)


class FullCycle(unittest.TestCase):
    def setUp(self):
        self.price = 279990
        self.robots = 'User-agent: *\nDisallow: /secret/\nCrawl-delay: 1\n'

    def answer(self, method, path, body):
        if path == '/robots.txt':
            return (200, self.robots) if self.robots else (503, 'сервер перегружен')
        if path == '/p/a57':
            return 200, fixture('technodom.html').replace('"price":279990', '"price":%d' % self.price)
        if path == '/p/spa':
            return 200, fixture('spa.html')
        if path == '/p/wrong':
            return 200, fixture('alser.html')               # здесь iPhone, а ждем Galaxy A57
        if path == '/p/broken':
            return 500, 'ошибка сервера'
        return 404, 'нет такой страницы'

    def open(self, base, pages):
        data = small_catalog(base)
        sample = data['products'][0]
        data['products'] = [dict(sample, id=p, urls={'a': '%s/%s/%s' % (base, 'secret' if p == 'secret' else 'p', p)})
                            for p in pages]
        return make_db(self, data)

    def run_once(self, con, at):
        sleeps = []
        result = collect.collect(con, clock=lambda: at, log=lambda *a: None,
                                 make_fetcher=lambda: Fetcher('TestBot/1.0', 0.0, sleep=sleeps.append))
        return result, sleeps

    def test_statuses(self):
        with web_server(self.answer) as (base, seen):
            con = self.open(base, ['a57', 'spa', 'wrong', 'gone', 'secret', 'broken'])
            totals, sleeps = self.run_once(con, day(2))
        self.assertEqual({r['product_id']: r['status'] for r in con.execute('SELECT * FROM offers')},
                         {'a57': 'ok', 'spa': 'no price', 'wrong': 'mismatch', 'gone': 'http 404',
                          'secret': 'robots', 'broken': 'http 500'})
        self.assertEqual((totals['checked'], totals['ok'], totals['failed']), (6, 1, 5))
        self.assertEqual(con.execute('SELECT count(*) FROM run_errors').fetchone()[0], 5)
        paths = [s[1] for s in seen]
        self.assertNotIn('/secret/secret', paths)            # запрещенное в robots.txt не открывали
        self.assertEqual(paths.count('/p/broken'), 2)        # при ошибке сервера была вторая попытка
        self.assertEqual(paths.count('/p/gone'), 1)          # а при 404 повтора нет
        self.assertTrue(sleeps and all(s > 0.9 for s in sleeps))   # Crawl-delay: 1 соблюдается
        self.assertEqual(seen[0][3]['User-Agent'], 'TestBot/1.0')

    def test_history_grows_only_on_change(self):
        with web_server(self.answer) as (base, _):
            con = self.open(base, ['a57'])
            self.run_once(con, day(2))
            self.run_once(con, day(2, 16))
            points = con.execute('SELECT * FROM price_points').fetchall()
            self.assertEqual([(p['price'], p['seen_from'], p['seen_to']) for p in points],
                             [(279990, day(2), day(2, 16))])
            self.price = 269990
            totals, _ = self.run_once(con, day(3))
        self.assertEqual(totals['changed'], 1)
        self.assertEqual([p[0] for p in con.execute('SELECT price FROM price_points ORDER BY id')], [279990, 269990])
        event = con.execute("SELECT * FROM events WHERE kind = 'price_down'").fetchone()
        self.assertEqual((event['price_was'], event['price_now'], event['at']), (279990, 269990, day(3)))

    def test_no_robots_answer_means_no_requests(self):
        self.robots = None
        with web_server(self.answer) as (base, seen):
            con = self.open(base, ['a57'])
            totals, _ = self.run_once(con, day(2))
        self.assertEqual(totals['ok'], 0)
        self.assertEqual([s[1] for s in seen], ['/robots.txt', '/robots.txt'])   # сервер был перегружен: одна повторная попытка
        self.assertEqual({r[0] for r in con.execute('SELECT status FROM offers')}, {'http 503'})

    def test_refused_robots_is_not_asked_twice(self):
        def refuse(method, path, body):
            return 403, 'нельзя'
        with web_server(refuse) as (base, seen):
            fetcher = Fetcher('TestBot/1.0', 0.0, sleep=lambda s: None)
            self.assertEqual([fetcher.fetch(base + '/p/1'), fetcher.fetch(base + '/p/2')], [(403, None), (403, None)])
        self.assertEqual([s[1] for s in seen], ['/robots.txt'])


class Plan(unittest.TestCase):
    def test_home_shops_wait_for_a_direct_request(self):
        data = small_catalog()
        data['shops'][1]['status'] = 'home'
        con = make_db(self, data)
        self.assertEqual(list(collect.plan(con)), ['a'])
        self.assertEqual(list(collect.plan(con, home=True)), ['b'])
        self.assertEqual(list(collect.plan(con, only=['b'])), ['b'])
        self.assertEqual(list(collect.plan(con, only=['c'])), [])

    def test_only_new_links(self):
        con = make_db(self)
        run = collect.start_run(con, 'test', day(1))
        collect.record(con, offer_id(con, 'a'), run, day(1), {'name': 'Galaxy A57', 'price': 1000})
        self.assertEqual(list(collect.plan(con, new=True)), ['b'])

    def test_empty_round_leaves_no_trace(self):
        con = make_db(self)
        con.execute('UPDATE offers SET checked_at = ?', (day(1),))
        totals = collect.collect(con, new=True, log=lambda *a: None)
        self.assertEqual((totals['checked'], con.execute('SELECT count(*) FROM runs').fetchone()[0]), (0, 0))


class Records(unittest.TestCase):
    def setUp(self):
        self.con = make_db(self)
        self.offer = offer_id(self.con, 'a')
        self.run = collect.start_run(self.con, 'test', day(1))

    def put(self, at, price, **extra):
        return collect.record(self.con, self.offer, self.run, at,
                              dict({'name': 'Galaxy A57', 'price': price, 'availability': 'in_stock'}, **extra))

    def test_jump_needs_second_check(self):
        self.put(day(1), 280000)
        self.assertEqual(self.put(day(2), 23333), 'suspect')           # похоже на платеж в месяц
        self.assertEqual(self.con.execute('SELECT price, status FROM offers WHERE id = ?', (self.offer,)).fetchone()[:],
                         (280000, 'suspect'))
        self.assertEqual(self.put(day(3), 281000), 'changed')          # магазин исправился сам
        self.assertEqual(self.put(day(4), 23333), 'suspect')
        self.assertEqual(self.put(day(5), 23333), 'changed')           # цена подтвердилась дважды

    def test_old_price_lives_while_price_is_the_same(self):
        self.put(day(1), 280000, old_price=300000)
        self.assertEqual(self.put(day(2), 280000), 'same')
        self.assertEqual(self.put(day(3), 270000), 'changed')
        self.assertIsNone(self.con.execute('SELECT old_price FROM offers WHERE id = ?', (self.offer,)).fetchone()[0])

    def test_old_price_below_current_is_dropped(self):
        self.put(day(1), 280000, old_price=280000)
        self.assertIsNone(self.con.execute('SELECT old_price FROM price_points').fetchone()[0])

    def test_check_from_the_past_is_refused(self):
        self.put(day(5), 280000)
        with self.assertRaises(ValueError):
            self.put(day(4), 270000)

    def test_stock_events(self):
        self.put(day(1), 280000)
        self.put(day(2), 280000, availability='out_of_stock')
        self.put(day(3), 275000)
        self.assertEqual([(r[0][:10], r[1]) for r in self.con.execute('SELECT at, kind FROM events ORDER BY at, kind')],
                         [('2026-12-01', 'new'), ('2026-12-02', 'gone'), ('2026-12-03', 'in_stock'), ('2026-12-03', 'price_down')])


if __name__ == '__main__':
    unittest.main()
