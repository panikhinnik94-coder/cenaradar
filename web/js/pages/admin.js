/* Админ-панель без своего сервера: каталог, запуски и заявки живут в GitHub, панель обращается к его API. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store, REPO = D.raw.repo, API = 'https://api.github.com', FILE = 'config/catalog.json';
  const TABS = ['state', 'catalog', 'requests', 'alerts'];
  let token = '', user = null, tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'state';
  let saved = null, sha = null, draft = null, conflict = false;                       // каталог в GitHub и каталог с правками
  try { token = sessionStorage.getItem('cr:token') || ''; } catch (e) { /* токен введут заново */ }

  const gh = async (path, method, body) => {
    const r = await fetch(API + path, { method: method || 'GET', cache: 'no-store', headers: Object.assign({ Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 204) return null;
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.message || r.status); e.status = r.status; e.limit = r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0'; throw e; }
    return data;
  };
  const repo = (path, method, body) => gh('/repos/' + REPO + path, method, body);
  const explain = (e) => (e.limit ? CR.t('adm.limit') : CR.t('adm.fail', { v: e.message }));
  const complain = (e) => { console.error(e); CR.toast(explain(e)); };
  const decode = (b) => new TextDecoder().decode(CR.unb64(b.replace(/\s/g, '')));
  const encode = (text) => CR.b64(new TextEncoder().encode(text));
  const readFile = async (path) => { const f = await repo('/contents/' + path + '?ref=main'); return { sha: f.sha, text: decode(f.content) }; };
  const writeFile = (path, text, message, was) => repo('/contents/' + path, 'PUT', { message, content: encode(text), sha: was, branch: 'main' });

  // ---- Вход ----
  const login = () => {
    if (user) {
      CR.put('#login', html`<h2>${CR.t('adm.login.h')}</h2><p class="state ok">${CR.t('adm.login.ok', { name: user })}</p><p style="margin-top:12px"><button type="button" class="btn line small" id="logout">${CR.icon('exit')}${CR.t('adm.logout')}</button></p>`);
      CR.$('#logout').onclick = () => { token = ''; user = null; try { sessionStorage.removeItem('cr:token'); } catch (e) { /* уже забыт */ } login(); show(); };
      return;
    }
    CR.put('#login', html`<h2>${CR.t('adm.login.h')}</h2><form class="stack"><p class="small">${CR.t('adm.login.text', { repo: REPO })}</p><label class="field"><span>${CR.t('adm.login.token')}</span><input type="password" id="token" autocomplete="off" spellcheck="false" required></label><p class="wrong" role="alert"></p><button class="btn">${CR.t('adm.login.do')}</button><p class="hint">${CR.t('adm.login.keep')}</p>
      <details><summary class="small">${CR.t('adm.login.how')}</summary><ol class="how small"><li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">${CR.t('adm.login.how.1')}</a></li><li>${CR.t('adm.login.how.2', { repo: REPO })}</li><li>${CR.t('adm.login.how.3')}</li></ol></details></form>`);
    CR.$('#login form').onsubmit = (e) => {
      e.preventDefault();
      token = CR.$('#token').value.trim();
      CR.busy(CR.$('#login .btn'), async () => { const wrong = await enter(); if (wrong) { token = ''; CR.$('#login .wrong').textContent = wrong; } });
    };
  };
  const enter = async () => {
    try {
      const me = await gh('/user'), r = await repo('');
      if (!r.permissions || !r.permissions.push) return CR.t('adm.login.nopush', { repo: REPO });
      user = me.login;
    } catch (e) { return e.status === 401 || e.status === 404 ? CR.t('adm.login.bad') : explain(e); }
    try { sessionStorage.setItem('cr:token', token); } catch (e) { /* токен останется только в памяти страницы */ }
    login(); show();
    return '';
  };

  const health = () => {
    const all = D.raw.offers.filter((o) => D.shop[o.shop].status === 'active'), last = D.raw.runs[0];
    CR.put('#health', html`<h2>${CR.t('adm.health.h')}</h2><dl class="kv"><dt>${CR.t('adm.health.last')}</dt><dd>${CR.date(D.now, 'time')}</dd><dt>${CR.t('adm.health.offers')}</dt><dd>${CR.t('s.of', { a: all.filter((o) => o.fresh).length, b: all.length })}</dd><dt>${CR.t('adm.health.failed')}</dt><dd>${last ? last.failed : 0}</dd><dt>${CR.t('adm.health.jumps')}</dt><dd>${all.filter((o) => o.status === 'suspect').length}</dd><dt>${CR.t('adm.health.stale')}</dt><dd>${all.filter((o) => o.ok && !o.fresh).length}</dd></dl>`);
  };

  // ---- Состояние и запуски ----
  const start = async (file, inputs, btn) => {
    if (!user) { CR.toast(CR.t('adm.need')); CR.$('#token').focus(); return; }
    await CR.busy(btn, async () => { try { await repo('/actions/workflows/' + file + '/dispatches', 'POST', { ref: 'main', inputs }); CR.toast(CR.t('adm.started')); setTimeout(runs, 5000); } catch (e) { complain(e); } });
  };
  const runs = async () => {
    const box = CR.$('#runs');
    if (!box) return;
    try {
      const list = (await repo('/actions/runs?branch=main&per_page=12')).workflow_runs;
      CR.put(box, list.length ? html`<ul class="rows sheet">${list.map((r) => { const st = r.status === 'completed' ? r.conclusion : r.status === 'in_progress' ? 'in_progress' : 'queued', min = Math.max(1, Math.round((Date.parse(r.updated_at) - Date.parse(r.run_started_at)) / 60000)); return html`<li><div><a href="${r.html_url}" target="_blank" rel="noopener">${r.name}</a><span class="small soft own">${CR.ago(Date.parse(r.run_started_at))}${CR.has('adm.run.' + r.event) ? ', ' + CR.t('adm.run.' + r.event) : ''}${r.status === 'completed' ? ', ' + CR.t('adm.run.took', { v: min }) : ''}</span></div><span class="state ${st === 'success' ? 'ok' : st === 'failure' ? 'bad' : 'warn'}">${CR.has('adm.run.' + st) ? CR.t('adm.run.' + st) : st}</span></li>`; })}</ul>` : CR.empty(CR.t('adm.runs.none')));
      if (list.some((r) => r.status !== 'completed') && user) setTimeout(() => { if (CR.$('#runs') === box) runs(); }, 20000);
    } catch (e) { CR.put(box, html`<p class="note warn">${CR.icon('warn')}<span>${explain(e)}</span></p>`); }
  };
  const state = () => {
    const shops = D.shops.filter((s) => s.status === 'active'), act = (id, title, text, extra) => html`<li><div><h3>${title}</h3><p class="small soft">${text}</p>${extra || ''}</div><button type="button" class="btn line small" id="${id}">${CR.icon('play')}${CR.t('adm.do.h')}</button></li>`;
    CR.put('#panel', html`<h2 class="sr">${CR.t('adm.do.h')}</h2><ul class="rows sheet acts">${act('do-collect', CR.t('adm.do.collect'), CR.t('adm.do.collect.text'), html`<label class="field small-field"><span class="sr">${CR.t('f.shop')}</span><select id="which">${CR.options([['', CR.t('adm.do.all')]].concat(shops.map((s) => [s.id, s.name])), '')}</select></label>`)}${act('do-build', CR.t('adm.do.build'), CR.t('adm.do.build.text'))}${act('do-find', CR.t('adm.do.find'), CR.t('adm.do.find.text'))}${act('do-probe', CR.t('adm.do.probe'), CR.t('adm.do.probe.text'), html`<label class="field small-field"><span class="sr">${CR.t('adm.do.probe.url')}</span><input id="probe-url" type="url" placeholder="https://"></label>`)}</ul>
      <h2 class="panel-title">${CR.t('adm.runs.h')}</h2><div id="runs"><p class="soft">...</p></div>`);
    CR.$('#do-collect').onclick = (e) => start('collect.yml', { shop: CR.$('#which').value }, e.currentTarget);
    CR.$('#do-build').onclick = (e) => start('site.yml', undefined, e.currentTarget);
    CR.$('#do-find').onclick = (e) => start('discover.yml', undefined, e.currentTarget);
    CR.$('#do-probe').onclick = (e) => { const u = CR.$('#probe-url'); if (!/^https:\/\/[^\s]+$/.test(u.value)) { u.setAttribute('aria-invalid', 'true'); u.focus(); return; } start('probe.yml', { url: u.value }, e.currentTarget); };
    runs();
  };

  // ---- Каталог ----
  const loadCatalog = async (keep) => {
    const f = await readFile(FILE), fresh = JSON.parse(f.text), old = keep ? { saved, draft } : null;
    saved = fresh; sha = f.sha; draft = JSON.parse(f.text); conflict = false;
    const mine = old || await S.meta('draft').then((d) => (d && d.catalog ? { saved: d.base, draft: d.catalog } : null)).catch(() => null);
    if (!mine) return;                                                   // свои правки накладываются на свежую версию
    const diff = CR.catalogDiff(mine.saved, mine.draft), by = Object.fromEntries(mine.draft.products.map((p) => [p.id, p]));
    draft.products = draft.products.filter((p) => !diff.removed.includes(p.id)).map((p) => (diff.changed.includes(p.id) ? by[p.id] : p));
    diff.added.forEach((id) => { if (!draft.products.some((p) => p.id === id)) draft.products.push(by[id]); });
  };
  const keepDraft = () => { const d = CR.catalogDiff(saved, draft); return S.setMeta('draft', d.added.length + d.changed.length + d.removed.length ? { base: saved, catalog: draft } : null); };
  const errorText = (e) => e.id + ': ' + CR.t('adm.e.' + e.code, { v: e.code === 'spec' || e.code === 'number' ? (D.spec[e.value] ? CR.name(D.spec[e.value]) : e.value) : e.value });
  let find = '';
  const catalog = async () => {
    if (!saved) {
      CR.put('#panel', html`<p class="soft">...</p>`);
      try { await loadCatalog(); } catch (e) { CR.put('#panel', html`<p class="note warn">${CR.icon('warn')}<span>${explain(e)}</span></p>`); return; }
      if (tab !== 'catalog') return;
    }
    const d = CR.catalogDiff(saved, draft), n = d.added.length + d.changed.length + d.removed.length, q = find.toLowerCase();
    const cats = Object.fromEntries(draft.categories.map((c) => [c.id, CR.name(c)])), rows = draft.products.filter((p) => !q || (p.title + ' ' + p.id + ' ' + p.brand).toLowerCase().includes(q));
    CR.put('#panel', html`${n ? html`<div class="note tag">${CR.icon('edit')}<div>${conflict ? CR.t('adm.cat.conflict') : CR.t('adm.cat.draft', { a: d.added.length, b: d.changed.length, c: d.removed.length })}<div class="row">${conflict ? html`<button type="button" class="btn small" id="reload">${CR.t('adm.cat.reload')}</button>` : html`<button type="button" class="btn small" id="save">${CR.t('adm.cat.save')}</button>`}<button type="button" class="btn line small" id="drop">${CR.t('adm.cat.drop')}</button></div></div></div>` : ''}
      <div class="row admin-bar"><label class="cat-search"><span class="sr">${CR.t('adm.cat.find')}</span><input type="search" id="find-model" placeholder="${CR.t('adm.cat.find')}" value="${find}"></label><button type="button" class="btn line" id="add-model">${CR.icon('plus')}${CR.t('adm.cat.add')}</button></div>
      <div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.product')}</th><th>${CR.t('adm.p.category')}</th><th class="r">${CR.t('adm.cat.links')}</th><th></th></tr></thead><tbody>${rows.map((p) => html`<tr><td><button type="button" class="linkish" data-edit="${p.id}">${p.title}</button>${d.added.includes(p.id) || d.changed.includes(p.id) ? html` <span class="mark small">${CR.t(d.added.includes(p.id) ? 'changes.kind.new' : 'src.runs.changed')}</span>` : ''}<span class="small soft own">${p.id}</span></td><td>${cats[p.category] || p.category}</td><td class="r">${Object.keys(p.urls).length}</td><td class="r"><button type="button" class="iconbtn" data-drop="${p.id}" aria-label="${CR.t('do.delete')}: ${p.title}">${CR.icon('trash')}</button></td></tr>`)}</tbody></table></div></div>`);
    CR.$('#find-model').oninput = CR.debounce((e) => { find = e.target.value.trim(); catalog(); }, 200);
    CR.$('#add-model').onclick = () => editor(null);
    const on = (id, fn) => { if (CR.$(id)) CR.$(id).onclick = fn; };
    on('#reload', async (e) => CR.busy(e.currentTarget, async () => { try { await loadCatalog(true); await keepDraft(); catalog(); } catch (err) { complain(err); } }));
    on('#drop', async () => { draft = JSON.parse(JSON.stringify(saved)); conflict = false; await S.setMeta('draft', null); catalog(); });
    on('#save', (e) => save(e.currentTarget, d));
  };
  const save = async (btn, d) => {
    if (!user) { CR.toast(CR.t('adm.need')); CR.$('#token').focus(); return; }
    const errors = CR.validateCatalog(draft, D.shops);
    if (errors.length) { CR.dialog(CR.t('adm.tab.catalog'), html`<ul class="marks">${errors.slice(0, 20).map((e) => html`<li>${errorText(e)}</li>`)}</ul>`); return; }
    const title = (id) => (draft.products.find((p) => p.id === id) || saved.products.find((p) => p.id === id)).title, names = d.added.concat(d.changed, d.removed).map(title);
    await CR.busy(btn, async () => {
      try {
        const r = await writeFile(FILE, CR.catalogText(draft), CR.t('adm.cat.message', { v: names.slice(0, 3).join('; ') + (names.length > 3 ? ' +' + (names.length - 3) : '') }), sha);
        sha = r.content.sha; saved = JSON.parse(JSON.stringify(draft)); await S.setMeta('draft', null); CR.toast(CR.t('adm.cat.saved')); catalog();
      } catch (e) { if (e.status === 409 || e.status === 422) { conflict = true; catalog(); } else complain(e); }
    });
  };

  const editor = (p, given) => {
    const fresh = !p, m = JSON.parse(JSON.stringify(p || Object.assign({ id: '', title: '', brand: '', category: draft.categories[0].id, match: [], exclude: [], specs: {}, urls: {} }, given)));
    const shops = D.shops.filter((s) => s.status !== 'unsupported'), brands = CR.uniq(draft.products.map((x) => x.brand)).sort();
    if (fresh && m.title) { m.brand = m.brand || brands.find((b) => m.title.toLowerCase().includes(b.toLowerCase())) || ''; m.match = CR.guessMatch(m.title, m.brand); m.id = CR.guessId(m.title, draft.products.map((x) => x.id)); }
    CR.dialog(CR.t(fresh ? 'adm.p.new' : 'adm.p.edit'), html`<form class="stack-lg" novalidate><label class="field"><span>${CR.t('adm.p.title')}</span><input name="title" value="${m.title}" autofocus></label>
      <div class="pair"><label class="field"><span>${CR.t('adm.p.brand')}</span><input name="brand" list="brands" value="${m.brand}"></label><datalist id="brands">${brands.map((b) => html`<option value="${b}"></option>`)}</datalist><label class="field"><span>${CR.t('adm.p.category')}</span><select name="category">${CR.options(draft.categories.map((c) => [c.id, CR.name(c)]), m.category)}</select></label></div>
      <label class="field"><span>${CR.t('adm.p.id')}</span><input name="id" value="${m.id}"${fresh ? '' : CR.raw(' readonly')}><span class="hint">${CR.t('adm.p.id.hint')}</span></label>
      <label class="field"><span>${CR.t('adm.p.match')}</span><input name="match" value="${m.match.join(' ')}"><span class="hint">${CR.t('adm.p.match.hint')}</span></label>
      <label class="field"><span>${CR.t('adm.p.exclude')}</span><input name="exclude" value="${m.exclude.join(' ')}"><span class="hint">${CR.t('adm.p.exclude.hint')}</span></label>
      <fieldset class="stack"><legend>${CR.t('adm.p.urls')}</legend>${shops.map((s) => html`<label class="line-field"><span>${s.name}</span><input type="url" data-url="${s.id}" value="${m.urls[s.id] || ''}" placeholder="${s.site}/..."></label>`)}</fieldset>
      <fieldset class="stack"><legend>${CR.t('adm.p.specs')}</legend>${draft.specs.map((s) => html`<label class="line-field"><span>${CR.name(s)}${s.unit ? html`<span class="soft">, ${CR.t('unit.' + s.unit, { v: '' }).trim()}</span>` : ''}</span><input data-spec="${s.id}" value="${m.specs[s.id] === undefined ? '' : m.specs[s.id]}"></label>`)}</fieldset>
      <ul class="wrong marks" role="alert"></ul><div class="dlg-foot"><button class="btn">${CR.t('adm.p.apply')}</button></div></form>`, (d, close) => {
      const f = CR.$('form', d);
      if (fresh) f.elements.title.onchange = () => { const t = f.elements.title.value; if (!f.elements.match.value) f.elements.match.value = CR.guessMatch(t, f.elements.brand.value).join(' '); if (!f.elements.id.value) f.elements.id.value = CR.guessId(t, draft.products.map((x) => x.id)); };
      f.onsubmit = (e) => {
        e.preventDefault();
        const words = (v) => CR.uniq(v.toLowerCase().split(/[\s,]+/).filter(Boolean)), kinds = Object.fromEntries(draft.specs.map((s) => [s.id, s.kind]));
        const x = { id: f.elements.id.value.trim(), title: f.elements.title.value.trim(), brand: f.elements.brand.value.trim(), category: f.elements.category.value, added: m.added || CR.day(Date.now()), match: words(f.elements.match.value), exclude: words(f.elements.exclude.value), specs: {}, urls: {} };
        CR.$$('[data-url]', d).forEach((i) => { if (i.value.trim()) x.urls[i.dataset.url] = i.value.trim(); });
        CR.$$('[data-spec]', d).forEach((i) => { const v = i.value.trim(); if (v) { const num = Number(v.replace(',', '.')); x.specs[i.dataset.spec] = kinds[i.dataset.spec] === 'text' || isNaN(num) ? v : num; } });
        const others = draft.products.filter((y) => y !== p), errors = CR.validateCatalog(Object.assign({}, draft, { products: others.concat(x) }), D.shops).filter((er) => er.id === x.id || er.id === '?');
        if (errors.length) { CR.put(CR.$('.wrong', d), errors.map((er) => html`<li>${errorText(er)}</li>`)); return; }
        close(x);
      };
    }, { cls: 'wide' }).then(async (x) => { if (!x) return; if (fresh) draft.products.push(x); else draft.products[draft.products.indexOf(p)] = x; await keepDraft(); if (tab !== 'catalog') go('catalog'); else catalog(); });
  };

  // ---- Заявки ----
  const requests = async () => {
    CR.put('#panel', html`<p class="soft">${CR.t('adm.req.text')}</p><div id="requests" style="margin-top:18px"><p class="soft">...</p></div>`);
    try {
      const list = (await repo('/issues?state=open&per_page=50&labels=' + encodeURIComponent('заявка'))).filter((i) => !i.pull_request), box = CR.$('#requests');
      if (!box) return;
      CR.put(box, list.length ? html`<ul class="stack">${list.map((i) => { const r = CR.parseRequest(i.body, D.shops); return html`<li class="sheet"><h3>${r.title || i.title}</h3><p class="small soft">${CR.t('adm.req.from', { name: i.user.login, d: CR.date(Date.parse(i.created_at), 'day') })}</p>${Object.keys(r.urls).length ? html`<ul class="small">${Object.entries(r.urls).map(([s, u]) => html`<li><a href="${u}" target="_blank" rel="noopener nofollow">${D.shop[s].name}</a></li>`)}</ul>` : ''}<div class="row" style="margin-top:12px"><button type="button" class="btn small" data-take="${i.number}">${CR.t('adm.req.add')}</button><a class="btn line small" href="${i.html_url}" target="_blank" rel="noopener">${CR.t('adm.req.open')}</a><button type="button" class="btn bare small" data-close-request="${i.number}">${CR.t('adm.req.close')}</button></div></li>`; })}</ul>` : CR.empty(CR.t('adm.req.none')));
      CR.$$('[data-take]', box).forEach((b) => { b.onclick = async () => { const i = list.find((x) => x.number === +b.dataset.take), r = CR.parseRequest(i.body, D.shops); try { if (!saved) await loadCatalog(); editor(null, { title: r.title || i.title, urls: r.urls }); } catch (e) { complain(e); } }; });
      CR.$$('[data-close-request]', box).forEach((b) => { b.onclick = () => { if (!user) { CR.toast(CR.t('adm.need')); return; } CR.busy(b, async () => { try { await repo('/issues/' + b.dataset.closeRequest, 'PATCH', { state: 'closed' }); CR.toast(CR.t('adm.req.closed')); requests(); } catch (e) { complain(e); } }); }; });
    } catch (e) { CR.put('#requests', html`<p class="note warn">${CR.icon('warn')}<span>${explain(e)}</span></p>`); }
  };

  // ---- Правила уведомлений ----
  const alerts = async () => {
    CR.put('#panel', html`<p class="soft">...</p>`);
    try {
      const f = await readFile('config/alerts.json'), a = JSON.parse(f.text);
      if (tab !== 'alerts') return;
      CR.put('#panel', html`<form class="sheet stack-lg" id="alerts"><p>${CR.t('adm.al.text')}</p><div><label class="check"><input type="checkbox" name="down"${a.kinds.includes('price_down') ? CR.raw(' checked') : ''}>${CR.t('adm.al.down')}</label><label class="check"><input type="checkbox" name="stock"${a.kinds.includes('in_stock') ? CR.raw(' checked') : ''}>${CR.t('adm.al.stock')}</label></div><div class="pair"><label class="field"><span>${CR.t('adm.al.min')}</span><input name="min" inputmode="numeric" value="${a.min_drop}"></label><label class="field"><span>${CR.t('adm.al.pct')}</span><input name="pct" inputmode="decimal" value="${a.min_drop_pct}"></label></div><label class="field"><span>${CR.t('adm.al.only')}</span><input name="only" value="${a.products.join(' ')}"><span class="hint">${CR.t('adm.al.only.hint')}</span></label><div><button class="btn">${CR.t('adm.cat.save')}</button></div><p class="hint">${CR.t('adm.al.how')} <a href="https://github.com/${REPO}/settings/secrets/actions" target="_blank" rel="noopener">${CR.t('adm.al.secrets')}</a></p></form>`);
      CR.$('#alerts').onsubmit = (e) => {
        e.preventDefault();
        if (!user) { CR.toast(CR.t('adm.need')); CR.$('#token').focus(); return; }
        const x = e.target.elements, rules = { kinds: [x.down.checked && 'price_down', x.stock.checked && 'in_stock'].filter(Boolean), min_drop: Math.max(0, parseInt(x.min.value.replace(/\D/g, ''), 10) || 0), min_drop_pct: Math.max(0, parseFloat(x.pct.value.replace(',', '.')) || 0), products: x.only.value.split(/[\s,]+/).filter((id) => D.product[id]) };
        CR.busy(CR.$('#alerts .btn'), async () => { try { await writeFile('config/alerts.json', JSON.stringify(rules, null, 2) + '\n', CR.t('adm.tab.alerts'), f.sha); CR.toast(CR.t('adm.al.saved')); alerts(); } catch (err) { complain(err); } });
      };
    } catch (e) { CR.put('#panel', html`<p class="note warn">${CR.icon('warn')}<span>${explain(e)}</span></p>`); }
  };

  const show = () => {
    CR.put('#tabs', TABS.map((t) => html`<button type="button" role="tab" id="tab-${t}" data-tab="${t}" aria-selected="${t === tab ? 'true' : 'false'}" aria-controls="panel" tabindex="${t === tab ? 0 : -1}">${CR.t('adm.tab.' + t)}</button>`));
    CR.$('#panel').setAttribute('aria-labelledby', 'tab-' + tab);
    ({ state, catalog, requests, alerts })[tab]();
  };
  const go = (t) => { tab = t; history.replaceState(null, '', '#' + t); show(); };
  CR.on('#tabs', 'click', '[data-tab]', (b) => go(b.dataset.tab));
  CR.$('#tabs').addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; go(TABS[(TABS.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]); CR.$('#tab-' + tab).focus(); });
  CR.on('#panel', 'click', '[data-edit]', (b) => editor(draft.products.find((p) => p.id === b.dataset.edit)));
  CR.on('#panel', 'click', '[data-drop]', async (b) => { const i = draft.products.findIndex((p) => p.id === b.dataset.drop), p = draft.products[i]; draft.products.splice(i, 1); await keepDraft(); catalog(); CR.toast(CR.t('adm.cat.gone'), { text: CR.t('do.undo'), fn: async () => { draft.products.splice(i, 0, p); await keepDraft(); if (tab === 'catalog') catalog(); } }); });
  login(); health(); show();
  if (token) enter();
});
