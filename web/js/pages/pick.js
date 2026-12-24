/* Подбор: бюджет, важность качеств, баланс между ценой и характеристиками. */
CR.page((D) => {
  'use strict';
  const html = CR.html, q = CR.query(), cats = D.raw.categories.filter((c) => D.products.some((p) => p.category === c.id && !D.sum[p.id].soldOut && D.sum[p.id].best));
  const f = { category: cats.some((c) => c.id === q.c) ? q.c : cats[0].id, max: +q.max || 0, thrift: q.t === undefined ? 0.3 : CR.clamp(+q.t || 0, 0, 1), weights: {}, brands: q.b ? q.b.split(',') : [] };
  const limits = () => {
    const prices = D.products.filter((p) => p.category === f.category && D.sum[p.id].best && !D.sum[p.id].soldOut).map((p) => D.sum[p.id].best.price).sort((a, b) => a - b);
    const step = prices[prices.length - 1] > 200000 ? 10000 : 5000;
    return { lo: Math.floor(prices[0] / step) * step, hi: Math.ceil(prices[prices.length - 1] / step) * step, step, min: prices[0], mid: prices[Math.floor(prices.length / 2)] };
  };
  const weightsFor = () => { const names = Object.keys(CR.criteria(f.category)); f.weights = Object.fromEntries(names.map((c, i) => [c, q['w.' + c] !== undefined && f.category === (q.c || f.category) ? CR.clamp(+q['w.' + c] || 0, 0, 3) : i < 2 ? 2 : 1])); };
  weightsFor();

  const form = () => {
    const l = limits();
    if (!f.max || f.max < l.lo || f.max > l.hi) f.max = Math.min(l.hi, Math.ceil(l.mid * 1.15 / l.step) * l.step);
    const brands = CR.uniq(D.products.filter((p) => p.category === f.category).map((p) => p.brand));
    CR.put('#form', html`<div class="stack-lg"><label class="field"><span>${CR.t('p.what')}</span><select id="category">${CR.options(cats.map((c) => [c.id, CR.name(c)]), f.category)}</select></label>
      <div class="field"><label for="max">${CR.t('p.budget')}</label><output class="price" id="max-text">${CR.price(f.max)}</output><input type="range" id="max" min="${l.lo}" max="${l.hi}" step="${l.step}" value="${f.max}"></div>
      <fieldset class="weights"><legend>${CR.t('p.matters')}</legend>${Object.keys(f.weights).map((c) => html`<div class="weight" role="radiogroup" aria-label="${CR.t('p.' + c)}"><span>${CR.t('p.' + c)}</span><div class="seg">${[0, 1, 2, 3].map((w) => html`<label title="${CR.t('p.w' + w)}"><input type="radio" name="w-${c}" value="${w}" data-key="w-${c}-${w}"${f.weights[c] === w ? CR.raw(' checked') : ''}>${CR.t('p.w' + w)}</label>`)}</div></div>`)}</fieldset>
      <div class="field"><label for="thrift">${CR.t('p.thrift')}</label><input type="range" id="thrift" min="0" max="1" step="0.1" value="${f.thrift}"><div class="ends small"><span>${CR.t('p.thrift.spec')}</span><span>${CR.t('p.thrift.price')}</span></div></div>
      ${brands.length > 1 ? html`<fieldset><legend>${CR.t('p.brand')}</legend><div class="chips">${brands.map((b) => html`<button type="button" class="chip" data-brand="${b}" data-key="brand-${b}" aria-pressed="${f.brands.includes(b) ? 'true' : 'false'}">${b}</button>`)}</div></fieldset>` : ''}</div>`);
  };
  const result = () => {
    CR.setQuery(Object.assign({ c: f.category, max: f.max, t: f.thrift, b: f.brands.join(',') }, Object.fromEntries(Object.entries(f.weights).map(([k, v]) => ['w.' + k, String(v)]))));
    const rows = CR.pick(D, { category: f.category, max: f.max, weights: f.weights, thrift: f.thrift, brands: f.brands });
    if (!rows.length) { CR.put('#result', CR.empty(CR.t('p.none', { v: CR.money(limits().min) }))); return; }
    CR.put('#result', html`<div class="block-head"><h2>${CR.t('p.result', { n: rows.length })}</h2>${rows.length > 1 ? html`<a class="more" href="${CR.link('compare.html', { ids: rows.slice(0, 3).map((r) => r.p.id).join(',') })}">${CR.t('p.compare')}</a>` : ''}</div>
      <ol class="picks">${rows.slice(0, 12).map((r, i) => html`<li class="${i ? '' : 'first'}"><div class="pick-name">${i ? '' : html`<p class="mark-line">${CR.t('p.first')}</p>`}<h3><a href="${CR.productUrl(r.p.id)}">${CR.title(r.p)}</a></h3><p><b class="num">${CR.money(r.s.best.price)}</b> ${CR.whereBest(D, r.s)}</p>${r.full ? '' : html`<p class="hint">${CR.t('p.partial')}</p>`}</div>
        <dl class="pick-parts">${r.parts.map((x) => html`<div><dt>${CR.t('p.' + x.id)}</dt><dd>${x.score === null ? html`<span class="small soft">${CR.t('p.nodata')}</span>` : html`<span class="meter" aria-hidden="true"><i style="width:${Math.round(4 + x.score * 96)}%"></i></span><span class="small">${x.specs.map((id) => CR.specValue(D.spec[id], r.p.specs[id])).join(', ')}</span>`}</dd></div>`)}</dl>
        <p class="pick-score">${r.score}<small>${CR.t('p.of')}</small></p></li>`)}</ol>`);
  };
  CR.$('#form').addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'max') { f.max = +t.value; CR.put('#max-text', CR.price(f.max)); }
    if (t.id === 'thrift') f.thrift = +t.value;
    if (t.name && t.name.startsWith('w-')) f.weights[t.name.slice(2)] = +t.value;
    if (t.id === 'category') { f.category = t.value; f.max = 0; f.brands = []; weightsFor(); form(); }
    result();
  });
  CR.on('#form', 'click', '[data-brand]', (b) => { const v = b.dataset.brand; f.brands = f.brands.includes(v) ? f.brands.filter((x) => x !== v) : f.brands.concat(v); b.setAttribute('aria-pressed', f.brands.includes(v)); result(); });
  CR.$('#form').onsubmit = (e) => e.preventDefault();
  form(); result();
});
