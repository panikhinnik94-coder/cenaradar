/* Набор техники под общий бюджет: по одной модели из каждой выбранной категории. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store, q = CR.query(), STEP = 10000;
  const from = (c) => Math.min(...D.products.filter((p) => p.category === c && D.sum[p.id].inStock).map((p) => D.sum[p.id].best.price));
  const cats = D.raw.categories.filter((c) => isFinite(from(c.id))), ids = cats.map((c) => c.id), brands = CR.uniq(D.products.map((p) => p.brand)).sort();
  const only = (text, all) => String(text || '').split(',').filter((x) => all.includes(x));
  const f = { categories: only(q.c === undefined ? 'smartphone,headphones,watch' : q.c, ids), max: +q.max || 0, brands: only(q.b, brands) };
  const kit = (max) => CR.kit(D, { categories: f.categories, brands: f.brands, max });
  const name = (id) => CR.name(cats.find((c) => c.id === id));
  let choices = [];

  /** Ползунок от самого дешевого набора до набора из лучших моделей. */
  const range = () => { const k = kit(0); return { lo: Math.ceil(k.min / STEP) * STEP, hi: Math.max(Math.ceil(k.max / STEP), Math.ceil(k.min / STEP) + 1) * STEP }; };
  const form = () => {
    const r = range(), ready = r.lo > 0;
    if (ready && (!f.max || f.max < r.lo || f.max > r.hi)) f.max = Math.ceil((r.lo + (r.hi - r.lo) * 0.35) / STEP) * STEP;
    CR.put('#form', html`<div class="stack-lg"><fieldset><legend>${CR.t('kit.what')}</legend><div class="checks">${cats.map((c) => html`<label class="check"><input type="checkbox" name="category" value="${c.id}" data-key="c-${c.id}"${f.categories.includes(c.id) ? CR.raw(' checked') : ''}>${CR.name(c)}<span class="soft small">${CR.t('from', { v: CR.money(from(c.id)) })}</span></label>`)}</div></fieldset>
      ${ready ? html`<div class="field"><label for="max">${CR.t('kit.budget')}</label><output class="price" id="max-text">${CR.price(f.max)}</output><input type="range" id="max" min="${r.lo}" max="${r.hi}" step="${STEP}" value="${f.max}"></div>` : ''}
      <fieldset><legend>${CR.t('p.brand')}</legend><div class="chips">${brands.map((b) => html`<button type="button" class="chip" data-brand="${b}" data-key="brand-${b}" aria-pressed="${f.brands.includes(b) ? 'true' : 'false'}">${b}</button>`)}</div></fieldset></div>`);
  };
  const result = () => {
    CR.setQuery({ c: f.categories.join(',') || '-', max: f.max, b: f.brands.join(',') });
    if (!f.categories.length) { CR.put('#result', CR.empty(CR.t('kit.none'))); return; }
    const k = kit(f.max);
    if (k.empty.length) { CR.put('#result', CR.empty(CR.t('kit.nobrand', { v: k.empty.map(name).join(', ') }))); return; }
    choices = CR.kitChoices(k.sets);
    CR.put('#result', html`<div class="kits">${choices.map(({ kind, set }, i) => html`<article class="sheet kit"><header><h2>${CR.t(choices.length > 1 ? 'kit.' + kind : 'kit.only')}</h2><p><b class="price">${CR.price(set.total)}</b><span class="soft">${CR.t(f.max > set.total ? 'kit.left' : 'kit.exact', { v: CR.money(f.max - set.total) })}</span></p></header>
      <ul>${set.items.map((x) => html`<li><span class="small soft">${name(x.p.category)}</span><a href="${CR.productUrl(x.p.id)}">${CR.title(x.p)}</a><span class="kit-price"><b class="num">${CR.money(x.price)}</b><span class="small soft">${CR.whereBest(D, x.s)}</span></span></li>`)}</ul>
      <button type="button" class="btn${i ? ' line' : ''}" data-take="${i}">${CR.icon('basket')}${CR.t('kit.take')}</button></article>`)}</div>`);
  };
  CR.$('#form').addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'max') { f.max = +t.value; CR.put('#max-text', CR.price(f.max)); }
    if (t.name === 'category') { f.categories = ids.filter((c) => (c === t.value ? t.checked : f.categories.includes(c))); f.max = 0; form(); }
    result();
  });
  CR.on('#form', 'click', '[data-brand]', (b) => { const v = b.dataset.brand; f.brands = f.brands.includes(v) ? f.brands.filter((x) => x !== v) : f.brands.concat(v); f.max = 0; form(); result(); });
  CR.$('#form').onsubmit = (e) => e.preventDefault();
  CR.on('#result', 'click', '[data-take]', (b) => {
    const set = choices[+b.dataset.take].set;
    if (S.update((d) => set.items.forEach((x) => { d.basket[x.p.id] = d.basket[x.p.id] || 1; }), 'basket')) CR.toast(CR.t('kit.taken'), { text: CR.t('basket.open'), href: CR.link('basket.html') });
  });
  form(); result();
});
