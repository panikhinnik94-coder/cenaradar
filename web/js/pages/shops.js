/* Магазины: место по ценам, наличие, свежесть данных. */
CR.page((D) => {
  'use strict';
  const html = CR.html, board = CR.shopBoard(D);
  const lastOk = (id) => D.raw.offers.filter((o) => o.shop === id && o.ok).map((o) => CR.ms(o.ok)).sort((a, b) => b - a)[0];
  const max = Math.max(...board.map((b) => b.over || 0), 1);
  const where = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  CR.put('#list', board.map((b) => {
    const s = b.shop, t = lastOk(s.id);
    return html`<article class="shop" id="${s.id}"><header><h2>${s.name}</h2><a href="${s.site}" target="_blank" rel="noopener nofollow">${where(s.site)}</a></header>
      <dl>${b.inStock ? html`<div><dt>${CR.t('s.over')}</dt><dd><b class="price">${CR.pct(b.over)}</b><span class="meter" aria-hidden="true"><i style="width:${Math.max(2, b.over / max * 100)}%"></i></span></dd></div>
        <div><dt>${CR.t('s.best')}</dt><dd><b class="price">${b.best}</b><span class="small soft">${CR.t('s.of', { a: b.best, b: b.inStock })}</span></dd></div>
        <div><dt>${CR.t('s.stock')}</dt><dd><b class="price">${b.inStock}</b><span class="small soft">${CR.t('s.of', { a: b.inStock, b: b.offers })}</span></dd></div>` : html`<div><dt>${CR.t('s.stock')}</dt><dd>${CR.t('s.nodata')}</dd></div>`}
        <div><dt>${CR.t('s.checked')}</dt><dd>${t ? CR.date(t, 'time') : ''}</dd></div></dl>
      <p class="small soft">${CR.name(s.note)}</p><p><a class="btn line small" href="${CR.link('catalog.html', { shop: s.id })}">${CR.t('s.goods')}</a></p></article>`;
  }));

  // ---- Магазин против магазина ----
  const rivals = board.filter((b) => b.inStock).map((b) => b.shop), q = CR.query();
  if (rivals.length < 2) CR.$('#duel').hidden = true;
  else {
    // сначала показываем пару, у которой больше всего общих моделей
    const pairs = [].concat(...rivals.map((a, i) => rivals.slice(i + 1).map((b) => [a.id, b.id, CR.duel(D, a.id, b.id).rows.length]))).sort((x, y) => y[2] - x[2]);
    const has = (id) => rivals.some((s) => s.id === id), f = has(q.a) && has(q.b) && q.a !== q.b ? { a: q.a, b: q.b, c: q.c || '' } : { a: pairs[0][0], b: pairs[0][1], c: '' };
    let all = false;
    const choice = (key, label, list, on) => html`<label><span class="sr">${label}</span><select data-side="${key}">${CR.options(list, on)}</select></label>`;
    const duel = () => {
      const d = CR.duel(D, f.a, f.b, f.c), names = rivals.map((s) => [s.id, s.name]), a = D.shop[f.a], b = D.shop[f.b], shown = all || d.rows.length < 16 ? d.rows : d.rows.slice(0, 12);
      CR.put('#duel-form', html`${choice('a', CR.t('duel.first'), names, f.a)}<span aria-hidden="true">${CR.t('duel.vs')}</span>${choice('b', CR.t('duel.second'), names, f.b)}${choice('c', CR.t('f.anycat'), [['', CR.t('f.anycat')]].concat(D.raw.categories.map((c) => [c.id, CR.name(c)])), f.c)}`);
      if (!d.rows.length) { CR.put('#duel-result', CR.empty(CR.t('duel.none'))); return; }
      const gap = Math.abs(d.sumA - d.sumB), winner = d.sumA < d.sumB ? f.a : f.b, part = (n, id, cls) => (n ? html`<span class="${cls}" style="flex-grow:${n}">${id ? D.shop[id].name : CR.t('duel.same')} <b>${n}</b></span>` : '');
      CR.put('#duel-result', html`<p>${CR.t('duel.sum', { n: d.rows.length })} ${gap ? CR.t('duel.total', { shop: CR.inShop(D, winner), v: CR.money(gap), p: CR.pct(CR.round(gap / Math.max(d.sumA, d.sumB) * 100, 1)) }) : CR.t('duel.equal')}</p>
        <div class="duel-bar">${part(d.a, f.a, 'first' + (d.a > d.b ? ' win' : ''))}${part(d.same, '', 'same')}${part(d.b, f.b, 'second' + (d.b > d.a ? ' win' : ''))}</div>
        <div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.product')}</th><th class="r">${a.name}</th><th class="r">${b.name}</th><th class="r">${CR.t('table.spread')}</th></tr></thead><tbody>${shown.map((r) => html`<tr><td><a href="${CR.productUrl(r.p.id)}">${CR.title(r.p)}</a></td><td class="r num${r.diff > 0 ? ' best' : ''}">${CR.money(r.a.price)}</td><td class="r num${r.diff < 0 ? ' best' : ''}">${CR.money(r.b.price)}</td><td class="r num">${r.diff ? CR.money(Math.abs(r.diff)) : CR.t('label.same')}</td></tr>`)}</tbody></table></div></div>
        ${shown.length < d.rows.length ? html`<p class="center"><button type="button" class="btn line" id="duel-all">${CR.t('a.heat.all', { n: d.rows.length })}</button></p>` : ''}`);
      const more = CR.$('#duel-all'); if (more) more.onclick = () => { all = true; duel(); };
    };
    CR.$('#duel-form').addEventListener('change', (e) => {
      const side = e.target.dataset.side, was = f[side];
      f[side] = e.target.value; all = false;
      if (f.a === f.b) f[side === 'a' ? 'b' : 'a'] = was;                 // выбрали тот же магазин: меняем их местами
      CR.setQuery({ a: f.a, b: f.b, c: f.c }); duel();
    });
    duel();
  }

  CR.put('#off', D.shops.filter((s) => s.status === 'unsupported').map((s) => html`<div class="sheet"><h3>${s.name}</h3><p>${CR.name(s.note)}</p></div>`));
});
