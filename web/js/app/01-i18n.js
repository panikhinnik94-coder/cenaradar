/* Язык страницы: строки, формы слов, числа, цены и даты. */
(function () {
  'use strict';
  const CR = window.CR, T = window.CR_T || {}, doc = document.documentElement;
  const SP = '\u00a0';
  CR.lang = doc.lang || 'ru';
  CR.base = doc.dataset.base || '';
  CR.root = doc.dataset.root || '';
  CR.currency = 'KZT';
  const SIGN = { KZT: '₸', USD: '$', EUR: '€', RUB: '₽', CNY: '¥' };
  CR.CURRENCIES = Object.keys(SIGN);

  /** Число с разделителями: 589 990 или 7,5. */
  CR.num = (v, digits) => {
    const s = Math.abs(v).toFixed(digits || 0).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, CR.lang === 'en' ? ',' : SP);
    if (s[1]) s[1] = s[1].replace(/0+$/, '');
    return (v < 0 ? '\u2212' : '') + s[0] + (s[1] ? (CR.lang === 'en' ? '.' : ',') + s[1] : '');
  };

  CR.t = (key, vars) => {
    const s = T[key];
    if (s === undefined) { console.warn('нет строки', key); return key; }
    return s.replace(/\{(\w+)(?::(\w+))?\}/g, (m, name, unit) => {
      const v = (vars || {})[name];
      if (v === undefined) return m;
      return unit ? CR.num(v, v % 1 ? 1 : 0) + SP + CR.plural(v, T['unit.' + unit] || unit, CR.lang) : v;
    });
  };
  CR.has = (key) => T[key] !== undefined;

  /** Сумма в тенге, пересчитанная в выбранную валюту. */
  CR.inCurrency = (v) => { const r = ((window.CR_DATA || {}).rates || {})[CR.currency]; return CR.currency !== 'KZT' && r ? v / r : v; };

  /** Цена в выбранной валюте. Другие валюты пересчитываются по курсу Национального банка. */
  CR.money = (v, opt) => {
    opt = opt || {};
    const rates = (window.CR_DATA || {}).rates, cur = opt.cur || CR.currency, rate = cur === 'KZT' ? 1 : (rates || {})[cur];
    const n = rate ? v / rate : v, sign = rate ? SIGN[cur] : SIGN.KZT;
    const text = CR.num(Math.abs(n), n && Math.abs(n) < 100 && cur !== 'KZT' ? 2 : 0) + SP + sign;
    return (v < 0 ? '\u2212' : opt.plus && v > 0 ? '+' : '') + text;
  };
  CR.pct = (v, opt) => (v < 0 ? '\u2212' : opt && opt.plus && v > 0 ? '+' : '') + CR.num(Math.abs(v), 1) + (CR.lang === 'en' ? '%' : SP + '%');

  const names = (key) => (T[key] || '').split(';');
  const two = (n) => String(n).padStart(2, '0');
  const time = (p) => two(p.h) + ':' + two(p.min);
  /** kind: short «24 дек», day «24 декабря», full «24 декабря 2026», time «24 декабря, 15:45», clock «15:45». */
  CR.date = (value, kind) => {
    const ms = typeof value === 'string' ? CR.ms(value.length === 10 ? value + 'T12:00' : value) : value, p = CR.parts(ms);
    if (kind === 'clock') return time(p);
    const year = p.y !== CR.parts(Date.now()).y || kind === 'full';
    const month = names(kind === 'short' ? 'date.months' : 'date.long')[p.m];
    const day = CR.lang === 'en' ? month + SP + p.d + (year ? ', ' + p.y : '')
      : CR.lang === 'kk' && year ? p.y + SP + 'ж. ' + p.d + SP + month : p.d + SP + month + (year ? SP + p.y : '');
    return kind === 'time' ? CR.t('date.at', { d: day, t: time(p) }) : day;
  };
  CR.ago = (ms, now) => {
    const min = Math.max(0, ((now || Date.now()) - ms) / 60000);
    if (min < 1) return CR.t('date.now');
    if (min < 60) return CR.t('date.minutes', { n: Math.floor(min) });
    if (min < 24 * 60) return CR.t('date.hours', { n: Math.floor(min / 60) });
    if (min < 14 * 24 * 60) return CR.t('date.days', { n: Math.floor(min / 1440) });
    return CR.date(ms, 'full');
  };
  CR.dayName = (day) => {
    const today = CR.day(Date.now());
    if (day === today) return CR.t('date.today');
    if (day === CR.day(Date.now() - CR.DAY)) return CR.t('date.yesterday');
    return CR.date(day, 'day');
  };

  /** Название из справочника на языке страницы. */
  CR.name = (item) => item[CR.lang] || item.ru;
  CR.title = (p) => (CR.lang === 'en' ? p.title.replace(/ГБ/g, 'GB').replace(/ТБ/g, 'TB') : p.title);
  /** «Apple iPhone 17, 256 ГБ» -> модель и уточнение. */
  CR.splitTitle = (p) => { const t = CR.title(p), i = t.indexOf(', '); return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 2)]; };
  CR.specValue = (spec, v) => {
    if (v === undefined || v === null) return null;
    if (spec.kind === 'flag') return CR.t(v ? 'yes' : 'no');
    if (spec.kind === 'text') return CR.lang === 'en' ? String(v).replace(/ГБ/g, 'GB') : String(v);
    if (spec.id === 'year') return String(v);
    if (spec.id === 'storage' && v >= 1000) return CR.num(v / 1000, 1) + SP + (CR.lang === 'en' ? 'TB' : 'ТБ');
    if (spec.unit === 'g' && v >= 1000) return CR.t('unit.kg', { v: CR.num(v / 1000, 2) }).replace(/ /g, SP);
    const text = CR.num(v, v % 1 ? 2 : 0);
    return spec.unit ? CR.t('unit.' + spec.unit, { v: text }).replace(/ /g, SP) : text;
  };
  /** Название с маленькой буквы для середины фразы; HDMI и SIM не трогаем. */
  CR.lower = (s) => (/^\p{Lu}(\p{Ll}|$)/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  CR.status = (s) => {
    if (/^http /.test(s)) return CR.t('status.http', { v: s.slice(5) });
    return CR.t('status.' + (s === 'no price' ? 'noprice' : ['ok', 'mismatch', 'robots', 'suspect', 'new'].includes(s) ? s : 'error'));
  };
  CR.link = (page, query) => {
    const q = Object.entries(query || {}).filter((x) => x[1] !== undefined && x[1] !== null && x[1] !== '');
    return CR.root + page + (q.length ? '?' + q.map((x) => x[0] + '=' + encodeURIComponent(x[1]).replace(/%2C/g, ',')).join('&') : '');
  };
  /** Адрес страницы товара. Для товара, который добавили после сборки, есть общая страница. */
  CR.productUrl = (id) => CR.link('p/' + id + '.html');
})();
