# -*- coding: utf-8 -*-
"""Сообщения о снижении цен в Telegram-канал.

Нужны две переменные окружения: TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID. Если их нет,
сообщение никуда не уходит. Какие события считать важными, записано в config/alerts.json.
"""
import datetime as dt
import html
import json
import os
import urllib.parse
import urllib.request

from . import db

API = 'https://api.telegram.org'
FRESH_HOURS = 24          # старые события не рассылаем, даже если бот подключили позже


def money(value):
    return '{:,}'.format(value).replace(',', '\u00a0') + '\u00a0₸'


def pending(con, rules, now=None):
    """Важные события, о которых еще не сообщали."""
    now = now or db.now()
    since = (dt.datetime.fromisoformat(now) - dt.timedelta(hours=FRESH_HOURS)).isoformat(timespec='seconds')
    result = []
    for r in con.execute(
            'SELECT e.*, o.product_id, o.url, p.title, coalesce(s.name_in, s.name) AS shop, b.best_price '
            'FROM events e JOIN offers o ON o.id = e.offer_id JOIN products p ON p.id = o.product_id '
            'JOIN shops s ON s.id = o.shop_id LEFT JOIN v_best_prices b ON b.product_id = o.product_id '
            'WHERE e.notified = 0 AND e.at >= ? AND o.active = 1 ORDER BY e.at, e.id', (since,)):
        if r['kind'] not in rules['kinds']:
            continue
        if rules.get('products') and r['product_id'] not in rules['products']:
            continue
        if r['kind'] == 'price_down':
            drop = r['price_was'] - r['price_now']
            if drop < rules['min_drop'] or 100.0 * drop / r['price_was'] < rules['min_drop_pct']:
                continue
        result.append(r)
    return result


def compose(events, site):
    lines = []
    for e in events:
        link = '%sp/%s.html' % (site, e['product_id'])
        title = '<a href="%s">%s</a>' % (html.escape(link), html.escape(e['title']))
        if e['kind'] == 'price_down':
            drop = e['price_was'] - e['price_now']
            text = '%s подешевел в %s: %s вместо %s (минус %s)' % (
                title, html.escape(e['shop']), money(e['price_now']), money(e['price_was']), money(drop))
            if e['best_price'] == e['price_now']:
                text += '. Сейчас это лучшая цена'
        else:
            text = '%s снова в наличии в %s за %s' % (title, html.escape(e['shop']), money(e['price_now']))
        lines.append(text + '.')
    return '\n\n'.join(lines)


def send(text, token, chat, api=None):
    data = urllib.parse.urlencode({'chat_id': chat, 'text': text, 'parse_mode': 'HTML',
                                   'disable_web_page_preview': 'true'}).encode()
    with urllib.request.urlopen('%s/bot%s/sendMessage' % (api or API, token), data, timeout=20) as r:
        return json.load(r).get('ok', False)


def run(con, rules, site, env=os.environ, api=None, log=print):
    """Отправляет новые события. Возвращает число событий в сообщении."""
    events = pending(con, rules)
    if not events:
        log('Telegram: важных изменений нет')
        return 0
    token, chat = env.get('TELEGRAM_BOT_TOKEN'), env.get('TELEGRAM_CHAT_ID')
    if not token or not chat:
        log('Telegram: бот не подключен, событий без отправки %d' % len(events))
        return 0
    for start in range(0, len(events), 20):         # в одном сообщении не больше 20 событий
        send(compose(events[start:start + 20], site), token, chat, api)
    con.executemany('UPDATE events SET notified = 1 WHERE id = ?', [(e['id'],) for e in events])
    con.commit()
    log('Telegram: отправлено событий %d' % len(events))
    return len(events)
