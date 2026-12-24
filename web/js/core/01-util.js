/* Небольшие общие функции. Файлы папки core не трогают страницу, поэтому работают и в Node.js. */
(function (root) {
  'use strict';
  const CR = root.CR = root.CR || {};

  CR.DAY = 86400000;
  const KZ = 5 * 3600000;                       // время Казахстана, UTC+5

  /** Время из строки сборщика: «2026-12-24T15:45» или полная запись с поясом. */
  CR.ms = (iso) => Date.parse(iso.length <= 16 ? iso + ':00+05:00' : iso);
  /** День по времени Казахстана: 2026-12-24. */
  CR.day = (ms) => new Date(ms + KZ).toISOString().slice(0, 10);
  /** Составляющие даты по времени Казахстана, какой бы пояс ни стоял на компьютере. */
  CR.parts = (ms) => {
    const d = new Date(ms + KZ);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(),
      min: d.getUTCMinutes(), w: d.getUTCDay() };
  };

  CR.sum = (list) => list.reduce((a, b) => a + b, 0);
  CR.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  CR.round = (v, digits) => { const k = Math.pow(10, digits || 0); return Math.round(v * k) / k; };
  CR.median = (list) => {
    if (!list.length) return null;
    const s = list.slice().sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  CR.uniq = (list) => Array.from(new Set(list));
  CR.groupBy = (list, key) => {
    const out = new Map();
    list.forEach((x) => { const k = key(x); if (!out.has(k)) out.set(k, []); out.get(k).push(x); });
    return out;
  };

  /** «Круглые» деления шкалы: 1, 2, 2,5 или 5 на степень десяти. */
  CR.ticks = (lo, hi, count) => {
    if (hi <= lo) hi = lo + 1;
    const raw = (hi - lo) / Math.max(1, count), mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(CR.round(v, 6));
    return { step, list: out };
  };

  /** Форма слова при числе: русский язык различает один, два и пять. */
  CR.plural = (n, forms, lang) => {
    const f = forms.split(';');
    if (f.length === 1) return f[0];
    n = Math.abs(n);
    if (lang === 'en') return f[n === 1 ? 0 : 1];
    if (n % 1) return f[1];
    const a = n % 100, b = n % 10;
    return f[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2] || f[f.length - 1];
  };
})(typeof window === 'undefined' ? globalThis : window);
