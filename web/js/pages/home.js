/* Главная: рейка с самой большой разницей цен, снижения, полка и быстрые переходы. */
CR.page((D) => {
  'use strict';
  const html = CR.html, week = D.now - 7 * CR.DAY;
  const live = D.products.filter((p) => D.sum[p.id].best && !D.sum[p.id].soldOut && !D.sum[p.id].outdated);
  const bySpread = live.slice().sort((a, b) => D.sum[b.id].spread - D.sum[a.id].spread || D.sum[b.id].inStock - D.sum[a.id].inStock);
  const recent = D.events.filter((e) => CR.ms(e.at) >= week && /^price_/.test(e.kind));
  const shops = CR.uniq(D.raw.offers.filter((o) => o.price).map((o) => o.shop)).length;
  CR.$('#lead').textContent = CR.t('home.lead', { n: D.products.length, m: shops, a: recent.filter((e) => e.kind === 'price_down').length, b: recent.filter((e) => e.kind === 'price_up').length });

  // Для рейки интереснее всего модели, которые продают три магазина и больше
  // и чтобы одна и та же модель с разной памятью не повторялась
  const variety = (list, perCategory, n) => {
    const names = new Set(), count = {};
    return list.filter((p) => {
      const name = CR.splitTitle(p)[0], c = count[p.category] || 0;
      if (names.has(name) || c >= perCategory) return false;
      names.add(name); count[p.category] = c + 1;
      return true;
    }).slice(0, n);
  };
  const rich = bySpread.filter((p) => D.sum[p.id].pool.length > 2), stars = variety(rich.length > 2 ? rich : bySpread, 2, 6);
  const show = (id, swing) => {
    const p = D.product[id], s = D.sum[id];
    CR.put('#rail-title', html`<a href="${CR.productUrl(id)}">${CR.title(p)}</a>`);
    CR.$('#rail-note').textContent = s.spread ? CR.t('home.rail.note', { v: CR.money(s.spread) }) : CR.t('home.rail.same');
    CR.rail(CR.$('#rail'), D, id, { swing });
    CR.$$('#rail-pick .chip').forEach((c) => c.setAttribute('aria-pressed', c.dataset.id === id));
  };
  if (stars.length) {
    CR.put('#rail-pick', stars.map((p) => html`<button type="button" class="chip" data-id="${p.id}" aria-pressed="false">${CR.splitTitle(p)[0]}</button>`));
    CR.on('#rail-pick', 'click', '.chip', (c) => show(c.dataset.id, true));
    show(stars[0].id, true);
  } else CR.$('.hero-rail').hidden = true;

  const fell = recent.filter((e) => e.kind === 'price_down').sort((a, b) => (b.was - b.now) / b.was - (a.was - a.now) / a.was).slice(0, 6);
  CR.put('#fell-list', fell.length ? html`<ul class="events two">${fell.map((e) => CR.eventRow(D, e, { time: 'date' }))}</ul>` : CR.empty(CR.t('home.fell.none')));
  CR.put('#spread', CR.shelf(D, variety(bySpread, 2, 8)));

  const cats = D.raw.categories.map((c) => {
    const items = D.products.filter((p) => p.category === c.id), prices = items.map((p) => D.sum[p.id].best).filter(Boolean).map((b) => b.price);
    return { c, n: items.length, min: Math.min(...prices) };
  }).filter((x) => x.n);
  CR.put('#cats', html`<ul class="cats">${cats.map((x) => html`<li><a href="${CR.link('catalog.html', { c: x.c.id })}"><b>${CR.name(x.c)}</b><span>${CR.t('chart.count', { n: x.n })}${isFinite(x.min) ? ', ' + CR.t('from', { v: CR.money(x.min) }) : ''}</span></a></li>`)}</ul>`);

  const seen = () => {
    const list = CR.store.data.recent.map((id) => D.product[id]).filter(Boolean).slice(0, 4);
    CR.$('#recent').hidden = !list.length;
    CR.put('#recent-list', CR.shelf(D, list));
  };
  seen();
  CR.store.on((why) => { if (why === 'switch' || why === 'unlock' || why === 'lock') seen(); });
});
