/* База данных в браузере: SQLite на WebAssembly, примеры запросов, схема таблиц. */
CR.page(() => {
  'use strict';
  const html = CR.html, S = CR.store, input = CR.$('#sql'), out = CR.$('#out'), TIMEOUT = 15000;
  const SAMPLES = {
    spread: 'SELECT product, best_price, worst_price, spread, shops_in_stock\nFROM v_best_prices\nORDER BY spread DESC\nLIMIT 15;',
    week: "SELECT product, shop, price_was, price_now, delta, delta_pct\nFROM v_price_changes\nWHERE kind = 'price_down'\n  AND at >= date((SELECT max(ok_at) FROM offers), '-7 days')\nORDER BY delta_pct;",
    rating: 'SELECT shop, best_count, offers, avg_overprice_pct\nFROM v_shop_rating\nORDER BY avg_overprice_pct;',
    sale: 'SELECT product, shop, price, old_price, claimed_pct, highest_seen\nFROM v_discounts\nWHERE NOT confirmed\nORDER BY claimed_pct DESC;',
    history: "SELECT shop, seen_from, seen_to, price, old_price, availability\nFROM v_history\nWHERE product LIKE '%iPhone 17, 256%'\nORDER BY shop, seen_from;",
    brands: 'SELECT b.name AS brand, count(*) AS models\nFROM products AS p\nJOIN brands AS b ON b.id = p.brand_id\nWHERE p.active = 1\nGROUP BY b.id\nORDER BY models DESC;',
    memory: "SELECT v.product, round(v.best_price / s.value_num) AS tenge_per_gb, v.best_price, s.value_num AS gb\nFROM v_best_prices AS v\nJOIN product_specs AS s ON s.product_id = v.product_id AND s.spec_id = 'storage'\nWHERE v.category = 'smartphone'\nORDER BY tenge_per_gb\nLIMIT 15;",
    fails: 'SELECT s.name AS shop, count(o.id) AS offers,\n       sum(o.status <> \'ok\') AS failed_now,\n       round(100.0 * sum(o.status <> \'ok\') / count(o.id), 1) AS failed_pct\nFROM offers AS o\nJOIN shops AS s ON s.id = o.shop_id\nWHERE o.active = 1\nGROUP BY s.id\nORDER BY failed_pct DESC;',
    usd: "WITH usd AS (\n  SELECT tenge FROM rates WHERE currency = 'USD' ORDER BY day DESC LIMIT 1\n)\nSELECT product, round(best_price / tenge, 2) AS usd, best_price\nFROM v_best_prices, usd\nORDER BY usd DESC\nLIMIT 20;",
    steps: "SELECT product, shop, at, price_was, price_now, delta_pct\nFROM (\n  SELECT *, row_number() OVER (PARTITION BY product ORDER BY abs(delta) DESC) AS place\n  FROM v_price_changes\n)\nWHERE place = 1\nORDER BY abs(delta_pct) DESC;"
  };
  CR.put('#samples', CR.options([['', CR.t('db.samples.choose')]].concat(Object.keys(SAMPLES).map((k) => [k, CR.t('db.q.' + k)])), ''));
  const fmtSize = (n) => (n > 1048576 ? CR.num(n / 1048576, 1) + (CR.lang === 'en' ? ' MB' : ' МБ') : CR.num(n / 1024) + (CR.lang === 'en' ? ' KB' : ' КБ'));

  // ---- Рабочий поток ----
  let worker = null, waiting = new Map(), n = 0, last = null;
  const ask = (type, value, limit) => new Promise((resolve, reject) => {
    const id = ++n, timer = limit && setTimeout(() => { waiting.delete(id); worker.terminate(); worker = null; reject(new Error(CR.t('db.stopped'))); }, limit);
    waiting.set(id, { resolve, reject, timer });
    worker.postMessage({ id, type, value });
  });
  const start = async () => {
    worker = new Worker(CR.base + 'assets/workers/sql.js');
    waiting = new Map();
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); clearTimeout(w.timer); if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.ok); };
    worker.onerror = (e) => { waiting.forEach((w) => w.reject(new Error(e.message || 'worker'))); waiting.clear(); };
    return ask('open', CR.absolute(CR.base + 'data/radar.db'));
  };

  const cell = (v) => (v === null ? CR.raw('<span class="soft">NULL</span>') : typeof v === 'number' ? (Number.isInteger(v) ? CR.num(v) : CR.num(v, 2)) : String(v));
  let bars = false;
  const chartable = (r) => r.columns.length >= 2 && r.rows.length > 1 && r.rows.length <= 60 && r.columns.findIndex((c, i) => i > 0 && r.rows.every((x) => typeof x[i] === 'number' && x[i] >= 0));
  const show = () => {
    const { results, ms } = last;
    CR.put(out, results.map((r, k) => {
      if (!r.columns.length) return html`<p class="note">${CR.icon('info')}<span>${CR.t('db.result.changes', { n: r.changes })}</span></p>`;
      const col = chartable(r), can = col !== false && col > 0;
      return html`<div class="sql-result"><div class="row spread"><p><b>${r.more ? CR.t('db.result.more', { n: r.rows.length }) : CR.t('db.result', { n: r.rows.length, ms: CR.num(Math.max(ms, 0.1), ms < 10 ? 1 : 0) })}</b></p><div class="row">${can ? html`<label class="check"><input type="checkbox" data-bars${bars ? CR.raw(' checked') : ''}>${CR.t('db.asbars')}</label>` : ''}${r.rows.length ? html`<button type="button" class="btn line small" data-csv="${k}">${CR.icon('load')}${CR.t('db.csv')}</button>` : ''}</div></div>
        ${!r.rows.length ? html`<p class="soft">${CR.t('db.result.empty')}</p>` : bars && can ? html`<div class="sheet">${CR.barList(r.rows.map((x) => ({ name: String(x[0]), value: x[col], text: cell(x[col]) })))}</div>`
    : html`<div class="scroll sheet flush"><table class="table"><thead><tr>${r.columns.map((c, i) => html`<th class="${typeof r.rows[0][i] === 'number' ? 'r' : ''}">${c}</th>`)}</tr></thead><tbody>${r.rows.map((x) => html`<tr>${x.map((v) => html`<td class="${typeof v === 'number' ? 'r num' : ''}">${cell(v)}</td>`)}</tr>`)}</tbody></table></div>`}</div>`;
    }));
  };
  const recent = async () => CR.put('#recent', CR.options([['', CR.t('db.history')]].concat(((await S.meta('sql')) || []).map((q, i) => [String(i), q.replace(/\s+/g, ' ').slice(0, 70)])), ''));
  const run = async () => {
    const sql = input.value.trim(), btn = CR.$('#run');
    if (!sql) return;
    btn.disabled = true;
    CR.setQuery({ q: Object.values(SAMPLES).includes(sql) ? '' : sql });
    try {
      if (!worker) await start();
      last = await ask('run', sql, TIMEOUT);
      show();
      const old = (await S.meta('sql')) || [];
      if (!Object.values(SAMPLES).includes(sql)) { await S.setMeta('sql', CR.uniq([sql].concat(old)).slice(0, 20)); recent(); }
    } catch (e) { CR.put(out, html`<p class="note warn" role="alert">${CR.icon('warn')}<span>${worker ? CR.t('db.error', { v: e.message }) : e.message}</span></p>`); }
    btn.disabled = false;
  };

  // ---- Список таблиц и схема связей ----
  const tree = (schema) => {
    const group = (type, title) => html`<h2>${title}</h2><ul>${schema.filter((t) => t.type === type).map((t) => html`<li><details><summary><b>${t.name}</b><span class="soft num">${CR.num(t.count)}</span></summary><p class="small soft">${CR.has('db.t.' + t.name) ? CR.t('db.t.' + t.name) : ''}</p><ul>${t.columns.map((c) => html`<li class="${c.pk ? 'pk' : ''}">${c.name}<span class="soft">${c.type.toLowerCase()}</span></li>`)}</ul><button type="button" class="btn line small" data-table="${t.name}">${CR.t('do.show')}</button></details></li>`)}</ul>`;
    CR.put('#tree', html`${group('table', CR.t('db.tables'))}${group('view', CR.t('db.views'))}`);
  };
  const PLACE = { categories: [0, 0], brands: [0, 150], specs: [0, 330], products: [232, 40], product_specs: [232, 270], match_words: [232, 440], offers: [464, 40], shops: [464, 430], price_points: [706, 0], events: [706, 230], runs: [938, 60], run_errors: [706, 440], rates: [938, 320] };
  const diagram = (schema) => {
    const W = 168, ROW = 19, HEAD = 30, tables = schema.filter((t) => PLACE[t.name]), box = {};
    tables.forEach((t) => { const [x, y] = PLACE[t.name]; box[t.name] = { x, y, h: HEAD + t.columns.length * ROW + 8, t }; });
    const lines = [];
    tables.forEach((t) => t.links.forEach((l) => {
      const a = box[t.name], b = box[l.table];
      if (!b) return;
      const y1 = a.y + HEAD + t.columns.findIndex((c) => c.name === l.from) * ROW + 10, y2 = b.y + 15;
      const right = b.x > a.x, x1 = right ? a.x + W : a.x, x2 = b.x === a.x ? b.x : right ? b.x : b.x + W, mid = b.x === a.x ? a.x - 20 : (x1 + x2) / 2 + (lines.length % 3 - 1) * 8;
      lines.push('<path d="M' + (b.x === a.x ? a.x : x1) + ' ' + y1 + 'H' + mid + 'V' + y2 + 'H' + x2 + '"/><circle cx="' + x2 + '" cy="' + y2 + '" r="3.500"/>');
    }));
    const wide = Math.max(...Object.values(box).map((b) => b.x)) + W + 2, high = Math.max(...Object.values(box).map((b) => b.y + b.h)) + 2;
    CR.put('#er', html`<svg class="er" viewBox="-26 -2 ${wide + 28} ${high + 4}" width="${wide + 28}" height="${high + 4}" role="img" aria-label="${CR.t('db.er.h')}"><g class="er-lines">${CR.raw(lines.join(''))}</g>${Object.values(box).map((b) => html`<g><rect x="${b.x}" y="${b.y}" width="${W}" height="${b.h}" rx="3"/><rect class="er-head" x="${b.x}" y="${b.y}" width="${W}" height="${HEAD - 4}" rx="3"/><text class="er-name" x="${b.x + 10}" y="${b.y + 18}">${b.t.name}</text>${b.t.columns.map((c, i) => html`<text class="${c.pk ? 'er-pk' : ''}" x="${b.x + 10}" y="${b.y + HEAD + 13 + i * ROW}">${c.name}</text>`)}</g>`)}</svg>`);
  };

  CR.$('#samples').onchange = (e) => { if (e.target.value) { input.value = SAMPLES[e.target.value]; run(); } };
  CR.$('#recent').onchange = async (e) => { const q = ((await S.meta('sql')) || [])[+e.target.value]; if (e.target.value !== '' && q) { input.value = q; run(); } };
  CR.on('#tree', 'click', '[data-table]', (b) => { input.value = 'SELECT *\nFROM ' + b.dataset.table + '\nLIMIT 100;'; run(); input.scrollIntoView({ block: 'center' }); });
  CR.$('#run').onclick = run;
  input.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    if (e.key === 'Tab' && !e.shiftKey && input.selectionStart !== input.selectionEnd) { e.preventDefault(); input.setRangeText('  ', input.selectionStart, input.selectionStart, 'end'); }
  });
  CR.on('#out', 'click', '[data-csv]', (b) => { const r = last.results[+b.dataset.csv]; CR.download('cenaradar-query.csv', CR.csv(r.columns, r.rows), 'text/csv;charset=utf-8'); });
  CR.on('#out', 'change', '[data-bars]', (i) => { bars = i.checked; show(); });
  CR.$('#share').onclick = () => CR.share(CR.t('db.title'), CR.absolute(CR.link('database.html', { q: input.value.trim() })));

  input.value = CR.query().q || SAMPLES.spread;
  recent();
  if (!/^https?:$/.test(location.protocol)) { CR.put(out, html`<p class="note warn">${CR.icon('info')}<span>${CR.t('db.file')}</span></p>`); return; }
  CR.put(out, html`<p class="soft">${CR.t('db.loading')}</p>`);
  start().then((r) => {
    CR.$('#download span').textContent = CR.t('db.download', { v: fmtSize(r.size) });
    tree(r.schema); diagram(r.schema);
    CR.$('#run').disabled = false; run();
  }).catch((e) => CR.put(out, html`<p class="note warn" role="alert">${CR.icon('warn')}<span>${CR.t('db.fail', { v: e.message })}</span></p>`));
});
