/* Сравнение цен: лучшая цена, разница между магазинами, история, проверка скидки. */
(function (root) {
  'use strict';
  const CR = root.CR;
  CR.DEAL = 20;                // желтый ценник: в другом магазине дороже хотя бы на столько процентов
  const AV = ['out_of_stock', 'in_stock', 'preorder', 'unknown'];

  /** Собирает удобные указатели по данным сборщика. */
  CR.dataset = (data, history) => {
    const D = { raw: data, shops: data.shops, products: data.products, events: data.events,
      now: data.updated ? CR.ms(data.updated) : Date.now(), since: data.since ? CR.ms(data.since) : null };
    D.product = Object.fromEntries(data.products.map((p) => [p.id, p]));
    D.shop = Object.fromEntries(data.shops.map((s, i) => [s.id, Object.assign({ index: i }, s)]));
    D.spec = Object.fromEntries(data.specs.map((s) => [s.id, s]));
    D.offers = {};
    data.products.forEach((p) => { D.offers[p.id] = []; });
    data.offers.forEach((o) => { if (D.offers[o.product]) D.offers[o.product].push(o); });
    D.sum = {};
    data.products.forEach((p) => { D.sum[p.id] = CR.summary(D.offers[p.id]); });
    if (history) CR.attachHistory(D, history);
    return D;
  };

  CR.attachHistory = (D, history) => {
    D.history = {};
    D.products.forEach((p) => { D.history[p.id] = {}; });
    Object.keys(history).forEach((key) => {
      const [pid, shop] = key.split(':');
      if (!D.history[pid]) return;
      D.history[pid][shop] = history[key].map((h) => ({
        from: CR.ms(h[0]), to: CR.ms(h[1]), price: h[2], av: AV[h[3]], old: h[4] || null }));
    });
    return D;
  };

  /**
   * Сводка по предложениям одного товара. Лучшая цена ищется среди свежих предложений в наличии:
   * разница с магазином, где товара нет, сэкономить не поможет.
   */
  CR.summary = (offers) => {
    const list = offers.filter((o) => o.price > 0).slice().sort((a, b) => a.price - b.price || (a.shop < b.shop ? -1 : 1));
    const fresh = list.filter((o) => o.fresh), usable = fresh.length ? fresh : list;
    const inStock = usable.filter((o) => o.av === 'in_stock'), pool = inStock.length ? inStock : usable;
    const best = pool[0] || null;
    if (!best) return { list, pool, best: null, min: 0, max: 0, spread: 0, pct: 0, tied: [], inStock: 0, outdated: true };
    const max = pool[pool.length - 1].price;
    return { list, pool, best, min: best.price, max, spread: max - best.price,
      pct: CR.round((max - best.price) / max * 100, 1), tied: pool.filter((o) => o.price === best.price).map((o) => o.shop),
      inStock: inStock.length, soldOut: !inStock.length, outdated: !fresh.length };
  };

  /** Насколько цена выше лучшей. */
  CR.diff = (price, best) => ({ abs: price - best, pct: best ? CR.round((price - best) / best * 100, 1) : 0 });

  /** Цена магазина на момент t: последняя, которую увидели к этому времени. */
  CR.pointAt = (points, t) => {
    let found = null;
    for (const p of points || []) { if (p.from <= t) found = p; else break; }
    return found;
  };

  /** Лучшая цена товара по всем магазинам, как она менялась: [{t, price, shops}]. */
  CR.bestSeries = (D, pid) => {
    const h = (D.history || {})[pid] || {}, shops = Object.keys(h);
    const moments = CR.uniq([].concat(...shops.map((s) => h[s].map((p) => p.from)))).sort((a, b) => a - b);
    const out = [];
    moments.forEach((t) => {
      const seen = shops.map((s) => [s, CR.pointAt(h[s], t)]).filter((x) => x[1]);
      const stock = seen.filter((x) => x[1].av === 'in_stock'), pool = stock.length ? stock : seen;
      const price = Math.min(...pool.map((x) => x[1].price)), last = out[out.length - 1];
      if (last && last.price === price) return;
      out.push({ t, price, shops: pool.filter((x) => x[1].price === price).map((x) => x[0]) });
    });
    return out;
  };

  /** Изменение лучшей цены за последние days дней; null, если тогда товар еще не отслеживали. */
  CR.changeFor = (D, pid, days) => {
    const s = CR.bestSeries(D, pid), t0 = D.now - days * CR.DAY;
    let before = null;
    s.forEach((p) => { if (p.t <= t0) before = p; });
    if (!before) before = s.length > 1 ? s[0] : null;
    const now = D.sum[pid].best;
    return before && now ? { from: before.price, to: now.price, abs: now.price - before.price,
      pct: CR.round((now.price - before.price) / before.price * 100, 1), since: before.t } : null;
  };

  /**
   * Оценка текущей лучшей цены по истории наблюдений: сколько времени она была ниже, чем сейчас.
   * Пока наблюдений мало, честно отвечаем few.
   */
  CR.verdict = (D, pid, days) => {
    const best = D.sum[pid].best, all = CR.bestSeries(D, pid);
    if (!best || !all.length) return { level: 'none' };
    const from = Math.max(all[0].t, D.now - (days || 90) * CR.DAY), span = D.now - from;
    const h = D.history[pid];
    const checks = CR.uniq([].concat(...Object.values(h).map((l) => [].concat(...l.map((p) => [CR.day(p.from), CR.day(p.to)])))));
    const parts = all.map((p, i) => ({ price: p.price, a: Math.max(p.t, from), b: i + 1 < all.length ? all[i + 1].t : D.now }))
      .filter((p) => p.b > p.a);
    const min = Math.min(best.price, ...parts.map((p) => p.price)), max = Math.max(best.price, ...parts.map((p) => p.price));
    const res = { since: from, checks: checks.length, min, max, days: Math.round(span / CR.DAY) };
    if (checks.length < 3 || span < 14 * CR.DAY) return Object.assign(res, { level: 'few' });
    const cheaper = CR.sum(parts.filter((p) => p.price < best.price).map((p) => p.b - p.a)) / span;
    res.cheaperShare = CR.round(cheaper * 100);
    res.level = max === min ? 'flat' : best.price <= min ? 'lowest' : cheaper <= 0.33 ? 'good' : cheaper < 0.75 ? 'usual' : 'high';
    return res;
  };

  /**
   * Проверка зачеркнутой цены. Смотрим, продавал ли магазин товар по ней за время наблюдений
   * и сколько просят в других магазинах сейчас.
   */
  CR.checkDiscount = (D, offer) => {
    if (!offer.old || offer.old <= offer.price) return null;
    const points = ((D.history || {})[offer.product] || {})[offer.shop] || [];
    const before = points.filter((p) => p.price > offer.price);
    const top = before.length ? before.reduce((a, b) => (b.price > a.price ? b : a)) : null;
    const others = D.offers[offer.product].filter((o) => o.shop !== offer.shop && o.fresh && o.av === 'in_stock' && o.price > 0);
    const market = others.length ? CR.median(others.map((o) => o.price)) : null;
    return { claimed: CR.round((offer.old - offer.price) / offer.old * 100, 0), old: offer.old, price: offer.price,
      seen: top && top.price >= offer.old * 0.99 ? top : null, highest: top,
      real: top ? CR.round((top.price - offer.price) / top.price * 100, 1) : 0,
      market, marketDiff: market ? CR.round((market - offer.price) / market * 100, 1) : null,
      since: points.length ? points[0].from : null };
  };

  /** Достигнута ли желаемая цена. */
  CR.watchStatus = (target, sum) => {
    if (!sum || !sum.best) return { state: 'none' };
    if (sum.best.price <= target) return { state: 'hit', below: target - sum.best.price };
    return { state: 'wait', left: sum.best.price - target,
      pct: CR.round((sum.best.price - target) / sum.best.price * 100, 1) };
  };

  /** Рассрочка: переплата в процентах делится на все месяцы поровну. */
  CR.installment = (price, months, overpay) => {
    const total = Math.round(price * (1 + (overpay || 0) / 100));
    return { total, monthly: Math.ceil(total / months), extra: total - price };
  };

  /** Фильтр каталога из адреса страницы, например «?c=tv&b=LG&max=300000». */
  CR.readFilter = (query) => {
    const q = Object.fromEntries(new URLSearchParams(query)), list = (v) => (v ? v.split(',') : []), specs = {};
    Object.keys(q).filter((k) => k.startsWith('s.')).forEach((k) => { specs[k.slice(2)] = list(q[k]).map((v) => (isNaN(v) ? v : +v)); });
    return { q: q.q || '', category: q.c || '', brands: list(q.b), shops: list(q.shop), stock: !!q.stock, deal: !!q.deal, drop: !!q.drop, fav: !!q.fav,
      min: +q.min || '', max: +q.max || '', sort: q.sort || '', specs };
  };
  /** Модели, которые подходят под такой фильтр. */
  CR.filtered = (D, f, favorites) => CR.catalog(D, Object.assign({}, f, { drop: f.drop ? 7 : 0, min: +f.min || 0, max: +f.max || 0, sort: f.sort || (f.q ? '' : 'save') }))
    .filter((r) => !f.fav || (favorites || {})[r.p.id]);

  /** Фильтр и сортировка каталога. */
  CR.catalog = (D, f) => {
    f = f || {};
    const has = (list) => list && list.length;
    let rows = D.products.map((p) => ({ p, s: D.sum[p.id] })).filter(({ p, s }) => {
      if (f.category && p.category !== f.category) return false;
      if (has(f.brands) && !f.brands.includes(p.brand)) return false;
      if (has(f.shops) && !s.pool.some((o) => f.shops.includes(o.shop))) return false;
      if (f.stock && !s.inStock) return false;
      if (f.deal && !(s.spread > 0)) return false;
      if (f.min && (!s.best || s.best.price < f.min)) return false;
      if (f.max && (!s.best || s.best.price > f.max)) return false;
      if (f.drop && !D.events.some((e) => e.product === p.id && e.kind === 'price_down' &&
        CR.ms(e.at) >= D.now - f.drop * CR.DAY)) return false;
      return Object.entries(f.specs || {}).every(([id, r]) => {
        const v = p.specs[id];
        if (v === undefined) return false;
        return Array.isArray(r) ? !r.length || r.includes(v) : (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max);
      });
    });
    if (f.q) {
      const found = new Map(CR.search(D, f.q).map((x) => [x.p.id, x.score]));
      rows = rows.filter((r) => found.has(r.p.id));
      if (!f.sort) return rows.sort((a, b) => found.get(b.p.id) - found.get(a.p.id));
    }
    const price = (r, empty) => (r.s.best ? r.s.best.price : empty), name = (a, b) => a.p.title.localeCompare(b.p.title, 'ru');
    const drop = (r) => { const e = D.events.find((x) => x.product === r.p.id && x.kind === 'price_down'); return e ? CR.ms(e.at) : 0; };
    const by = {
      save: (a, b) => b.s.spread - a.s.spread || price(a, 1e12) - price(b, 1e12),
      cheap: (a, b) => price(a, 1e12) - price(b, 1e12),
      dear: (a, b) => price(b, 0) - price(a, 0),
      drop: (a, b) => drop(b) - drop(a) || name(a, b),
      name,
      new: (a, b) => (a.p.added < b.p.added ? 1 : a.p.added > b.p.added ? -1 : name(a, b))
    }[f.sort || 'save'];
    return rows.sort(by);
  };
})(typeof window === 'undefined' ? globalThis : window);
