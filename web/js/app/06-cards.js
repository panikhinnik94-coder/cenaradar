/* Ценник товара и кнопки «избранное», «сравнить», «в корзину»: одинаковые на всех страницах. */
(function () {
  'use strict';
  const CR = window.CR, html = CR.html, S = CR.store;

  /** Желтым ценником отмечаем заметную разницу: от 10 % между магазинами. */
  CR.isDeal = (s) => !!s.best && !s.soldOut && !s.outdated && s.pct >= CR.DEAL;
  /** Название магазина для оборота «в ...»: «в Белом Ветре». */
  CR.inShop = (D, id) => (CR.lang === 'ru' && D.shop[id].name_in) || D.shop[id].name;
  CR.shopNames = (D, ids) => ids.map((id) => D.shop[id].name).join(', ');
  CR.whereBest = (D, s) => (!s.best ? '' : s.tied.length > 2 ? CR.t('label.tied', { n: s.tied.length }) : CR.t('label.at', { shop: s.tied.map((id) => CR.inShop(D, id)).join(', ') }));

  const toggle = (kind, on, id, name) => {
    const key = kind === 'fav' ? (on ? 'fav.remove' : 'fav.add') : (on ? 'cmp.remove' : 'cmp.add');
    return html`<button type="button" class="iconbtn" data-${kind}="${id}" data-key="${kind}-${id}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${CR.t(key)}: ${name}" title="${CR.t(key)}">${CR.icon(kind === 'fav' ? 'heart' : 'scales')}</button>`;
  };
  CR.label = (D, p) => {
    const s = D.sum[p.id], [name, extra] = CR.splitTitle(p);
    return html`<li class="label${CR.isDeal(s) ? ' deal' : ''}">
      <div class="label-top"><h3><a href="${CR.productUrl(p.id)}">${name}<span>${extra}</span></a></h3>
      <div class="label-tools">${toggle('fav', !!S.data.favorites[p.id], p.id, name)}${toggle('cmp', S.data.compare.includes(p.id), p.id, name)}</div></div>
      ${s.best ? html`<p class="price">${CR.price(s.best.price)}</p><p class="label-shop">${s.soldOut ? CR.t('label.out') : CR.whereBest(D, s)}</p>` : html`<p class="price">&nbsp;</p><p class="label-shop">${CR.t('label.none')}</p>`}
      ${CR.miniRail(s)}
      <p class="label-foot"><span class="soft">${CR.t('label.in', { n: s.list.length })}</span><b>${s.pool.length < 2 ? CR.t('label.one') : s.spread ? CR.t('label.spread', { v: CR.money(s.spread) }) : CR.t('label.same')}</b></p>
    </li>`;
  };
  CR.shelf = (D, products) => html`<ul class="shelf">${products.map((p) => CR.label(D, p))}</ul>`;

  // ---- Действия с товаром ----
  CR.toggleFav = (id) => {
    const on = !!S.data.favorites[id];
    if (S.update((d) => { if (on) delete d.favorites[id]; else d.favorites[id] = Date.now(); }, 'favorites')) CR.toast(CR.t(on ? 'fav.removed' : 'fav.added'));
  };
  CR.toggleCompare = (id) => {
    const list = S.data.compare, on = list.includes(id), open = { text: CR.t('cmp.open'), href: CR.link('compare.html') };
    if (!on && list.length >= 4) { CR.toast(CR.t('cmp.full'), open); return; }
    if (S.update((d) => { d.compare = on ? d.compare.filter((x) => x !== id) : d.compare.concat(id); }, 'compare') && !on) CR.toast(CR.t('cmp.added'), open);
  };
  CR.addToBasket = (id) => {
    if (S.update((d) => { d.basket[id] = Math.min(99, (d.basket[id] || 0) + 1); }, 'basket')) CR.toast(CR.t('basket.added'), { text: CR.t('basket.open'), href: CR.link('basket.html') });
  };
  CR.on(document, 'click', '[data-fav]', (b) => CR.toggleFav(b.dataset.fav));
  CR.on(document, 'click', '[data-cmp]', (b) => CR.toggleCompare(b.dataset.cmp));
  CR.on(document, 'click', '[data-basket]', (b) => CR.addToBasket(b.dataset.basket));

  /** Обновляет состояние кнопок без перерисовки страницы. */
  CR.syncButtons = () => {
    const sync = (attr, isOn, add, remove) => CR.$$('[data-' + attr + ']').forEach((b) => {
      const on = isOn(b.dataset[attr]), text = CR.t(on ? remove : add), t = CR.$('[data-text]', b);
      b.setAttribute('aria-pressed', on);
      if (t) t.textContent = text; else { b.title = text; b.setAttribute('aria-label', text + b.getAttribute('aria-label').replace(/^[^:]*/, '')); }
    });
    sync('fav', (id) => !!S.data.favorites[id], 'fav.add', 'fav.remove');
    sync('cmp', (id) => S.data.compare.includes(id), 'cmp.add', 'cmp.remove');
  };

  /** Изменение цены со знаком: цвет не единственный признак. */
  CR.delta = (was, now) => {
    const d = now - was;
    return html`<span class="num ${d < 0 ? 'down' : 'up'}">${CR.money(d, { plus: true })}</span> <span class="num soft">(${CR.pct(was ? CR.round(d / was * 100, 1) : 0, { plus: true })})</span>`;
  };
  const EVENT_ICON = { price_down: 'fall', price_up: 'rise', in_stock: 'check', gone: 'close', new: 'plus' };
  const eventText = (D, e, opt) => {
    const what = CR.t('event.' + e.kind, { shop: CR.inShop(D, e.shop) }), when = opt.time ? CR.date(e.at, opt.time === 'date' ? 'day' : 'clock') : '';
    if (opt.self) return html`<span>${what}</span><p class="small soft">${when}</p>`;
    return html`<a href="${CR.productUrl(e.product)}">${CR.title(D.product[e.product])}</a><p class="small soft">${what}${when ? ', ' + when : ''}</p>`;
  };
  /** Строка ленты изменений. opt.time: clock или date; opt.self: лента одного товара, название не нужно. */
  CR.eventRow = (D, e, opt) => html`<li class="event ${e.kind}"><span class="event-icon">${CR.icon(EVENT_ICON[e.kind])}</span>
      <div>${eventText(D, e, opt || {})}</div>
      <p class="event-price"><b class="num">${CR.money(e.now)}</b>${/^price_/.test(e.kind) ? html`<span class="small">${CR.delta(e.was, e.now)}</span>` : ''}</p></li>`;
})();
