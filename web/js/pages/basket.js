/* Корзина: перебор магазинов, доставка, ссылка на корзину и список для печати. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store;
  // Корзина из ссылки: ?items=iph17:1,s26:2. Она не трогает свою, пока ее не возьмут
  const fromLink = () => {
    const raw = CR.query().items;
    if (!raw) return null;
    const out = {};
    raw.split(',').forEach((x) => { const [id, n] = x.split(':'); if (D.product[id]) out[id] = CR.clamp(parseInt(n, 10) || 1, 1, 99); });
    return Object.keys(out).length ? out : null;
  };
  let shared = fromLink();
  const basket = () => shared || S.data.basket;
  const change = (fn) => { if (shared) { fn(shared); all(); } else S.update((d) => fn(d.basket), 'basket'); };

  const items = () => {
    const rows = Object.entries(basket()).filter(([id]) => D.product[id]);
    CR.put('#items', html`<div class="basket-head"><h2>${CR.t('b.items')}</h2>${rows.length ? html`<button type="button" class="btn bare small" data-clear>${CR.t('b.clear')}</button>` : ''}</div>
      ${rows.length ? html`<ul class="basket-list">${rows.map(([id, n]) => { const s = D.sum[id]; return html`<li><div><a href="${CR.productUrl(id)}">${CR.title(D.product[id])}</a><p class="small soft">${s.best && !s.soldOut ? CR.t('b.from', { v: CR.money(s.best.price) }) + ', ' + CR.whereBest(D, s) : CR.t('label.out')}</p></div>
        <div class="stepper" role="group" aria-label="${CR.t('b.qty')}: ${CR.title(D.product[id])}"><button type="button" class="iconbtn" data-less="${id}" data-key="less-${id}" aria-label="${CR.t('b.less')}">${CR.icon('minus')}</button><output>${n}</output><button type="button" class="iconbtn" data-more="${id}" data-key="more-${id}" aria-label="${CR.t('b.more')}">${CR.icon('plus')}</button></div></li>`; })}</ul>` : html`<p class="soft basket-none">${CR.t('b.none')}</p>`}
      <div class="basket-add"><label class="field"><span>${CR.t('b.add')}</span><input id="add" list="models" autocomplete="off" placeholder="${CR.t('w.add.choose')}"></label><datalist id="models">${D.products.filter((p) => !basket()[p.id]).map((p) => html`<option value="${CR.title(p)}"></option>`)}</datalist></div>`);
    CR.$('#add').onchange = (e) => {
      const text = e.target.value.trim(), p = D.products.find((x) => CR.title(x).toLowerCase() === text.toLowerCase()) || (text && (CR.search(D, text)[0] || {}).p);
      if (p) change((b) => { b[p.id] = (b[p.id] || 0) + 1; });
    };
  };

  const delivery = () => {
    const shops = D.shops.filter((s) => D.raw.offers.some((o) => o.shop === s.id && o.fresh && o.av === 'in_stock'));
    CR.put('#delivery', html`<h2>${CR.t('b.delivery')}</h2><p class="hint">${CR.t('b.delivery.hint')}</p><div class="delivery"><b></b><span class="small">${CR.t('b.delivery.cost')}</span><span class="small">${CR.t('b.delivery.free')}</span>${shops.map((s) => { const d = S.data.delivery[s.id] || {}; return html`<b>${s.name}</b><input inputmode="numeric" data-cost="${s.id}" data-key="cost-${s.id}" aria-label="${s.name}: ${CR.t('b.delivery.cost')}" value="${d.cost ? CR.num(d.cost) : ''}" placeholder="0"><input inputmode="numeric" data-free="${s.id}" data-key="free-${s.id}" aria-label="${s.name}: ${CR.t('b.delivery.free')}" value="${d.free ? CR.num(d.free) : ''}" placeholder="0">`; })}</div>`);
  };

  const plans = () => {
    const lines = Object.entries(basket()).filter(([id]) => D.product[id]).map(([product, qty]) => ({ product, qty }));
    if (!lines.length) { CR.put('#plans', html`<div class="empty"><p>${CR.t('b.none')}</p><a class="btn" href="${CR.link('catalog.html')}">${CR.t('b.open')}</a></div>`); return; }
    const r = CR.basketPlans(D, lines, S.data.delivery), missing = r.missing.length ? html`<p class="note warn">${CR.icon('warn')}<span>${CR.t('b.missing', { v: r.missing.map((id) => CR.title(D.product[id])).join('; ') })}</span></p>` : '';
    if (!r.best) { CR.put('#plans', html`<h2>${CR.t('b.plans')}</h2>${missing}`); return; }
    const one = !r.plans.some((p) => p.shops.length === 1) && r.nearest[0];
    // вариант с большим числом магазинов показываем, только если он дешевле предыдущих
    const list = r.plans.filter((p, i) => i === 0 || p.total < Math.min(...r.plans.slice(0, i).map((x) => x.total)) || p === r.best);
    CR.put('#plans', html`<h2>${CR.t('b.plans')}</h2>${missing}${one ? html`<p class="soft">${CR.t('b.noone', { shop: D.shop[one.shops[0]].name, n: one.absent.length })}</p>` : ''}
      ${list.sort((a, b) => a.total - b.total || a.shops.length - b.shops.length).map((p) => html`<article class="plan${p === r.best ? ' best-plan' : ''}"><header><h3>${p.shops.length === 1 ? CR.t('b.plan.1') : CR.t('b.plan.n', { n: p.shops.length })}</h3><p>${p === r.best ? CR.t('b.best') : p.total === r.best.total ? CR.t('b.same') : CR.t('b.plus', { v: CR.money(p.total - r.best.total) })}</p></header>
        <p class="price">${CR.price(p.total)}</p><p class="small">${CR.t('b.goods', { v: CR.money(p.goods) })}, ${CR.t('b.ship', { v: CR.money(p.delivery) })}</p>
        ${p.parts.map((x) => html`<div class="plan-shop"><h4>${D.shop[x.shop].name}<span class="num">${CR.money(x.goods + x.delivery)}</span></h4><ul>${x.lines.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener nofollow">${CR.title(D.product[l.product])}</a><span class="num">${l.qty > 1 ? l.qty + ' × ' : ''}${CR.money(l.price)}</span></li>`)}${x.delivery ? html`<li class="soft"><span>${CR.t('b.delivery')}</span><span class="num">${CR.money(x.delivery)}</span></li>` : ''}</ul></div>`)}</article>`)}
      ${r.worst > r.best.goods ? html`<p class="soft">${CR.t('b.save', { v: CR.money(r.worst), s: CR.money(r.worst - r.best.goods) })}</p>` : ''}
      <div class="row no-print"><button type="button" class="btn line small" data-share>${CR.icon('share')}${CR.t('b.share')}</button><button type="button" class="btn line small" data-print>${CR.icon('print')}${CR.t('b.print')}</button></div>`);
  };
  const link = () => CR.put('#shared', shared ? html`<div class="note">${CR.icon('basket')}<div>${CR.t('b.shared')} <button type="button" class="btn small" data-take>${CR.t('b.shared.take')}</button></div></div>` : '');
  const all = () => { link(); items(); delivery(); plans(); };

  CR.on('#items', 'click', '[data-less]', (b) => change((x) => { const id = b.dataset.less; if (x[id] > 1) x[id]--; else delete x[id]; }));
  CR.on('#items', 'click', '[data-more]', (b) => change((x) => { x[b.dataset.more] = Math.min(99, x[b.dataset.more] + 1); }));
  CR.on('#items', 'click', '[data-clear]', () => {
    const old = Object.assign({}, basket());
    change((x) => Object.keys(x).forEach((k) => delete x[k]));
    CR.toast(CR.t('b.cleared'), { text: CR.t('do.undo'), fn: () => change((x) => Object.assign(x, old)) });
  });
  CR.on('#delivery', 'change', 'input', (i) => {
    const id = i.dataset.cost || i.dataset.free, v = parseInt(i.value.replace(/\D/g, ''), 10) || 0;
    S.update((d) => { const x = Object.assign({ cost: 0, free: 0 }, d.delivery[id]); x[i.dataset.cost ? 'cost' : 'free'] = v; if (x.cost || x.free) d.delivery[id] = x; else delete d.delivery[id]; }, 'delivery');
  });
  CR.on('#plans', 'click', '[data-share]', () => CR.share(CR.t('b.h1'), CR.absolute(CR.link('basket.html', { items: Object.entries(basket()).map((x) => x.join(':')).join(',') }))));
  CR.on('#plans', 'click', '[data-print]', () => window.print());
  CR.on('#shared', 'click', '[data-take]', () => { const mine = shared; shared = null; CR.setQuery({}); S.update((d) => Object.assign(d.basket, mine), 'basket'); });
  S.on((why) => { if (['basket', 'delivery', 'switch', 'unlock', 'lock', 'sync'].includes(why)) { if (why === 'delivery') plans(); else all(); } });
  all();
});
