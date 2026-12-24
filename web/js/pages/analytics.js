/* Аналитика: индекс цен, рейтинг магазинов, карта цен, проверка скидок. */
CR.page((D) => {
  'use strict';
  const html = CR.html, q = CR.query(), f = { category: q.c || '', days: q.days === undefined ? 0 : +q.days };
  let all = false, allDisc = false;
  CR.put('#category', CR.options([['', CR.t('f.anycat')]].concat(D.raw.categories.map((c) => [c.id, CR.name(c)])), f.category));
  CR.put('#period', CR.options([0, 180, 90, 30].map((d) => [d, CR.t('period.' + d)]), f.days));
  const color = (id) => CR.seriesColor(D.shop[id].index);

  const index = () => {
    const full = CR.priceIndex(D, { category: f.category }), pts = f.days ? full.filter((p) => p.t >= D.now - f.days * CR.DAY) : full, box = CR.$('#index-chart'), now = CR.$('#index-now');
    if (pts.length < 3) { now.textContent = ''; CR.put(box, html`<p class="soft">${CR.t('a.index.few')}</p>`); return; }
    const a = pts[0], b = pts[pts.length - 1], p = CR.round((b.value - a.value) / a.value * 100, 1);
    now.textContent = p ? CR.t('a.index.now', { v: CR.num(b.value, 1), d: CR.date(a.t, 'day'), dir: CR.t(p < 0 ? 'a.index.down' : 'a.index.up'), p: CR.pct(Math.abs(p)) }) : CR.t('a.index.flat');
    CR.lineChart(box, { label: CR.t('a.index.h'), smooth: true, from: a.t, to: b.t, value: (v) => CR.num(v, 1), tick: (v) => CR.num(v, v % 1 ? 2 : 0), series: [{ id: 'index', name: CR.t('a.index.h'), color: 'var(--c1)', points: pts.map((x) => ({ t: x.t, y: x.value })) }], refs: [{ y: 100, label: '100' }] });
  };
  const boards = () => {
    const rows = CR.shopBoard(D, f.category).filter((b) => b.inStock > 0);
    CR.put('#board', CR.barList(rows.map((b) => ({ name: b.shop.name, value: b.over, text: CR.pct(b.over), color: color(b.shop.id), href: CR.link('shops.html') + '#' + b.shop.id }))));
    CR.put('#wins', CR.barList(rows.slice().sort((a, b) => b.best / b.inStock - a.best / a.inStock).map((b) => ({ name: b.shop.name, value: b.best / b.inStock * 100, text: CR.t('s.of', { a: b.best, b: b.inStock }), color: color(b.shop.id) })), 100));
  };
  const heat = () => {
    const h = CR.heat(D, f.category), shops = h.shops.filter((s, i) => h.rows.some((r) => r.cells[i])), at = shops.map((s) => h.shops.indexOf(s));
    const rows = h.rows.filter((r) => r.best), shown = all ? rows : rows.slice(0, 20);
    const cell = (c, best) => {
      if (!c) return html`<td class="none"></td>`;
      const text = c.live ? (c.offer.price === best.price ? CR.num(CR.inCurrency(c.offer.price)) : '+' + CR.pct(c.pct)) : CR.t(c.offer.fresh ? 'a.heat.out' : 'a.heat.old');
      const level = !c.live ? 'off' : c.offer.price === best.price ? 'win' : 'l' + Math.min(5, 1 + Math.floor(c.pct / 5));
      return html`<td class="${level}" title="${CR.money(c.offer.price)}"><a href="${c.offer.url}" target="_blank" rel="noopener nofollow">${text}</a></td>`;
    };
    CR.put('#heat', html`<div class="scroll heat"><table><thead><tr><th scope="col">${CR.t('table.product')}</th>${shops.map((s) => html`<th scope="col">${s.name}</th>`)}</tr></thead><tbody>${shown.map((r) => html`<tr><th scope="row"><a href="${CR.productUrl(r.p.id)}">${CR.title(r.p)}</a></th>${at.map((i) => cell(r.cells[i], r.best))}</tr>`)}</tbody></table></div>${rows.length > shown.length ? html`<p class="center"><button type="button" class="btn line" id="heat-all">${CR.t('a.heat.all', { n: rows.length })}</button></p>` : ''}`);
    const b = CR.$('#heat-all'); if (b) b.onclick = () => { all = true; heat(); };
  };
  const discounts = () => {
    const d = CR.discountBoard(D, f.category), shown = allDisc || d.list.length < 20 ? d.list : d.list.slice(0, 15);
    const early = d.list.filter((x) => !x.check.since || D.now - x.check.since < 30 * CR.DAY).length > d.list.length / 2;
    CR.$('#disc-text').textContent = d.list.length ? CR.t(d.seen ? 'a.disc.text' : 'a.disc.text0', { n: d.list.length, m: d.seen }) + (early ? ' ' + CR.t('a.disc.early') : '') : CR.t('a.disc.none');
    CR.put('#disc', d.list.length ? html`<div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.product')}</th><th>${CR.t('table.shop')}</th><th class="r">${CR.t('table.price')}</th><th class="r">${CR.t('a.disc.old')}</th><th class="r">${CR.t('a.disc.claim')}</th><th>${CR.t('a.disc.check')}</th><th>${CR.t('a.disc.market')}</th></tr></thead><tbody>${shown.map(({ offer: o, check: c }) => html`<tr><td><a href="${CR.productUrl(o.product)}#discounts">${CR.title(D.product[o.product])}</a></td><td>${D.shop[o.shop].name}</td><td class="r num"><b>${CR.money(o.price)}</b></td><td class="r num">${CR.money(c.old)}</td><td class="r num">${CR.pct(-c.claimed)}</td>
      <td><span class="state ${c.seen ? 'ok' : 'warn'}">${c.seen ? CR.t('a.disc.yes', { d: CR.date(c.seen.from, 'short') }) : CR.t('a.disc.no')}</span></td><td class="num">${c.market ? (c.market > o.price ? CR.t('a.disc.cheaper', { v: CR.money(c.market - o.price) }) : c.market < o.price ? CR.t('a.disc.dearer', { v: CR.money(o.price - c.market) }) : CR.t('label.same')) : ''}</td></tr>`)}</tbody></table></div></div>${shown.length < d.list.length ? html`<p class="center"><button type="button" class="btn line" id="disc-all">${CR.t('a.disc.all', { n: d.list.length })}</button></p>` : ''}` : '');
    const b = CR.$('#disc-all'); if (b) b.onclick = () => { allDisc = true; discounts(); };
  };
  const show = () => {
    CR.setQuery({ c: f.category, days: f.days || '' });
    const t = CR.totals(D, f.category), days = CR.uniq([].concat(...Object.values(D.history).map((h) => [].concat(...Object.values(h).map((l) => l.map((p) => CR.day(p.from))))))).length;
    CR.$('#summary').textContent = t.top ? CR.t('a.sum', { v: CR.money(t.saving), title: CR.title(t.top), s: CR.money(D.sum[t.top.id].spread) }) : '';
    CR.put('#demo', !D.raw.demo && (D.now - D.since < 60 * CR.DAY || days < 12) ? html`<div class="note demo-note">${CR.icon('chart')}<div><b>${CR.t('a.demo.h')}</b><p>${CR.t('a.demo.text')}</p><button type="button" class="btn small" id="demo-on">${CR.t('a.demo.on')}</button></div></div>` : '');
    if (CR.$('#demo-on')) CR.$('#demo-on').onclick = () => CR.demoOn(true);
    index(); boards();
    const moves = CR.changesByDay(D, { category: f.category, days: f.days });
    CR.$('#moves-box').hidden = !moves.length;
    if (moves.length) CR.updownChart(CR.$('#moves'), moves, CR.t('changes.chart'));
    CR.histogram(CR.$('#hist'), CR.priceBuckets(D, f.category, 9), CR.t('a.hist.h'));
    heat(); discounts();
  };
  CR.$('#filters').onchange = () => { f.category = CR.$('#category').value; f.days = +CR.$('#period').value; all = false; show(); };
  show();
});
