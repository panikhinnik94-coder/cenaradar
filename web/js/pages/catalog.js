/* Каталог: фильтры хранятся в адресе страницы, поэтому подборку можно переслать или сохранить. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store, SORTS = ['save', 'cheap', 'dear', 'drop', 'new', 'name'];
  const list = (v) => (v ? v.split(',') : []);
  const read = () => {
    const q = CR.query(), specs = {};
    Object.keys(q).filter((k) => k.startsWith('s.')).forEach((k) => { specs[k.slice(2)] = list(q[k]).map((v) => (isNaN(v) ? v : +v)); });
    return { q: q.q || '', category: q.c || '', brands: list(q.b), shops: list(q.shop), stock: !!q.stock, deal: !!q.deal, drop: !!q.drop, fav: !!q.fav,
      min: +q.min || '', max: +q.max || '', sort: q.sort || '', specs };
  };
  let f = read(), limit = 60, rows = [];
  const write = () => {
    const q = { q: f.q, c: f.category, b: f.brands.join(','), shop: f.shops.join(','), stock: f.stock, deal: f.deal, drop: f.drop, fav: f.fav, min: f.min, max: f.max, sort: f.sort };
    Object.entries(f.specs).forEach(([k, v]) => { q['s.' + k] = v.join(','); });
    CR.setQuery(q);
  };
  const select = (extra) => {
    const g = Object.assign({}, f, extra);
    let out = CR.catalog(D, { q: g.q, category: g.category, brands: g.brands, shops: g.shops, stock: g.stock, deal: g.deal, drop: g.drop ? 7 : 0, min: +g.min || 0, max: +g.max || 0, specs: g.specs, sort: g.sort || (g.q ? '' : 'save') });
    if (g.fav) out = out.filter((r) => S.data.favorites[r.p.id]);
    return out;
  };
  const count = (extra) => select(extra).length;

  const cats = () => CR.put('#cats', html`${[{ id: '' }].concat(D.raw.categories).map((c) => html`<a class="chip" href="${CR.link('catalog.html', { c: c.id })}" data-cat="${c.id}" data-key="cat-${c.id}" aria-current="${f.category === c.id ? 'true' : 'false'}">${c.id ? CR.name(c) : CR.t('cat.all')} <span class="soft">${D.products.filter((p) => !c.id || p.category === c.id).length}</span></a>`)}`);

  const check = (group, value, text, on, n) => html`<label class="check"><input type="checkbox" name="${group}" value="${value}" data-key="${group}-${value}"${on ? CR.raw(' checked') : ''}>${text}<span class="soft num">${n}</span></label>`;
  const specGroups = () => {
    const items = D.products.filter((p) => !f.category || p.category === f.category);
    if (!f.category) return [];
    return D.raw.specs.filter((s) => s.kind !== 'text' && s.id !== 'year').map((s) => {
      const vals = CR.uniq(items.map((p) => p.specs[s.id]).filter((v) => v !== undefined)).sort((a, b) => a - b);
      return { s, vals };
    }).filter((g) => g.vals.length > 1 && g.vals.length <= 9);
  };
  const side = () => {
    const pool = D.products.filter((p) => !f.category || p.category === f.category);
    const brands = [...CR.groupBy(pool, (p) => p.brand).entries()].sort((a, b) => b[1].length - a[1].length);
    const shops = D.shops.filter((s) => D.raw.offers.some((o) => o.shop === s.id && o.price && (!f.category || D.product[o.product].category === f.category)));
    CR.put('#filters', html`
      <fieldset><legend>${CR.t('cat.price')}</legend><div class="pair"><label><span class="sr">${CR.t('cat.price.min')}</span><input name="min" id="f-min" inputmode="numeric" placeholder="${CR.t('cat.price.min')}" value="${f.min}"></label><label><span class="sr">${CR.t('cat.price.max')}</span><input name="max" id="f-max" inputmode="numeric" placeholder="${CR.t('cat.price.max')}" value="${f.max}"></label></div></fieldset>
      <fieldset><legend>${CR.t('cat.state')}</legend>${check('stock', 1, CR.t('cat.stock'), f.stock, count({ stock: true }))}${check('deal', 1, CR.t('cat.deal'), f.deal, count({ deal: true }))}${check('drop', 1, CR.t('cat.drop'), f.drop, count({ drop: true }))}${check('fav', 1, CR.t('cat.fav'), f.fav, count({ fav: true }))}</fieldset>
      <fieldset><legend>${CR.t('cat.shop')}</legend>${shops.map((s) => check('shops', s.id, s.name, f.shops.includes(s.id), count({ shops: [s.id] })))}</fieldset>
      <fieldset><legend>${CR.t('cat.brand')}</legend>${brands.map(([b]) => check('brands', b, b, f.brands.includes(b), count({ brands: [b] })))}</fieldset>
      ${specGroups().map(({ s, vals }) => html`<fieldset><legend>${CR.name(s)}</legend>${vals.map((v) => check('s.' + s.id, v, CR.specValue(s, v), (f.specs[s.id] || []).includes(v), count({ specs: Object.assign({}, f.specs, { [s.id]: [v] }) })))}</fieldset>`)}
      <div class="only-dialog"><button type="submit" class="btn wide">${CR.t('cat.apply', { n: rows.length })}</button></div>`);
  };

  const chips = () => {
    const out = [], add = (text, off) => out.push({ text, off });
    if (f.q) add(CR.t('cat.query', { q: f.q }), () => { f.q = ''; CR.$('#q').value = ''; });
    if (f.min) add(CR.t('from', { v: CR.num(+f.min) }), () => { f.min = ''; });
    if (f.max) add(CR.t('cat.price.max') + ' ' + CR.num(+f.max), () => { f.max = ''; });
    [['stock', 'cat.stock'], ['deal', 'cat.deal'], ['drop', 'cat.drop'], ['fav', 'cat.fav']].forEach(([k, key]) => { if (f[k]) add(CR.t(key), () => { f[k] = false; }); });
    f.shops.forEach((id) => add(D.shop[id] ? D.shop[id].name : id, () => { f.shops = f.shops.filter((x) => x !== id); }));
    f.brands.forEach((b) => add(b, () => { f.brands = f.brands.filter((x) => x !== b); }));
    Object.entries(f.specs).forEach(([id, vals]) => vals.forEach((v) => { const s = D.spec[id]; if (s) add(CR.name(s) + ': ' + CR.specValue(s, v), () => { f.specs[id] = f.specs[id].filter((x) => x !== v); if (!f.specs[id].length) delete f.specs[id]; }); }));
    CR.put('#active', html`${out.map((c, i) => html`<li><button type="button" class="chip" data-off="${i}" aria-label="${CR.t('do.delete')}: ${c.text}">${c.text}${CR.icon('close')}</button></li>`)}${out.length > 1 ? html`<li><button type="button" class="btn bare small" data-clear>${CR.t('cat.clear')}</button></li>` : ''}`);
    CR.$$('#active [data-off]').forEach((b) => { b.onclick = () => { out[+b.dataset.off].off(); update(); }; });
    const clear = CR.$('#active [data-clear]');
    if (clear) clear.onclick = () => { f = { q: '', category: f.category, brands: [], shops: [], specs: {}, sort: f.sort, min: '', max: '' }; CR.$('#q').value = ''; update(); };
    const n = out.length - (f.q ? 1 : 0), badge = CR.$('#filters-count');
    badge.textContent = n; badge.hidden = !n;
  };

  const table = () => html`<div class="scroll"><table class="table cat-table"><thead><tr><th>${CR.t('table.product')}</th><th class="r">${CR.t('cat.best')}</th><th>${CR.t('cat.where')}</th><th class="r">${CR.t('cat.shops')}</th><th class="r">${CR.t('table.spread')}</th><th>${CR.t('cat.trend')}</th></tr></thead><tbody>${rows.slice(0, limit).map(({ p, s }) => html`<tr class="${s.soldOut || s.outdated ? 'dim' : ''}"><td><a href="${CR.productUrl(p.id)}">${CR.title(p)}</a></td><td class="r num"><b>${s.best ? CR.money(s.best.price) : ''}</b></td><td>${s.soldOut ? CR.t('label.out') : CR.shopNames(D, s.tied)}</td><td class="r">${s.list.length}</td><td class="r num">${s.spread ? CR.money(s.spread) : ''}</td><td>${CR.spark(CR.bestSeries(D, p.id), D.now)}</td></tr>`)}</tbody></table></div>`;

  const results = () => {
    const view = S.data.settings.view === 'table' ? 'table' : 'labels';
    CR.$$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view));
    CR.$('#found').textContent = CR.t('cat.found', { n: rows.length });
    CR.put('#results', !rows.length ? CR.empty(CR.t('cat.none')) : html`${view === 'table' ? table() : CR.shelf(D, rows.slice(0, limit).map((r) => r.p))}${rows.length > limit ? html`<p class="center"><button type="button" class="btn line" id="more">${CR.t('do.more')}</button></p>` : ''}`);
    const more = CR.$('#more');
    if (more) more.onclick = () => { limit += 60; results(); };
  };
  const update = () => { rows = select(); limit = 60; write(); cats(); side(); chips(); results(); };

  CR.put('#sort', CR.options(SORTS.map((k) => [k, CR.t('sort.' + k)]), f.sort || 'save'));
  CR.$('#q').value = f.q;
  CR.$('#q').addEventListener('input', CR.debounce((e) => { f.q = e.target.value.trim(); f.sort = f.q ? '' : f.sort; update(); }, 180));
  CR.$('#sort').onchange = (e) => { f.sort = e.target.value; update(); };
  CR.on('#cats', 'click', '[data-cat]', (a, e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); f.category = a.dataset.cat; f.brands = []; f.specs = {}; update(); });
  CR.$('#filters').addEventListener('change', (e) => {
    const { name, value, checked } = e.target;
    if (name === 'min' || name === 'max') f[name] = parseInt(value.replace(/\D/g, ''), 10) || '';
    else if (name === 'brands' || name === 'shops') f[name] = checked ? f[name].concat(value) : f[name].filter((x) => x !== value);
    else if (name.startsWith('s.')) { const id = name.slice(2), v = isNaN(value) ? value : +value, now = f.specs[id] || []; f.specs[id] = checked ? now.concat(v) : now.filter((x) => x !== v); if (!f.specs[id].length) delete f.specs[id]; } else f[name] = checked;
    update();
  });
  CR.$('#filters').onsubmit = (e) => { e.preventDefault(); const d = e.target.closest('dialog'); if (d) d.close(); };
  CR.$('#open-filters').onclick = () => {
    const form = CR.$('#filters');
    CR.dialog(CR.t('cat.filters'), '', (d) => CR.$('.dlg-body', d).append(form)).then(() => CR.$('#side').append(form));
  };
  CR.on(document, 'click', '[data-view]', (b) => { S.update((d) => { d.settings.view = b.dataset.view; }, 'view'); results(); });
  CR.$('#csv').onclick = () => CR.download('cenaradar-catalog.csv', CR.csv([CR.t('table.product'), CR.t('cat.best'), CR.t('cat.where'), CR.t('table.spread')], rows.map(({ p, s }) => [CR.title(p), s.best ? s.best.price : '', CR.shopNames(D, s.tied), s.spread])), 'text/csv;charset=utf-8');
  CR.$('#save').onclick = () => {
    const name = [f.category ? CR.name(D.raw.categories.find((c) => c.id === f.category)) : '', f.q, f.brands.join(', '), f.max ? CR.t('cat.price.max') + ' ' + CR.money(f.max) : ''].filter(Boolean).join(', ') || CR.t('cat.h1');
    CR.dialog(CR.t('cat.save'), html`<form class="stack"><p>${CR.t('cat.save.text')}</p><label class="field"><span>${CR.t('cat.save.name')}</span><input maxlength="80" required value="${name}" autofocus></label><div class="dlg-foot"><button class="btn">${CR.t('do.save')}</button></div></form>`, (d, close) => {
      CR.$('form', d).onsubmit = (e) => { e.preventDefault(); close(CR.$('input', d).value.trim()); };
    }).then((v) => { if (v && S.update((d) => { d.searches = d.searches.filter((s) => s.name !== v).concat({ name: v, query: location.search }); }, 'searches')) CR.toast(CR.t('cat.saved')); });
  };
  window.addEventListener('popstate', () => { f = read(); CR.$('#q').value = f.q; update(); });
  S.on((why) => { if (['favorites', 'switch', 'unlock', 'lock', 'sync'].includes(why) && (f.fav || why !== 'favorites')) update(); });
  update();
});
