/* Корзина: где купить несколько товаров дешевле всего с учетом доставки. */
(function (root) {
  'use strict';
  const CR = root.CR;

  /** Стоимость доставки магазина при сумме заказа total. */
  CR.deliveryCost = (rule, total) => {
    if (!rule || !rule.cost) return 0;
    return rule.free && total >= rule.free ? 0 : rule.cost;
  };

  /**
   * Перебирает наборы магазинов и для каждого считает полную сумму.
   * items: [{product, qty}], delivery: {магазин: {cost, free}}.
   * Возвращает лучший вариант для одного магазина, для двух и так далее.
   */
  CR.basketPlans = (D, items, delivery) => {
    delivery = delivery || {};
    const lines = items.map((it) => ({ product: it.product, qty: it.qty || 1,
      offers: (D.sum[it.product] || { pool: [] }).pool.filter((o) => o.av === 'in_stock') }));
    const missing = lines.filter((l) => !l.offers.length).map((l) => l.product);
    const active = lines.filter((l) => l.offers.length);
    if (!active.length) return { missing, plans: [], best: null, worst: 0 };
    const shops = CR.uniq([].concat(...active.map((l) => l.offers.map((o) => o.shop))));
    const plans = [], partial = [];
    for (let mask = 1; mask < 1 << shops.length; mask++) {
      const set = shops.filter((_, i) => mask & (1 << i)), chosen = [], absent = [];
      active.forEach((l) => {
        const o = l.offers.find((x) => set.includes(x.shop));      // предложения уже отсортированы по цене
        if (o) chosen.push({ product: l.product, qty: l.qty, shop: o.shop, price: o.price, url: o.url });
        else absent.push(l.product);
      });
      const used = CR.uniq(chosen.map((c) => c.shop));
      if (used.length !== set.length) continue;                    // лишний магазин в наборе ничего не дает
      const parts = used.map((shop) => {
        const own = chosen.filter((c) => c.shop === shop), goods = CR.sum(own.map((c) => c.price * c.qty));
        return { shop, lines: own, goods, delivery: CR.deliveryCost(delivery[shop], goods) };
      });
      const plan = { shops: used, parts, absent, goods: CR.sum(parts.map((p) => p.goods)), delivery: CR.sum(parts.map((p) => p.delivery)) };
      plan.total = plan.goods + plan.delivery;
      (absent.length ? partial : plans).push(plan);
    }
    const bySize = [...CR.groupBy(plans, (p) => p.shops.length).entries()].sort((a, b) => a[0] - b[0])
      .map(([, list]) => list.sort((a, b) => a.total - b.total)[0]);
    const best = plans.slice().sort((a, b) => a.total - b.total || a.shops.length - b.shops.length)[0] || null;
    const single = plans.filter((p) => p.shops.length === 1).sort((a, b) => a.total - b.total);
    const nearest = partial.filter((p) => p.shops.length === 1).sort((a, b) => a.absent.length - b.absent.length || a.total - b.total);
    return { missing, plans: bySize, best, single, nearest,
      worst: CR.sum(active.map((l) => l.offers[l.offers.length - 1].price * l.qty)) };
  };
})(typeof window === 'undefined' ? globalThis : window);
