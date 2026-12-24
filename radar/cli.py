# -*- coding: utf-8 -*-
"""Команды проекта: python -m radar <команда>.

  init      создать базу данных и загрузить сохраненные срезы цен
  check     проверить каталог config/catalog.json
  collect   обойти магазины и записать цены
  rates     загрузить официальные курсы валют
  discover  найти недостающие ссылки по картам сайтов магазинов
  probe     проверить, можно ли подключить магазин или страницу товара (--url)
  request   проверить ссылки из заявки посетителя (текст в переменной BODY)
  notify    отправить снижения цен в Telegram-канал
  build     собрать сайт в папку dist
  serve     собрать сайт и открыть его на http://localhost:8000
  stats     показать, что лежит в базе
"""
import argparse
import functools
import glob
import http.server
import json
import os
import sys

from . import __version__, catalog, collect, db, details, discover, notify, probe, rates, request, site
from .fetcher import Fetcher

ROOT = site.ROOT


def path(*parts):
    return os.path.join(ROOT, *parts)


def settings():
    with open(path('config', 'site.json'), encoding='utf-8') as f:
        return json.load(f)


def user_agent():
    """Магазин видит, кто и зачем открывает его страницы."""
    return 'CenaRadarBot/%s (+https://github.com/%s)' % (__version__, settings()['repo'])


def load_catalog():
    data = catalog.load(path('config', 'catalog.json'), path('config', 'shops.json'))
    errors = catalog.validate(data)
    if errors:
        raise SystemExit('Ошибки в каталоге:\n  ' + '\n  '.join(errors))
    return data


def open_db(args):
    """База всегда соответствует каталогу; в новую базу сначала попадают сохраненные срезы."""
    con = db.connect(args.db)
    catalog.sync(con, load_catalog(), db.now())
    if not con.execute('SELECT 1 FROM runs LIMIT 1').fetchone():
        for name in sorted(glob.glob(path('data', 'seed', '*.json'))):
            collect.import_points(con, name)
    return con


def cmd_init(args):
    open_db(args)
    return cmd_stats(args)


def cmd_check(args):
    data = load_catalog()
    print('Каталог в порядке: товаров %d, ссылок %d' % (
        len(data['products']), sum(len(p['urls']) for p in data['products'])))
    return 0


def cmd_collect(args):
    con = open_db(args)
    totals = collect.collect(con, args.shop, args.source, home=args.home, new=args.new,
                             make_fetcher=lambda: Fetcher(user_agent(), args.delay))
    print('Проверено %(checked)d, получено цен %(ok)d, изменилось %(changed)d, без цены %(failed)d' % totals)
    return 0 if totals['ok'] or not totals['checked'] or args.new else 1


def cmd_rates(args):
    try:
        found = rates.update(open_db(args))
    except Exception as e:                      # без курсов сайт работает, только в тенге
        print('Курсы валют не загружены: %s: %s' % (type(e).__name__, e))
        return 0
    print('Курсы валют: ' + ', '.join('%s %.2f' % r[1:] for r in found))
    return 0


def cmd_discover(args):
    return discover.run(path('config', 'catalog.json'), load_catalog(), path('config', 'wanted.json'),
                        lambda: discover.MapFetcher(user_agent(), args.delay), args.shop, args.product,
                        dump=args.dump, today=db.now()[:10])


def cmd_probe(args):
    import urllib.parse
    good = 0
    for url in args.url or []:
        fetcher = discover.MapFetcher(user_agent(), args.delay)
        if urllib.parse.urlsplit(url).path.strip('/'):
            good += probe.card(fetcher, url) is not None
        else:
            good += probe.shop(fetcher, url) > 0
    return 0 if good else 1


def cmd_request(args):
    print(request.answer(os.environ.get('BODY', ''), load_catalog()['shops'], lambda: Fetcher(user_agent(), args.delay)))
    return 0


def cmd_notify(args):
    with open(path('config', 'alerts.json'), encoding='utf-8') as f:
        notify.run(open_db(args), json.load(f), settings()['url'])
    return 0


def cmd_build(args):
    if not os.path.exists(args.db):
        open_db(args).close()
    con = db.copy(args.db)
    catalog.sync(con, load_catalog(), db.now())
    site.build(con, args.out, settings())
    con.close()
    return 0


def cmd_serve(args):
    cmd_build(args)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=args.out)
    print('http://localhost:%d/ (остановить: Ctrl+C)' % args.port)
    try:
        http.server.ThreadingHTTPServer(('127.0.0.1', args.port), handler).serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


def cmd_stats(args):
    con = db.connect(args.db)
    count = lambda sql: con.execute(sql).fetchone()[0]
    print('Товаров %d, предложений %d, цен в истории %d, изменений %d, запусков %d' % (
        count('SELECT count(*) FROM products WHERE active'), count('SELECT count(*) FROM offers WHERE active'),
        count('SELECT count(*) FROM price_points'),
        count("SELECT count(*) FROM events WHERE kind IN ('price_down', 'price_up')"),
        count('SELECT count(*) FROM runs')))
    for r in con.execute('SELECT * FROM v_shop_rating ORDER BY avg_overprice_pct'):
        print('  %-14s предложений %-3d лучших цен %-3d в среднем дороже лучшей на %.2f %%' % (
            r['shop'], r['offers'], r['best_count'], r['avg_overprice_pct']))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(prog='python -m radar', description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=sorted(n[4:] for n in globals() if n.startswith('cmd_')))
    parser.add_argument('--db', default=path('data', 'radar.db'), help='файл базы данных')
    parser.add_argument('--shop', action='append', help='только этот магазин (можно указать несколько раз)')
    parser.add_argument('--home', action='store_true', help='обойти магазины, которые не отвечают серверам GitHub')
    parser.add_argument('--new', action='store_true', help='только ссылки, которые еще ни разу не проверялись')
    parser.add_argument('--product', action='append', help='только этот товар')
    parser.add_argument('--dump', help='куда записать все, что нашла команда discover')
    parser.add_argument('--url', action='append', help='адрес магазина или карточки для команды probe')
    parser.add_argument('--source', default='manual', help='откуда запущен сбор, попадает в журнал')
    parser.add_argument('--delay', type=float, default=3.0, help='пауза между запросами к одному сайту, с')
    parser.add_argument('--out', default=path('dist'), help='папка готового сайта')
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace', line_buffering=True)
    return globals()['cmd_' + args.command](args)
