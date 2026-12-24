/* Личный кабинет: профили, пароль, покупки, настройки, перенос и копия данных. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store;
  const named = (n) => n || CR.t('cabinet.noname');

  const me = () => {
    CR.put('#me', html`<h2>${CR.t('me.h')}</h2><div class="stack-lg"><label class="field"><span>${CR.t('me.name')}</span><input id="name" maxlength="40" autocomplete="nickname" value="${S.name}"${S.locked ? CR.raw(' disabled') : ''}><span class="hint">${CR.t('me.name.hint')}</span></label>
      ${S.canLock ? html`<div class="stack"><h3>${CR.t('me.lock.h')}</h3><p class="small">${CR.t(S.protected ? 'me.lock.on' : 'me.lock.off')}</p>${S.protected ? html`<p class="hint">${CR.t('me.lock.background')}</p>` : ''}<div class="row">${S.locked ? html`<button type="button" class="btn small" data-unlock>${CR.t('banner.unlock')}</button>` : S.protected ? html`<button type="button" class="btn small" data-lock>${CR.icon('lock')}${CR.t('me.lock.now')}</button><button type="button" class="btn line small" data-password>${CR.t('me.lock.change')}</button><button type="button" class="btn bare small" data-open-up>${CR.t('me.lock.remove')}</button>` : html`<button type="button" class="btn line small" data-password>${CR.icon('lock')}${CR.t('me.lock.set')}</button>`}</div></div>` : ''}</div>`);
    CR.$('#name').onchange = (e) => { S.rename(e.target.value.trim()); CR.toast(CR.t('me.saved')); };
  };
  const profiles = () => {
    CR.put('#profiles', html`<h2>${CR.t('me.all.h')}</h2><p class="small soft">${CR.t('me.all.text')}</p><ul class="rows">${S.records.slice().sort((a, b) => a.created - b.created).map((r) => html`<li><div><b>${named(r.id === S.id ? S.name : r.name)}</b><span class="small soft own">${[r.id === S.id ? CR.t('me.current') : CR.ago(r.updated), r.box ? CR.t('me.locked') : ''].filter(Boolean).join(', ')}</span></div>${r.id === S.id ? '' : html`<button type="button" class="btn line small" data-switch="${r.id}">${CR.t('me.switch')}</button>`}<button type="button" class="iconbtn" data-remove="${r.id}" aria-label="${CR.t('do.delete')}: ${named(r.name)}">${CR.icon('trash')}</button></li>`)}</ul><button type="button" class="btn line small" data-new>${CR.icon('plus')}${CR.t('me.new')}</button>`);
  };
  const settings = () => {
    const rates = D.raw.rates, theme = CR.themeChoice();
    CR.put('#settings', html`<h2>${CR.t('set.h')}</h2><div class="stack-lg"><label class="field"><span>${CR.t('set.currency')}</span><select id="currency">${CR.options(CR.CURRENCIES.filter((c) => c === 'KZT' || (rates && rates[c])).map((c) => [c, CR.t('cur.' + c)]), S.data.settings.currency)}</select>${rates ? html`<span class="hint">${CR.t('set.currency.hint', { d: CR.date(rates.day, 'day') })}</span>` : ''}</label>
      <label class="field"><span>${CR.t('set.theme')}</span><select id="theme-choice">${CR.options(['auto', 'light', 'dark'].map((t) => [t, CR.t('set.theme.' + t)]), theme)}</select></label></div>`);
    CR.$('#currency').onchange = (e) => { if (S.update((d) => { d.settings.currency = e.target.value; }, 'settings')) S.saved().then(() => location.reload()); };
    CR.$('#theme-choice').onchange = (e) => CR.setTheme(e.target.value);
  };

  const purchases = () => {
    const r = CR.purchaseReport(D, S.data.purchases);
    CR.put('#purchases', html`<h2 class="block-title">${CR.t('buy.h')}</h2>${r.rows.length ? html`<p>${CR.t('buy.sum', { a: CR.money(r.spent), n: r.rows.length })}${r.saved ? ' ' + CR.t('buy.sum.saved', { b: CR.money(r.saved) }) : ''}</p><div class="sheet flush" style="margin-top:16px"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.product')}</th><th>${CR.t('table.date')}</th><th class="r">${CR.t('buy.paid')}</th><th class="r">${CR.t('buy.saved.col')}</th><th class="r">${CR.t('buy.now')}</th><th></th></tr></thead><tbody>${r.rows.map((x) => html`<tr><td>${x.product ? html`<a href="${CR.productUrl(x.b.product)}">${CR.title(x.product)}</a>` : x.b.product}<span class="small soft own">${x.b.shop && D.shop[x.b.shop] ? D.shop[x.b.shop].name : CR.t('buy.other')}</span></td><td>${CR.date(x.b.date, 'day')}</td><td class="r num"><b>${CR.money(x.b.price)}</b></td><td class="r num">${x.saved ? CR.money(x.saved) : ''}</td><td class="r num">${x.now ? CR.money(x.now) : ''}${x.fell ? html`<span class="small soft own">${CR.t('buy.fell', { v: CR.money(x.fell) })}</span>` : ''}</td><td><button type="button" class="iconbtn" data-unbuy="${x.b.id}" aria-label="${CR.t('do.delete')}">${CR.icon('trash')}</button></td></tr>`)}</tbody></table></div></div>` : CR.empty(CR.t('buy.none'), html`<a class="btn line" href="${CR.link('catalog.html')}">${CR.t('b.open')}</a>`)}`);
  };
  const searches = () => CR.put('#searches', html`<h2 class="block-title">${CR.t('find.saved.h')}</h2>${S.data.searches.length ? html`<ul class="rows sheet">${S.data.searches.map((s, i) => html`<li><a href="${CR.link('catalog.html') + s.query}">${s.name}</a><label class="check small"><input type="checkbox" data-tell="${i}" data-key="tell-${i}"${s.notify ? CR.raw(' checked') : ''}>${CR.t('find.saved.tell')}</label><button type="button" class="iconbtn" data-unsearch="${i}" aria-label="${CR.t('do.delete')}: ${s.name}">${CR.icon('trash')}</button></li>`)}</ul>` : CR.empty(CR.t('find.saved.none'))}`);

  // ---- Перенос: профиль сжимается и кладется в часть адреса после #, которую браузер никому не отправляет ----
  const url64 = (bytes) => CR.b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const from64 = (s) => CR.unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
  const squeeze = async (text, Stream) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(Stream)).arrayBuffer());
  const small = () => { const d = S.data; return { n: S.name, w: d.watch, f: d.favorites, c: d.compare, b: d.basket, dl: d.delivery, nt: d.notes, p: d.purchases, s: d.searches.map(({ name, query, notify }) => ({ name, query, notify })) }; };
  const back = (x) => ({ name: x.n || '', data: CR.cleanProfile({ watch: x.w, favorites: x.f, compare: x.c, basket: x.b, delivery: x.dl, notes: x.nt, purchases: x.p, searches: x.s }) });
  const describe = (d) => CR.t('move.sum', { a: Object.keys(d.watch).length, b: Object.keys(d.favorites).length, c: Object.keys(d.basket).length, d: d.purchases.length });
  const move = () => {
    CR.put('#move', html`<h2>${CR.t('move.h')}</h2><div class="stack"><p>${CR.t('move.text')}</p><button type="button" class="btn line small" data-move>${CR.icon('qr')}${CR.t('move.make')}</button></div>`);
    CR.put('#copy', html`<h2>${CR.t('copy.h')}</h2><div class="stack"><p>${CR.t('copy.text')}</p><div class="row"><button type="button" class="btn line small" data-save>${CR.icon('load')}${CR.t('copy.save')}</button><label class="btn line small">${CR.icon('upload')}${CR.t('copy.load')}<input type="file" id="file" accept=".json,application/json" class="sr"></label></div></div>`);
    CR.$('#file').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const raw = JSON.parse(await f.text());
        if (raw.app !== 'cenaradar') throw new Error('другой файл');
        await take({ name: raw.name || '', data: CR.cleanProfile(raw.data) });
      } catch (err) { CR.toast(CR.t('copy.broken')); }
      e.target.value = '';
    };
  };
  const take = async ({ name, data }) => {
    const answer = await CR.dialog(CR.t('move.take.title'), html`<p>${CR.t('move.take.text', { name: named(name), a: describe(data) })}</p><div class="dlg-foot"><button type="button" class="btn line" data-as="new">${CR.t('move.take.new')}</button><button type="button" class="btn" data-as="merge" autofocus>${CR.t('move.take.merge')}</button></div>`, (d, close) => { CR.$$('[data-as]', d).forEach((b) => { b.onclick = () => close(b.dataset.as); }); });
    if (!answer) return;
    if (answer === 'new') { await S.create(name); S.update((d) => Object.assign(d, data), 'switch'); }
    else if (!S.update((d) => Object.assign(d, CR.mergeProfiles(d, data)), 'switch')) return;
    else if (!S.name && name) await S.rename(name);
    CR.toast(CR.t('move.done'));
  };
  const fromLink = async () => {
    const m = location.hash.match(/^#take=(.+)$/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const bytes = from64(m[1].slice(1)), text = m[1][0] === 'z' ? new TextDecoder().decode(await squeeze(bytes, new DecompressionStream('deflate-raw'))) : new TextDecoder().decode(bytes);
      await take(back(JSON.parse(text)));
    } catch (e) { CR.toast(CR.t('move.broken')); }
  };

  const password = () => CR.dialog(CR.t(S.protected ? 'me.lock.change' : 'me.lock.set'), html`<form class="stack"><p>${CR.t('me.lock.on')}</p><label class="field"><span>${CR.t('me.lock.new')}</span><input type="password" id="p1" autocomplete="new-password" autofocus></label><label class="field"><span>${CR.t('me.lock.repeat')}</span><input type="password" id="p2" autocomplete="new-password"></label><p class="wrong" role="alert"></p><div class="dlg-foot"><button class="btn">${CR.t('me.lock.set')}</button></div></form>`, (d, close) => {
    CR.$('form', d).onsubmit = (e) => {
      e.preventDefault();
      const a = CR.$('#p1', d).value, wrong = CR.$('.wrong', d);
      if (a.length < 6) { wrong.textContent = CR.t('me.lock.short'); return; }
      if (a !== CR.$('#p2', d).value) { wrong.textContent = CR.t('me.lock.differ'); return; }
      CR.busy(CR.$('.dlg-foot .btn', d), async () => { await S.setPassword(a); close(true); });
    };
  }).then((ok) => { if (ok) CR.toast(CR.t('me.lock.done')); });

  const on = (sel, fn) => CR.on('main', 'click', sel, fn);
  on('[data-password]', password);
  on('[data-lock]', () => S.lock());
  on('[data-open-up]', async () => { await S.setPassword(''); CR.toast(CR.t('me.lock.removed')); });
  on('[data-switch]', (b) => S.switchTo(b.dataset.switch));
  on('[data-new]', () => CR.dialog(CR.t('me.new'), html`<form class="stack"><label class="field"><span>${CR.t('me.new.name')}</span><input maxlength="40" required autofocus></label><div class="dlg-foot"><button class="btn">${CR.t('do.add')}</button></div></form>`, (d, close) => { CR.$('form', d).onsubmit = (e) => { e.preventDefault(); close(CR.$('input', d).value.trim()); }; }).then((n) => { if (n) S.create(n); }));
  on('[data-remove]', async (b) => { const r = S.records.find((x) => x.id === b.dataset.remove); if (r && await CR.confirm(CR.t('me.delete.title', { name: named(r.name) }), CR.t('me.delete.text'), CR.t('do.delete'), true)) S.remove(r.id); });
  on('[data-unbuy]', (b) => { const old = S.data.purchases; if (S.update((d) => { d.purchases = old.filter((x) => x.id !== b.dataset.unbuy); }, 'purchases')) CR.toast(CR.t('buy.deleted'), { text: CR.t('do.undo'), fn: () => S.update((d) => { d.purchases = old; }, 'purchases') }); });
  CR.on('#searches', 'change', '[data-tell]', (i) => S.update((d) => { const q = d.searches[+i.dataset.tell]; q.notify = i.checked; q.known = i.checked ? CR.searchMatches(D, d, q) : null; }, 'searches'));
  on('[data-unsearch]', (b) => S.update((d) => { d.searches.splice(+b.dataset.unsearch, 1); }, 'searches'));
  on('[data-save]', () => { if (S.locked) { CR.askPassword(); return; } CR.download('cenaradar-' + CR.day(Date.now()) + '.json', JSON.stringify({ app: 'cenaradar', v: 1, name: S.name, saved: new Date().toISOString(), data: S.data }, null, 1), 'application/json'); });
  on('[data-move]', async () => {
    if (S.locked) { CR.askPassword(); return; }
    const text = JSON.stringify(small()), packed = 'CompressionStream' in window ? 'z' + url64(await squeeze(text, new CompressionStream('deflate-raw'))) : 'j' + url64(new TextEncoder().encode(text));
    const url = CR.absolute(CR.link('cabinet.html')) + '#take=' + packed;
    CR.dialog(CR.t('move.h'), html`${url.length <= 2300 ? html`<div class="qr">${CR.raw(CR.qrSvg(url, CR.t('move.h')))}</div>` : html`<p>${CR.t('move.big')}</p>`}<p class="hint">${CR.t('move.text')}</p><label class="field"><span>${CR.t('share.link')}</span><input readonly value="${url}"></label><div class="dlg-foot"><button type="button" class="btn" data-copy>${CR.icon('copy')}${CR.t('do.copy')}</button></div>`, (d) => { CR.$('[data-copy]', d).onclick = () => CR.copy(url); });
  });
  const all = () => { me(); profiles(); settings(); purchases(); searches(); };
  S.on((why) => { if (why === 'purchases') purchases(); else if (why === 'searches') searches(); else if (['name', 'password', 'list', 'switch', 'unlock', 'lock', 'sync'].includes(why)) all(); });
  all(); move(); fromLink();
});
