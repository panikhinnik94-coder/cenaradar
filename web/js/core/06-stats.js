/* Аналитика: рейтинг магазинов, индекс цен, тепловая карта, изменения по дням. */
(function (root) {
  'use strict';
  const CR = root.CR;
  const pickProducts = (D, category) => D.products.filter((p) => !category || p.category === category);

  /** Общие числа каталога. */
  CR.totals = (D, category) => {
    const items = pickProducts(D, category), sums = items.map((p) => D.sum[p.id]);
    const offers = CR.sum(sums.map((s) => s.list.length));
    const top = items.slice().sort((a, b) => D.sum[b.id].spread - D.sum[a.id].spread)[0];
    return { products: items.length, offers, shops: CR.uniq([].concat(...sums.map((s) => s.list.map((o) => o.shop)))).length,
      brands: CR.uniq(items.map((p) => p.brand)).length, withSpread: sums.filter((s) => s.spread > 0).length,
      top: top && D.sum[top.id].spread > 0 ? top : null,
      saving: CR.sum(sums.map((s) => s.spread)) };
  };

  /** Рейтинг магазинов: доля лучших цен и средняя переплата. Магазины, где свежих цен меньше пяти, идут в конце. */
  const ENOUGH = 5;
  CR.shopBoard = (D, category) => {
    const items = pickProducts(D, category);
    return D.shops.filter((s) => s.status !== 'unsupported').map((s) => {
      const own = items.map((p) => ({ p, s: D.sum[p.id], o: D.offers[p.id].find((o) => o.shop === s.id && o.price > 0) })).filter((x) => x.o);
      const live = own.filter((x) => x.o.fresh && x.o.av === 'in_stock');
      const over = live.map((x) => CR.diff(x.o.price, x.s.best.price).pct);
      const errors = D.raw.offers.filter((o) => o.shop === s.id && o.status !== 'ok' && o.status !== 'new' && items.some((p) => p.id === o.product));
      return { shop: s, offers: own.length, inStock: live.length,
        best: live.filter((x) => x.o.price === x.s.best.price).length,
        alone: live.filter((x) => x.o.price === x.s.best.price && x.s.tied.length === 1 && x.s.inStock > 1).length,
        over: over.length ? CR.round(CR.sum(over) / over.length, 1) : null,
        changes: D.events.filter((e) => e.shop === s.id && /^price_/.test(e.kind) && items.some((p) => p.id === e.product)).length,
        errors: errors.length };
    }).sort((a, b) => (b.inStock >= ENOUGH) - (a.inStock >= ENOUGH) || (b.inStock > 0) - (a.inStock > 0) || (a.over === null ? 1e9 : a.over) - (b.over === null ? 1e9 : b.over) || b.best - a.best);
  };

  /** Два магазина лицом к лицу: модели, которые сейчас есть в обоих. */
  CR.duel = (D, a, b, category) => {
    const at = (p, shop) => D.offers[p.id].find((o) => o.shop === shop && o.fresh && o.av === 'in_stock' && o.price > 0);
    const rows = pickProducts(D, category).map((p) => ({ p, a: at(p, a), b: at(p, b) })).filter((r) => r.a && r.b)
      .map((r) => Object.assign(r, { diff: r.b.price - r.a.price })).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
    const count = (sign) => rows.filter((r) => Math.sign(r.diff) === sign).length;
    return { rows, a: count(1), b: count(-1), same: count(0), sumA: CR.sum(rows.map((r) => r.a.price)), sumB: CR.sum(rows.map((r) => r.b.price)) };
  };

  /** На сколько процентов цена каждого магазина выше лучшей: для тепловой карты. */
  CR.heat = (D, category) => {
    const shops = D.shops.filter((s) => s.status !== 'unsupported');
    return { shops, rows: pickProducts(D, category).map((p) => ({ p, best: D.sum[p.id].best, cells: shops.map((s) => {
      const o = D.offers[p.id].find((x) => x.shop === s.id && x.price > 0);
      return o ? { offer: o, live: !!o.fresh && o.av === 'in_stock', pct: D.sum[p.id].best ? CR.diff(o.price, D.sum[p.id].best.price).pct : 0 } : null;
    }) })).sort((a, b) => D.sum[b.p.id].spread - D.sum[a.p.id].spread) };
  };

  /**
   * Индекс цен: 100 в первый день наблюдений. Каждый следующий день умножаем на среднее изменение лучших цен.
   * Лучшую цену берем по тем магазинам, где товар был в наличии в оба соседних дня: новый товар
   * или новый магазин в каталоге индекс не двигает.
   */
  CR.priceIndex = (D, opt) => {
    opt = opt || {};
    const items = pickProducts(D, opt.category).map((p) => Object.entries((D.history || {})[p.id] || {}).filter(([shop]) => !opt.shop || shop === opt.shop).map(([, points]) => points)).filter((x) => x.length);
    if (!items.length) return [];
    const days = CR.uniq([].concat(...items.map((shops) => [].concat(...shops.map((l) => l.map((p) => CR.day(p.from))))), CR.day(D.now))).sort();
    const ratio = (shops, a, b) => {
      const both = shops.map((l) => [CR.pointAt(l, a), CR.pointAt(l, b)]).filter((x) => x[0] && x[1] && x[0].av === 'in_stock' && x[1].av === 'in_stock');
      return both.length ? Math.min(...both.map((x) => x[1].price)) / Math.min(...both.map((x) => x[0].price)) : null;
    };
    let value = 100, prev = null;
    return days.map((day) => {
      const t = CR.ms(day + 'T23:59');
      if (prev !== null) {
        const all = items.map((shops) => ratio(shops, prev, t)).filter((r) => r !== null);
        if (all.length) value *= CR.sum(all) / all.length;
      }
      prev = t;
      return { t: CR.ms(day + 'T12:00'), value: CR.round(value, 2), items: items.filter((shops) => shops.some((l) => CR.pointAt(l, t))).length };
    });
  };

  /** Сколько товаров подешевело и подорожало по дням. */
  CR.changesByDay = (D, opt) => {
    opt = opt || {};
    const ids = new Set(pickProducts(D, opt.category).map((p) => p.id)), from = opt.days ? D.now - opt.days * CR.DAY : 0;
    const days = new Map();
    D.events.forEach((e) => {
      if (!ids.has(e.product) || !/^price_/.test(e.kind) || CR.ms(e.at) < from || (opt.shop && e.shop !== opt.shop)) return;
      const d = e.at.slice(0, 10), row = days.get(d) || { day: d, down: 0, up: 0 };
      row[e.kind === 'price_down' ? 'down' : 'up']++;
      days.set(d, row);
    });
    return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  };

  /** Сколько товаров попадает в каждый промежуток цен. */
  CR.priceBuckets = (D, category, count) => {
    const prices = pickProducts(D, category).map((p) => D.sum[p.id].best).filter(Boolean).map((b) => b.price);
    if (!prices.length) return [];
    const { step } = CR.ticks(Math.min(...prices), Math.max(...prices), count || 8);
    const from = Math.floor(Math.min(...prices) / step) * step, out = [];
    for (let lo = from; lo <= Math.max(...prices); lo += step) out.push({ from: lo, to: lo + step, count: prices.filter((p) => p >= lo && p < lo + step).length });
    return out;
  };

  /** Сводка по зачеркнутым ценам всех магазинов. */
  CR.discountBoard = (D, category) => {
    const ids = new Set(pickProducts(D, category).map((p) => p.id));
    const list = D.raw.offers.filter((o) => ids.has(o.product) && o.fresh && o.av === 'in_stock' && o.old)
      .map((o) => ({ offer: o, check: CR.checkDiscount(D, o) })).filter((x) => x.check);
    return { list: list.sort((a, b) => b.check.claimed - a.check.claimed), seen: list.filter((x) => x.check.seen).length };
  };
})(typeof window === 'undefined' ? globalThis : window);
