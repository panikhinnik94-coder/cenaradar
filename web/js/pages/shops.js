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
  CR.put('#off', D.shops.filter((s) => s.status === 'unsupported').map((s) => html`<div class="sheet"><h3>${s.name}</h3><p>${CR.name(s.note)}</p></div>`));
});
