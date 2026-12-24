# -*- coding: utf-8 -*-
"""Официальные курсы валют Национального банка Казахстана."""
import datetime as dt
import urllib.request
import xml.etree.ElementTree as ET

URL = 'https://nationalbank.kz/rss/rates_all.xml'
CURRENCIES = ('USD', 'EUR', 'RUB', 'CNY')


def parse_rates(xml_text):
    """[(день, валюта, сколько тенге стоит одна единица), ...]"""
    result = []
    for item in ET.fromstring(xml_text).iter('item'):
        code = (item.findtext('title') or '').strip()
        if code not in CURRENCIES:
            continue
        day = dt.datetime.strptime(item.findtext('pubDate').strip(), '%d.%m.%Y').date().isoformat()
        units = float(item.findtext('quant') or 1)
        result.append((day, code, round(float(item.findtext('description')) / units, 4)))
    return result


def update(con, url=URL, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'CenaRadarBot/2.0'}),
                                timeout=timeout) as r:
        rates = parse_rates(r.read())
    con.executemany('INSERT OR REPLACE INTO rates VALUES (?,?,?)', rates)
    con.commit()
    return rates
