/* Лента изменений цен и наличия по дням. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store, q = CR.query();
  const KINDS = { all: null, price_down: ['price_down'], price_up: ['price_up'], stock: ['in_stock', 'gone'], new: ['new'] };
  const f = { kind: KINDS[q.kind] !== undefined ? q.kind : 'all', days: q.days ? +q.days : 30, shop: q.shop || '', category: q.c || '', mine: !!q.mine };
  let limit = 10;
  CR.put('#kind', Object.keys(KINDS).map((k) => html`<button type="button" data-kind="${k}" data-key="kind-${k}">${CR.t('changes.kind.' + k)}</button>`));
  CR.put('#period', CR.options([7, 30, 90, 0].map((d) => [d, d === 7 ? CR.t('period.7') : CR.t('period.' + d)]), f.days));
  CR.put('#shop', CR.options([['', CR.t('f.any')]].concat(D.shops.filter((s) => s.status !== 'unsupported').map((s) => [s.id, s.name])), f.shop));
  CR.put('#category', CR.options([['', CR.t('f.anycat')]].concat(D.raw.categories.map((c) => [c.id, CR.name(c)])), f.category));
  CR.$('#mine').checked = f.mine;

  const show = () => {
    CR.setQuery({ kind: f.kind === 'all' ? '' : f.kind, days: f.days === 30 ? '' : f.days, shop: f.shop, c: f.category, mine: f.mine });
    CR.$$('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === f.kind));
    const mine = new Set(Object.keys(S.data.watch).concat(Object.keys(S.data.favorites))), from = f.days ? D.now - f.days * CR.DAY : 0;
    const list = D.events.filter((e) => (!KINDS[f.kind] || KINDS[f.kind].includes(e.kind)) && CR.ms(e.at) >= from && (!f.shop || e.shop === f.shop) &&
      (!f.category || D.product[e.product].category === f.category) && (!f.mine || mine.has(e.product)));
    const days = [...CR.groupBy(list, (e) => e.at.slice(0, 10)).entries()];
    const bars = CR.changesByDay({ products: D.products, events: list, now: D.now }, {});
    CR.$('#chart-box').hidden = bars.length < 2;
    if (bars.length > 1) CR.updownChart(CR.$('#chart'), bars, CR.t('changes.chart'));
    if (!list.length) { CR.put('#feed', html`<div class="block">${CR.empty(CR.t('changes.none'))}</div>`); return; }
    CR.put('#feed', html`${days.slice(0, limit).map(([day, all]) => {
      const fresh = all.filter((e) => e.kind === 'new'), fold = f.kind === 'all' && fresh.length > 8, rows = fold ? all.filter((e) => e.kind !== 'new') : all;
      const a = all.filter((e) => e.kind === 'price_down').length, b = all.filter((e) => e.kind === 'price_up').length;
      return html`<section class="day"><div class="day-head"><h2>${CR.dayName(day)}</h2>${a + b ? html`<p class="soft">${CR.t('changes.day', { a, b })}</p>` : ''}</div>
        ${rows.length ? html`<ul class="events">${rows.map((e) => CR.eventRow(D, e, { time: 'clock' }))}</ul>` : ''}
        ${fold ? html`<details class="fold"><summary>${CR.t('changes.first', { d: CR.date(day, 'day') })}: ${CR.t('count.price', { n: fresh.length })}</summary><ul class="events">${fresh.map((e) => CR.eventRow(D, e, { time: 'clock' }))}</ul></details>` : ''}</section>`;
    })}${days.length > limit ? html`<p class="center"><button type="button" class="btn line" id="more">${CR.t('do.more')}</button></p>` : ''}`);
    const more = CR.$('#more');
    if (more) more.onclick = () => { limit += 10; show(); };
  };
  CR.on('#kind', 'click', 'button', (b) => { f.kind = b.dataset.kind; show(); });
  CR.$('#filters').addEventListener('change', () => { f.days = +CR.$('#period').value; f.shop = CR.$('#shop').value; f.category = CR.$('#category').value; f.mine = CR.$('#mine').checked; show(); });
  S.on(() => { if (f.mine) show(); });
  show();
});
