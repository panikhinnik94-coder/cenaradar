/* Карточка товара: предложения, история, проверка скидки, отслеживание, рассрочка, характеристики. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store, id = document.documentElement.dataset.product || CR.query().id, p = D.product[id];
  if (!p) {
    CR.$('#title').textContent = CR.t('product.unknown');
    CR.put('#body', CR.empty(CR.t('product.unknown.text'), html`<a class="btn" href="${CR.link('catalog.html')}">${CR.t('product.unknown.open')}</a>`));
    return;
  }
  const s = D.sum[id], cat = D.raw.categories.find((c) => c.id === p.category), title = CR.title(p);
  if (!document.documentElement.dataset.product) document.title = title + ' | ' + CR.t('brand.name');
  CR.$('#title').textContent = title;
  if (!CR.$('#crumbs').children.length) CR.put('#crumbs', html`<li><a href="${CR.link('catalog.html')}">${CR.t('nav.catalog')}</a></li><li><a href="${CR.link('catalog.html', { c: cat.id })}">${CR.name(cat)}</a></li><li><a href="${CR.link('catalog.html', { c: cat.id, b: p.brand })}">${p.brand}</a></li>`);
  S.ready.then(() => { if (!S.locked && S.data.recent[0] !== id) S.update((d) => { d.recent = CR.uniq([id].concat(d.recent)).slice(0, 12); }, 'recent'); });

  const offers = D.offers[id].slice().sort((a, b) => (s.pool.includes(b) - s.pool.includes(a)) || (a.price || 1e12) - (b.price || 1e12));
  const share = (v) => CR.pct(v);
  const summary = () => {
    if (!s.best) return html`<p class="soft">${CR.t('label.none')}</p>`;
    return html`<div class="bestbox${CR.isDeal(s) ? ' deal' : ''}"><p>${CR.t(s.soldOut ? 'product.none' : 'product.best')}</p><p class="price">${CR.price(s.best.price)}</p><p>${s.soldOut ? CR.t('label.at', { shop: CR.inShop(D, s.best.shop) }) : CR.whereBest(D, s)}</p>
      <a class="btn wide" href="${s.best.url}" target="_blank" rel="noopener nofollow">${CR.t('product.goto', { shop: CR.inShop(D, s.best.shop) })}${CR.icon('out')}</a>
      <p class="small">${s.soldOut ? '' : s.pool.length < 2 ? CR.t('product.saving.one') : s.spread ? CR.t('product.saving', { v: CR.money(s.spread) }) : CR.t('product.saving.none')}</p></div>`;
  };
  const verdict = () => {
    const v = CR.verdict(D, id, 180);
    if (v.level === 'none') return '';
    return html`<section class="sheet verdict-box"><h2>${CR.t('verdict.h')}</h2><p class="verdict ${v.level}">${CR.t('verdict.' + (v.level === 'few' && v.days < 1 ? 'today' : v.level), { v: share(v.cheaperShare || 0), n: v.days, m: v.checks })}</p>${v.max > v.min && v.days ? html`<p class="soft small">${CR.t('verdict.range', { a: CR.money(v.min), b: CR.money(v.max) })}</p>` : ''}<div class="seen"><label for="seen-price">${CR.t('seen.label')}</label><input id="seen-price" inputmode="numeric" autocomplete="off" placeholder="${CR.num(Math.round(s.best.price * 1.03 / 1000) * 1000)}"><output for="seen-price" id="seen-answer"></output></div></section>`;
  };
  const offerRow = (o) => {
    const best = s.pool.includes(o) && o.price === s.min, failed = o.status !== 'ok' && o.status !== 'new';
    return html`<tr class="${s.pool.includes(o) ? '' : 'dim'}" id="offer-${o.shop}"><td><b>${D.shop[o.shop].name}</b>${o.name ? html`<span class="small soft offer-name" title="${CR.t('product.name')}">${o.name}</span>` : ''}</td>
      <td class="r">${o.price ? html`<b class="num ${best ? 'mark' : ''}">${CR.money(o.price)}</b>${o.old ? html`<span class="old num">${CR.money(o.old)}</span>` : ''}` : ''}</td>
      <td><span class="state ${o.av}">${CR.t('av.' + o.av)}</span>${o.ret ? html`<span class="small soft own">${CR.t('product.offers.return', { n: o.ret })}</span>` : ''}</td>
      <td class="small">${o.ok ? (o.fresh ? CR.t('offer.checked', { ago: CR.ago(CR.ms(o.ok), D.raw.demo ? D.now : 0) }) : CR.t('offer.stale', { d: CR.date(o.ok, 'day') })) : ''}${failed ? html`<span class="own soft">${CR.t('product.offers.failed', { v: CR.status(o.status) })}</span>` : ''}</td>
      <td class="r"><a class="btn line small" href="${o.url}" target="_blank" rel="noopener nofollow">${CR.t('offer.go')}<span class="sr"> ${D.shop[o.shop].name}</span></a></td></tr>`;
  };
  const discounts = () => {
    const list = offers.filter((o) => s.pool.includes(o)).map((o) => [o, CR.checkDiscount(D, o)]).filter((x) => x[1]);
    if (!list.length) return html`<p class="soft">${CR.t('discount.none')}</p>`;
    return html`<ul class="stack">${list.map(([o, c]) => html`<li class="note ${c.seen ? 'good' : 'warn'}">${CR.icon(c.seen ? 'check' : 'warn')}<div><p><b>${CR.t('discount.claim', { shop: D.shop[o.shop].name, pct: CR.pct(c.claimed), price: CR.money(c.price), old: CR.money(c.old) })}</b></p>
      <p>${c.seen ? CR.t('discount.seen', { d: CR.date(c.seen.from, 'day'), v: CR.money(c.seen.price) }) : c.highest ? CR.t('discount.partly', { v: CR.money(c.highest.price), pct: CR.pct(c.real) }) : CR.t('discount.unseen', { d: CR.date(c.since, 'day') })}${c.market ? ' ' + (c.market > c.price ? CR.t('discount.market', { v: CR.money(c.market), pct: CR.pct(CR.round((c.market - c.price) / c.price * 100, 1)) }) : CR.t('discount.market.less', { v: CR.money(c.market) })) : ''}</p></div></li>`)}</ul>`;
  };
  const specs = () => {
    const rows = D.raw.specs.filter((x) => p.specs[x.id] !== undefined);
    return rows.length ? html`<dl class="kv">${rows.map((x) => html`<dt>${CR.name(x)}</dt><dd>${CR.specValue(x, p.specs[x.id])}</dd>`)}</dl><p class="hint">${CR.t('specs.note')}</p>` : html`<p class="soft">${CR.t('specs.none')}</p>`;
  };
  const similar = () => {
    const price = s.best ? s.best.price : 0;
    return D.products.filter((x) => x.id !== id && x.category === p.category && D.sum[x.id].best && !D.sum[x.id].soldOut)
      .map((x) => ({ x, d: Math.abs(Math.log(D.sum[x.id].best.price / (price || 1))) + (x.brand === p.brand ? 0 : 0.15) })).sort((a, b) => a.d - b.d).slice(0, 4).map((r) => r.x);
  };
  const log = D.events.filter((e) => e.product === id);
  const report = 'https://github.com/' + D.raw.repo + '/issues/new?' + new URLSearchParams({ title: CR.t('product.report.title', { title: p.title }), labels: 'ошибка', body: CR.absolute(CR.productUrl(id)) + '\n\n' });

  CR.put('#body', html`
    <div class="product-top">
      <div class="product-main"><div id="rail"></div>${verdict()}</div>
      <div class="product-side">${summary()}
        <div class="actions"><button type="button" class="btn line" data-fav="${id}" aria-pressed="false">${CR.icon('heart')}<span data-text></span></button><button type="button" class="btn line" data-cmp="${id}" aria-pressed="false">${CR.icon('scales')}<span data-text></span></button><button type="button" class="btn line" data-basket="${id}">${CR.icon('basket')}${CR.t('basket.add')}</button><button type="button" class="btn line" id="share">${CR.icon('share')}${CR.t('do.share')}</button></div></div>
    </div>
    <div class="product-grid">
      <div class="product-main">
        <section id="offers"><h2>${CR.t('product.offers.h')}</h2><div class="sheet flush"><div class="scroll"><table class="table offers"><thead><tr><th>${CR.t('table.shop')}</th><th class="r">${CR.t('table.price')}</th><th>${CR.t('table.stock')}</th><th>${CR.t('table.checked')}</th><th><span class="sr">${CR.t('offer.go')}</span></th></tr></thead><tbody>${offers.map(offerRow)}</tbody></table></div></div></section>
        <section id="history"><div class="block-head"><h2>${CR.t('product.history.h')}</h2><div class="seg" role="group" aria-label="${CR.t('period.label')}" id="period">${[30, 90, 180, 0].map((d) => html`<button type="button" data-days="${d}" aria-pressed="false">${CR.t('period.' + d)}</button>`)}</div></div><div class="sheet" id="chart"></div></section>
        <section id="discounts"><h2>${CR.t('discount.h')}</h2>${discounts()}</section>
        ${log.length ? html`<section><h2>${CR.t('product.log.h')}</h2><ul class="events">${log.slice(0, 8).map((e) => CR.eventRow(D, e, { time: 'date', self: true }))}</ul></section>` : ''}
      </div>
      <aside class="product-side">
        <section class="sheet" id="watch"></section>
        <section class="sheet" id="inst"></section>
        <section class="sheet"><h2>${CR.t('specs.h')}</h2>${specs()}</section>
        <section class="sheet" id="notes"></section>
        <ul class="links"><li><button type="button" class="btn bare small" id="bought">${CR.icon('check')}${CR.t('product.bought')}</button></li><li><button type="button" class="btn bare small" id="embed">${CR.icon('code')}${CR.t('widget.h')}</button></li><li><a class="btn bare small" href="${CR.base}feeds/${id}.xml">${CR.icon('feed')}${CR.t('product.feed')}</a></li><li><a class="btn bare small" href="${report}" target="_blank" rel="noopener">${CR.icon('warn')}${CR.t('product.report')}</a></li></ul>
        <p class="hint">${CR.t('product.added', { d: CR.date(p.added, 'full') })}</p>
      </aside>
    </div>
    <section class="block"><h2 class="block-title">${CR.t('similar.h')}</h2>${CR.shelf(D, similar())}</section>`);

  CR.rail(CR.$('#rail'), D, id, { swing: true, offers: '#offers' });
  CR.$('#share').onclick = () => CR.share(title, CR.absolute(CR.productUrl(id)));

  CR.$('#embed').onclick = () => {
    const src = CR.absolute(CR.link('widget.html', { id })), code = '<iframe src="' + src + '" width="320" height="190" style="border:0" loading="lazy" title="' + title.replace(/"/g, '&quot;') + '"></iframe>';
    CR.dialog(CR.t('widget.h'), html`<p>${CR.t('widget.text')}</p><iframe class="widget-view" src="${src}" width="320" height="190" title="${title}"></iframe><label class="field"><span>${CR.t('widget.code')}</span><textarea class="code" rows="4" readonly>${code}</textarea></label><div class="dlg-foot"><button type="button" class="btn" data-copy>${CR.icon('copy')}${CR.t('do.copy')}</button></div>`, (d) => { CR.$('[data-copy]', d).onclick = () => CR.copy(code); });
  };

  // ---- Цена из другого места ----
  if (CR.$('#seen-price')) {
    CR.$('#seen-price').oninput = (e) => {
      const v = parseInt(e.target.value.replace(/\D/g, ''), 10) || 0, gap = v - s.best.price, low = CR.verdict(D, id, 3650).min;
      CR.$('#seen-answer').textContent = v < 1000 ? '' : gap > 0 ? CR.t('seen.more', { v: CR.money(gap), p: CR.money(s.best.price), where: CR.whereBest(D, s) })
        : !gap ? CR.t('seen.same', { where: CR.whereBest(D, s) }) : CR.t('seen.less', { v: CR.money(-gap) }) + (v < low ? ' ' + CR.t('seen.lowest') : '');
    };
  }

  // ---- График ----
  const h = D.history[id] || {}, firsts = Object.values(h).map((l) => l[0].from), span = firsts.length ? (D.now - Math.min(...firsts)) / CR.DAY : 0;
  let period = 0;
  const chart = () => {
    CR.$$('#period button').forEach((b) => { b.setAttribute('aria-pressed', +b.dataset.days === period); b.disabled = +b.dataset.days > 0 && span < +b.dataset.days / 3; });
    if (span < 0.5) { CR.put('#chart', html`<p class="soft">${CR.t(firsts.length ? 'product.history.today' : 'product.history.none')}</p>`); return; }
    CR.historyChart(CR.$('#chart'), D, id, period, S.data.watch[id] && S.data.watch[id].target);
  };
  CR.on('#period', 'click', 'button', (b) => { period = +b.dataset.days; chart(); });

  // ---- Отслеживание ----
  const watch = () => {
    const w = S.data.watch[id], st = w && CR.watchStatus(w.target, s), hint = s.best ? Math.floor(s.best.price * 0.95 / 1000) * 1000 : 100000;
    CR.put('#watch', html`<h2>${CR.t('watch.h')}</h2><form class="stack"><label class="field"><span>${CR.t('watch.target')}</span><input id="target" inputmode="numeric" autocomplete="off" value="${w ? CR.num(w.target) : ''}" placeholder="${CR.num(hint)}"></label><p class="wrong" id="target-wrong" role="alert"></p>
      <label class="check"><input type="checkbox" id="any"${!w || w.any ? CR.raw(' checked') : ''}>${CR.t('watch.any')}</label>
      ${st ? html`<p class="${st.state === 'hit' ? 'mark-line' : 'soft'}">${st.state === 'hit' ? CR.t('watch.hit') : CR.t('watch.left', { v: CR.money(st.left), pct: CR.pct(st.pct) })}</p>` : ''}
      <div class="row"><button class="btn">${CR.icon('bell')}${CR.t(w ? 'watch.update' : 'watch.save')}</button>${w ? html`<button type="button" class="btn bare" id="unwatch">${CR.t('watch.stop')}</button>` : ''}</div></form>`);
    CR.$('#watch form').onsubmit = (e) => {
      e.preventDefault();
      const input = CR.$('#target'), v = parseInt((input.value || String(hint)).replace(/\D/g, ''), 10);
      if (!v) { input.setAttribute('aria-invalid', 'true'); CR.$('#target-wrong').textContent = CR.t('watch.wrong', { v: CR.num(hint) }); input.focus(); return; }
      if (S.update((d) => { d.watch[id] = { target: v, any: CR.$('#any').checked, at: Date.now() }; }, 'watch')) CR.toast(CR.t('watch.saved', { v: CR.num(v) + '\u00a0₸' }));
    };
    const stop = CR.$('#unwatch');
    if (stop) stop.onclick = () => { const old = S.data.watch[id]; S.update((d) => { delete d.watch[id]; }, 'watch'); CR.toast(CR.t('watch.removed'), { text: CR.t('do.undo'), fn: () => S.update((d) => { d.watch[id] = old; }, 'watch') }); };
  };

  // ---- Рассрочка ----
  let months = 12, over = 0;
  const inst = () => {
    if (!s.best) { CR.$('#inst').hidden = true; return; }
    const r = CR.installment(s.best.price, months, over);
    CR.put('#inst', html`<h2>${CR.t('inst.h')}</h2><div class="stack"><div class="pair"><label class="field"><span>${CR.t('inst.months')}</span><select id="months">${CR.options([3, 6, 12, 24, 36].map((m) => [m, CR.t('period.months', { n: m })]), months)}</select></label><label class="field"><span>${CR.t('inst.over')}</span><input id="over" inputmode="decimal" value="${over || ''}" placeholder="0"></label></div>
      <dl class="kv"><dt>${CR.t('inst.monthly')}</dt><dd><b class="num">${CR.money(r.monthly)}</b></dd><dt>${CR.t('inst.total')}</dt><dd class="num">${CR.money(r.total)}</dd></dl><p class="hint">${CR.t('inst.note')}</p></div>`);
    CR.$('#months').onchange = (e) => { months = +e.target.value; inst(); };
    CR.$('#over').oninput = (e) => { over = CR.clamp(parseFloat(e.target.value.replace(',', '.')) || 0, 0, 200); inst(); };
  };

  // ---- Заметка и покупка ----
  const notes = () => {
    CR.put('#notes', html`<h2>${CR.t('notes.h')}</h2><label class="field"><span class="hint">${CR.t('notes.label')}</span><textarea id="note" rows="3" maxlength="2000" placeholder="${CR.t('notes.placeholder')}">${S.data.notes[id] || ''}</textarea></label>`);
    CR.$('#note').onchange = (e) => { const v = e.target.value.trim(); if (S.update((d) => { if (v) d.notes[id] = v; else delete d.notes[id]; }, 'notes')) CR.toast(CR.t('notes.saved')); };
  };
  CR.$('#bought').onclick = () => CR.dialog(CR.t('buy.title'), html`<form class="stack"><p>${title}</p><label class="field"><span>${CR.t('buy.price')}</span><input id="buy-price" inputmode="numeric" required autofocus value="${s.best ? CR.num(s.best.price) : ''}"></label><label class="field"><span>${CR.t('buy.date')}</span><input id="buy-date" type="date" required max="${CR.day(Date.now())}" value="${CR.day(Date.now())}"></label><label class="field"><span>${CR.t('buy.shop')}</span><select id="buy-shop">${CR.options(offers.map((o) => [o.shop, D.shop[o.shop].name]).concat([['', CR.t('buy.other')]]), s.best ? s.best.shop : '')}</select></label><div class="dlg-foot"><button class="btn">${CR.t('do.save')}</button></div></form>`, (d, close) => {
    CR.$('form', d).onsubmit = (e) => {
      e.preventDefault();
      const price = parseInt(CR.$('#buy-price', d).value.replace(/\D/g, ''), 10);
      if (!price) { CR.$('#buy-price', d).setAttribute('aria-invalid', 'true'); return; }
      close({ id: 'b' + Date.now().toString(36), product: id, shop: CR.$('#buy-shop', d).value || null, price, date: CR.$('#buy-date', d).value });
    };
  }).then((b) => { if (b && S.update((d) => { d.purchases = [b].concat(d.purchases); delete d.watch[id]; }, 'purchases')) CR.toast(CR.t('buy.saved'), { text: CR.t('do.open'), href: CR.link('cabinet.html') + '#purchases' }); });

  watch(); inst(); notes(); chart(); CR.syncButtons();
  S.on((why) => { if (['watch', 'switch', 'unlock', 'lock', 'sync'].includes(why)) { watch(); chart(); if (why !== 'watch') notes(); } });
});
