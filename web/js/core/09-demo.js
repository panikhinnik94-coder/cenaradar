/* Демонстрационный режим: вымышленная история за полгода, чтобы показать графики в полном объеме. */
(function (root) {
  'use strict';
  const CR = root.CR;
  const random = (seed) => () => {                     // mulberry32: при том же зерне получается та же история
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const iso = (ms) => new Date(ms + 5 * 3600000).toISOString().slice(0, 16);

  CR.demo = (data, days) => {
    days = days || 180;
    const rnd = random(20261224), end = CR.ms(data.updated), start = end - days * CR.DAY, history = {}, events = [];
    let id = 900000;
    const offers = data.offers.filter((o) => o.price > 0).map((o) => {
      const base = data.offers.filter((x) => x.product === o.product && x.price > 0).reduce((m, x) => Math.min(m, x.price), Infinity);
      const round = (v) => Math.max(1000, Math.round(v / 1000) * 1000 - 10);
      let t = start + rnd() * 3 * CR.DAY, price = round(base * (1.08 + rnd() * 0.14)), av = 1, points = [];
      while (t < end) {
        const step = (5 + rnd() * 24) * CR.DAY, next = Math.min(end, t + step), old = rnd() < 0.35 ? round(price * (1.06 + rnd() * 0.12)) : null;
        points.push([iso(t), iso(next), price, av].concat(old ? [old] : []));
        t = next;
        if (t >= end) break;
        const r = rnd(), was = price, wasAv = av;
        price = round(price * (r < 0.55 ? 1 - rnd() * 0.055 : r < 0.85 ? 1 + rnd() * 0.04 : 0.93));
        price = Math.max(price, round(base * 0.9));
        av = rnd() < 0.07 ? 0 : 1;
        const ev = { product: o.product, shop: o.shop, at: iso(t) + ':00+05:00', was, now: price };
        if (price !== was) events.push(Object.assign({ id: id++, kind: price < was ? 'price_down' : 'price_up' }, ev));
        if (av !== wasAv) events.push(Object.assign({ id: id++, kind: av ? 'in_stock' : 'gone' }, ev));
      }
      history[o.product + ':' + o.shop] = points;
      const last = points[points.length - 1];
      return Object.assign({}, o, { price: last[2], old: last[4] || null, av: ['out_of_stock', 'in_stock'][last[3]], ok: data.updated, checked: data.updated, status: 'ok', fresh: 1 });
    });
    return { data: Object.assign({}, data, { demo: true, offers, since: iso(start) + ':00+05:00', errors: [],
      events: events.sort((a, b) => (a.at < b.at ? 1 : -1)) }), history };
  };
})(typeof window === 'undefined' ? globalThis : window);
