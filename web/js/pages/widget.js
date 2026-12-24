/* Виджет: лучшая цена одной модели для вставки на чужой сайт. */
CR.page((D) => {
  'use strict';
  const html = CR.html, p = D.product[CR.query().id];
  if (!p) { CR.put('#widget', html`<p>${CR.t('product.unknown')}</p>`); return; }
  const s = D.sum[p.id], [name, extra] = CR.splitTitle(p), url = CR.absolute(CR.productUrl(p.id));
  CR.put('#widget', html`<a class="widget${CR.isDeal(s) ? ' deal' : ''}" href="${url}" rel="noopener"><span><b>${name}</b> ${extra}</span>${s.best ? html`<span class="price">${CR.price(s.best.price)}</span><span class="small">${s.soldOut ? CR.t('label.out') : CR.whereBest(D, s)}</span>${CR.miniRail(s)}` : html`<span>${CR.t('label.none')}</span>`}<span class="small own">${CR.t('brand.name')}, ${CR.date(D.now, 'day')}</span></a>`);
});
