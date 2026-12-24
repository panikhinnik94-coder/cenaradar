# -*- coding: utf-8 -*-
"""Разбор страниц: фрагменты настоящих карточек магазинов от 02.12.2026."""
import unittest

from radar import parse
from tests.helpers import fixture


def ld(body):
    return '<script type="application/ld+json">%s</script>' % body


class RealPages(unittest.TestCase):
    def test_technodom(self):
        o = parse.extract(fixture('technodom.html'), 'technodom')
        self.assertEqual((o['price'], o['currency'], o['availability']), (279990, 'KZT', 'in_stock'))
        self.assertIn('Galaxy A57', o['name'])

    def test_sulpak_encoded_plus_and_old_price(self):
        o = parse.extract(fixture('sulpak.html'), 'sulpak')
        self.assertEqual((o['price'], o['old_price'], o['availability']), (699890, 879990, 'in_stock'))

    def test_sulpak_without_discount(self):
        page = fixture('sulpak.html').replace('data-discount ="180100"', 'data-discount ="0"')
        self.assertIsNone(parse.extract(page, 'sulpak')['old_price'])

    def test_alser_graph_and_return_policy(self):
        o = parse.extract(fixture('alser.html'), 'alser')
        self.assertEqual((o['price'], o['return_days'], o['shipping']), (614190, 14, None))

    def test_shopkz_string_price_and_short_availability(self):
        o = parse.extract(fixture('shopkz.html'), 'shopkz')
        self.assertEqual((o['price'], o['availability']), (259990, 'in_stock'))

    def test_page_built_by_scripts_has_no_price(self):
        self.assertIsNone(parse.extract(fixture('spa.html'), 'mechta'))


class Prices(unittest.TestCase):
    def test_formats(self):
        cases = {'699 890': 699890, '28900': 28900, 699890: 699890, '1 234,00': 1234, '89 990 ₸': 89990,
                 '89\u00a0990 тг.': 89990, '1,234.50': 1234, '0': None, '': None, None: None, 'нет': None, True: None}
        for raw, expected in cases.items():
            self.assertEqual(parse.parse_price(raw), expected, raw)

    def test_cheapest_of_several_offers(self):
        page = ld('{"@type":"Product","name":"X","offers":[{"price":"150000"},{"price":"120000"}]}')
        self.assertEqual(parse.extract(page)['price'], 120000)

    def test_aggregate_offer(self):
        page = ld('{"@type":"Product","name":"X","offers":{"@type":"AggregateOffer","lowPrice":"99 990"}}')
        self.assertEqual(parse.extract(page)['price'], 99990)

    def test_trailing_comma(self):
        self.assertEqual(parse.extract(ld('{"@type":"Product","name":"X","offers":{"price":5000,},}'))['price'], 5000)

    def test_meta_tag_instead_of_json(self):
        o = parse.extract('<meta property="product:price:amount" content="45990"><h1>Наушники Y</h1>')
        self.assertEqual((o['price'], o['name'], o['source']), (45990, 'Наушники Y', 'markup'))

    def test_out_of_stock(self):
        page = ld('{"@type":"Product","name":"X","offers":{"price":1,"availability":"http://schema.org/OutOfStock"}}')
        self.assertEqual(parse.extract(page)['availability'], 'out_of_stock')


class Matching(unittest.TestCase):
    IPHONE = (['iphone', '17', '256'], ['pro', 'max', 'air', '17e'])

    def test_right_model(self):
        self.assertTrue(parse.matches('Смартфон Apple iPhone 17 8/256GB/6.3/48 Black', *self.IPHONE))
        self.assertTrue(parse.matches('Смартфон Samsung Galaxy A57, 8 GB, 256 GB, Gray', ['galaxy', 'a57', '256']))

    def test_word_written_together_or_apart(self):
        for name in ('Samsung Galaxy Z Fold8 12/256GB', 'Samsung Galaxy Z Fold 8, 256 ГБ'):
            self.assertTrue(parse.matches(name, ['galaxy', 'fold_8', '256']), name)
        self.assertFalse(parse.matches('Samsung Galaxy Z Fold7 256GB 8', ['galaxy', 'fold_8', '256']))
        self.assertTrue(parse.matches('Apple Watch Series 12, 46 мм', ['watch', '12', '46mm']))

    def test_similar_names_are_not_mixed_up(self):
        self.assertFalse(parse.matches('Смартфон Samsung Galaxy S26+, 12 GB, 512 GB', ['galaxy', 's26', '512'], ['plus']))
        self.assertTrue(parse.matches('Смартфон Huawei Pura 90s Pro, 12+512GB', ['pura', '90s', 'pro', '512']))
        self.assertFalse(parse.matches('RHINOSHIELD Защитный чехол для AirPods 4', ['airpods', '4']))
        self.assertFalse(parse.matches('Колонка портативная JBL GO 4, Red (SN:TL1591-LO0151396)', ['jbl', 'go', '4']))
        self.assertTrue(parse.matches('Чехол для AirPods 4', ['чехол', 'airpods', '4']))
        self.assertTrue(parse.matches('Смартфон Huawei Nova 15 Max, 8/256G, Blush Gold', ['nova', '15', 'max', '256']))
        self.assertTrue(parse.matches('Наушники Apple AirPods Pro 3rd Generation (MFHP4ZE/A)', ['airpods', 'pro', '3']))

    def test_neighbour_models(self):
        for name in ('Смартфон Apple iPhone 17e 8/256GB', 'Смартфон Apple iPhone 17 Pro 12/256GB',
                     'Смартфон Apple iPhone 17 8/512GB', 'Чехол для Apple iPhone 16 256GB'):
            self.assertFalse(parse.matches(name, *self.IPHONE), name)


if __name__ == '__main__':
    unittest.main()
