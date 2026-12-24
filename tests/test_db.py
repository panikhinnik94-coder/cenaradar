# -*- coding: utf-8 -*-
"""База данных: миграции, ограничения, представления."""
import os
import sqlite3
import tempfile
import unittest

from radar import catalog, collect, db
from tests.helpers import make_db, offer_id, small_catalog


class Schema(unittest.TestCase):
    def test_migrations_run_once(self):
        con = make_db(self)
        self.assertEqual(db.migrate(con), [])
        self.assertEqual(con.execute('SELECT count(*) FROM schema_migrations').fetchone()[0], 4)

    def test_constraints(self):
        con = make_db(self)
        for sql in ("INSERT INTO offers (product_id, shop_id, url) VALUES ('нет', 'a', 'x')",
                    "INSERT INTO offers (product_id, shop_id, url) VALUES ('a57', 'a', 'x')",
                    'INSERT INTO price_points (offer_id, seen_from, seen_to, price, availability) '
                    "VALUES (1, '2026-12-02', '2026-12-02', 0, 'in_stock')",
                    'INSERT INTO price_points (offer_id, seen_from, seen_to, price, availability) '
                    "VALUES (1, '2026-12-02', '2026-12-01', 10, 'in_stock')"):
            with self.assertRaises(sqlite3.IntegrityError, msg=sql):
                con.execute(sql)


class Copy(unittest.TestCase):
    def test_building_the_site_does_not_touch_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'radar.db')
            con = db.connect(path)
            catalog.sync(con, small_catalog(), '2026-12-01')
            con.close()
            with open(path, 'rb') as f:
                before = f.read()
            con = db.copy(path)
            con.execute('DELETE FROM offers')
            con.commit()
            con.close()
            with open(path, 'rb') as f:
                self.assertEqual(f.read(), before)


class Views(unittest.TestCase):
    def setUp(self):
        self.con = make_db(self)
        self.run = collect.start_run(self.con, 'test', '2026-12-01')

    def put(self, shop, at, price, availability='in_stock'):
        collect.record(self.con, offer_id(self.con, shop), self.run, at,
                       {'name': 'A57', 'price': price, 'availability': availability})

    def test_best_price_and_spread(self):
        self.put('a', '2026-12-24T10:00:00+05:00', 270000)
        self.put('b', '2026-12-24T10:00:00+05:00', 300000)
        row = self.con.execute('SELECT * FROM v_best_prices').fetchone()
        self.assertEqual((row['best_price'], row['spread'], row['spread_pct'], row['shops_in_stock']), (270000, 30000, 10.0, 2))
        rating = {r['shop_id']: (r['best_count'], r['avg_overprice_pct']) for r in self.con.execute('SELECT * FROM v_shop_rating')}
        self.assertEqual(rating, {'a': (1, 0.0), 'b': (0, 11.11)})

    def test_stale_and_sold_out_offers_do_not_win(self):
        self.put('a', '2026-12-10T10:00:00+05:00', 200000)
        self.put('b', '2026-12-24T10:00:00+05:00', 300000)
        self.assertEqual(self.con.execute('SELECT best_price FROM v_best_prices').fetchone()[0], 300000)
        self.put('a', '2026-12-24T11:00:00+05:00', 200000, 'out_of_stock')
        self.assertEqual(self.con.execute('SELECT best_price FROM v_best_prices').fetchone()[0], 300000)

    def test_changes(self):
        self.put('a', '2026-12-23T10:00:00+05:00', 200000)
        self.put('a', '2026-12-24T10:00:00+05:00', 190000)
        row = self.con.execute('SELECT * FROM v_price_changes').fetchone()
        self.assertEqual((row['shop'], row['delta'], row['delta_pct']), ('Магазин А', -10000, -5.0))


class Sync(unittest.TestCase):
    def test_removed_product_keeps_history(self):
        data = small_catalog()
        con = make_db(self, data)
        run = collect.start_run(con, 'test', '2026-12-01')
        collect.record(con, offer_id(con, 'a'), run, '2026-12-02', {'name': 'A57', 'price': 100})
        catalog.sync(con, dict(data, products=[]), '2026-12-03')
        self.assertEqual(con.execute('SELECT active FROM products').fetchone()[0], 0)
        self.assertEqual(con.execute('SELECT count(*) FROM price_points').fetchone()[0], 1)
        catalog.sync(con, data, '2026-12-04')
        self.assertEqual(con.execute('SELECT count(*) FROM offers WHERE active = 1').fetchone()[0], 2)


class Catalog(unittest.TestCase):
    def errors(self, **changes):
        data = small_catalog()
        data['products'][0].update(changes)
        return catalog.validate(data)

    def test_good_catalog(self):
        self.assertEqual(self.errors(), [])

    def test_mistakes(self):
        self.assertIn('допустимы строчные', self.errors(id='A 57')[0])
        self.assertIn('неизвестная категория', self.errors(category='fridge')[0])
        self.assertIn('не заполнено поле title', self.errors(title=' ')[0])
        self.assertIn('нет слов для проверки', self.errors(match=[])[0])
        self.assertIn('одновременно', self.errors(exclude=['a57'])[0])
        self.assertIn('должна быть числом', self.errors(specs={'ram': '8 ГБ'})[0])
        self.assertIn('не ведет на сайт магазина', self.errors(urls={'a': 'https://evil.example/p/a57'})[0])
        self.assertIn('неизвестный магазин', self.errors(urls={'x': 'https://shop-a.kz/1'})[0])

    def test_duplicates(self):
        data = small_catalog()
        data['products'].append(dict(data['products'][0]))
        text = ' '.join(catalog.validate(data))
        self.assertIn('код товара повторяется', text)
        self.assertIn('такая же ссылка', text)


if __name__ == '__main__':
    unittest.main()
