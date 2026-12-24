# -*- coding: utf-8 -*-
"""Загрузка страниц: robots.txt, задержка между запросами к одному сайту,
повтор при временной ошибке. Только стандартная библиотека Python."""
import gzip
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import zlib

USER_AGENT = 'CenaRadarBot/1.0 (+uchebnyi proekt; price comparison)'
MIN_DELAY = 3.0       # пауза между запросами к одному сайту, с (минимум)
TIMEOUT = 20


class Fetcher:
    def __init__(self, user_agent=USER_AGENT, min_delay=MIN_DELAY, timeout=TIMEOUT,
                 sleep=time.sleep, clock=time.monotonic):
        self.ua = user_agent
        self.min_delay = min_delay
        self.timeout = timeout
        self.sleep, self.clock = sleep, clock
        self._robots = {}
        self._last = {}

    def _get(self, url):
        req = urllib.request.Request(url, headers={
            'User-Agent': self.ua,
            'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ru-KZ,ru;q=0.9',
            'Accept-Encoding': 'gzip, deflate',
        })
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            body = r.read()
            enc = (r.headers.get('Content-Encoding') or '').lower()
            if enc == 'gzip':
                body = gzip.decompress(body)
            elif enc == 'deflate':
                body = zlib.decompress(body)
            charset = r.headers.get_content_charset() or 'utf-8'
            return r.status, body.decode(charset, errors='replace')

    def robots(self, url):
        """Разобранный robots.txt сайта (с кэшем). Нет файла - разрешено все."""
        parts = urllib.parse.urlsplit(url)
        base = parts.scheme + '://' + parts.netloc
        if base not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                status, text = self._get(base + '/robots.txt')
                rp.parse(text.splitlines() if status == 200 else [])
            except urllib.error.HTTPError as e:
                deny = ['User-agent: *', 'Disallow: /']
                rp.parse([] if e.code in (404, 410) else deny)
            except Exception:   # нет связи - ничего не трогаем
                rp.parse(['User-agent: *', 'Disallow: /'])
            self._robots[base] = rp
        return self._robots[base]

    def allowed(self, url):
        return self.robots(url).can_fetch(self.ua, url)

    def delay_for(self, url):
        rp = self.robots(url)
        cd = rp.crawl_delay(self.ua) or rp.crawl_delay('*') or 0
        return max(float(cd), self.min_delay)

    def fetch(self, url, retries=1):
        """(status, html). Соблюдает robots.txt и паузу; при 5xx/таймауте - повтор."""
        if not self.allowed(url):
            return 'robots', None
        host = urllib.parse.urlsplit(url).netloc
        wait = self.delay_for(url) - (self.clock() - self._last.get(host, -1e9))
        if wait > 0:
            self.sleep(wait)
        for attempt in range(retries + 1):
            self._last[host] = self.clock()
            try:
                return self._get(url)
            except urllib.error.HTTPError as e:
                if e.code >= 500 and attempt < retries:
                    self.sleep(self.delay_for(url))
                    continue
                return e.code, None
            except Exception as e:          # таймаут, обрыв, DNS
                if attempt < retries:
                    self.sleep(self.delay_for(url))
                    continue
                return 'error: ' + type(e).__name__, None
