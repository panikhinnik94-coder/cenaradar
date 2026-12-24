/* Отслеживаемые товары, избранное, уведомления и установка приложения. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store;
  const priceOf = (text) => parseInt(String(text).replace(/\D/g, ''), 10) || 0;

  const list = () => {
    const rows = Object.entries(S.data.watch).filter(([id]) => D.product[id]).map(([id, w]) => ({ id, w, s: D.sum[id], st: CR.watchStatus(w.target, D.sum[id]) }))
      .sort((a, b) => (b.st.state === 'hit') - (a.st.state === 'hit') || (a.st.pct || 0) - (b.st.pct || 0));
    CR.put('#list', !rows.length ? CR.empty(CR.t('w.none')) : rows.map(({ id, w, s, st }) => {
      const series = CR.bestSeries(D, id), top = Math.max(w.target, ...series.map((x) => x.price)), low = Math.min(w.target, ...series.map((x) => x.price)), at = (v) => (top === low ? 50 : 3 + (v - low) / (top - low) * 94);
      return html`<article class="watch ${st.state}"><div class="watch-name"><h2><a href="${CR.productUrl(id)}">${CR.title(D.product[id])}</a></h2><p class="${st.state === 'hit' ? 'mark-line' : 'soft'}">${s.soldOut ? CR.t('w.out') : st.state === 'hit' ? (st.below ? CR.t('w.hit', { v: CR.money(st.below) }) : CR.t('w.hit.exact')) : st.state === 'wait' ? CR.t('w.wait', { v: CR.money(st.left) }) : ''}</p></div>
        <dl><div><dt>${CR.t('w.now')}</dt><dd class="price">${s.best ? CR.price(s.best.price) : ''}</dd><dd class="small soft">${CR.whereBest(D, s)}</dd></div><div><dt>${CR.t('w.target')}</dt><dd class="price">${CR.price(w.target)}</dd><dd class="small"><label class="check"><input type="checkbox" data-any="${id}" data-key="any-${id}"${w.any ? CR.raw(' checked') : ''}>${CR.t('w.any')}</label></dd></div></dl>
        <div class="ruler" aria-hidden="true">${s.best ? html`<i class="best" style="left:${at(s.best.price)}%"></i>` : ''}<i class="goal" style="left:${at(w.target)}%"></i></div>
        <div class="row"><button type="button" class="btn line small" data-edit="${id}">${CR.icon('edit')}${CR.t('w.edit')}</button><button type="button" class="btn bare small" data-del="${id}">${CR.icon('trash')}${CR.t('watch.stop')}</button>${s.best && st.state === 'hit' ? html`<a class="btn small push" href="${s.best.url}" target="_blank" rel="noopener nofollow">${CR.t('product.goto', { shop: CR.inShop(D, s.best.shop) })}</a>` : ''}</div></article>`;
    }));
    const favs = Object.entries(S.data.favorites).sort((a, b) => b[1] - a[1]).map(([id]) => D.product[id]).filter(Boolean);
    CR.put('#fav-list', favs.length ? CR.shelf(D, favs) : CR.empty(CR.t('w.fav.none')));
  };
  const inbox = () => {
    const all = S.data.inbox;
    CR.put('#inbox', html`<h2>${CR.t('w.inbox.h')}</h2>${all.length ? html`<ul class="inbox">${all.slice(0, 30).map((m) => html`<li class="${m.read ? '' : 'unread'}"><a href="${CR.productUrl(m.product)}">${CR.alertText(D, m)}</a><span class="small soft">${CR.ago(m.at)}</span></li>`)}</ul><div class="row"><button type="button" class="btn line small" data-read>${CR.t('w.inbox.read')}</button><button type="button" class="btn bare small" data-clear>${CR.t('w.inbox.clear')}</button></div>` : html`<p class="soft">${CR.t('w.inbox.none')}</p>`}`);
  };

  // ---- Уведомления браузера ----
  const background = async (on) => {
    const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
    if (!reg || !('periodicSync' in reg)) return false;
    try {
      if (on) await reg.periodicSync.register('prices', { minInterval: 6 * 3600000 }); else await reg.periodicSync.unregister('prices');
      return on;
    } catch (e) { return false; }                      // браузер разрешает это только установленному приложению
  };
  const show = async (body) => {
    const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration(), opt = { body, icon: CR.base + 'assets/img/icon-192.png' };
    if (reg) reg.showNotification(CR.t('brand.name'), opt); else new Notification(CR.t('brand.name'), opt);
  };
  const notify = async () => {
    const can = 'Notification' in window, on = can && S.data.settings.notify && Notification.permission === 'granted';
    const back = on && await background(true);
    CR.put('#notify', html`<h2>${CR.t('w.notify.h')}</h2><div class="stack"><p>${CR.t(!can ? 'w.notify.none' : Notification.permission === 'denied' ? 'w.notify.denied' : 'w.notify.text')}</p>${on ? html`<p class="state ok">${CR.t('w.notify.isOn')}</p>${back ? html`<p class="hint">${CR.t('w.notify.background')}</p>` : ''}` : ''}${can && Notification.permission !== 'denied' ? html`<div class="row"><button type="button" class="btn small ${on ? 'line' : ''}" data-notify="${on ? 0 : 1}">${CR.t(on ? 'w.notify.off' : 'w.notify.on')}</button>${on ? html`<button type="button" class="btn bare small" data-test>${CR.t('w.notify.test')}</button>` : ''}</div>` : ''}<p><a href="${CR.base}feed.xml">${CR.t('w.telegram')}</a></p></div>`);
  };
  const install = () => {
    const standalone = matchMedia('(display-mode: standalone)').matches;
    CR.$('#install').hidden = standalone;
    CR.put('#install', html`<h2>${CR.t('w.install.h')}</h2><div class="stack"><p>${CR.t('w.install.text')}</p>${CR.installPrompt ? html`<button type="button" class="btn small" data-install>${CR.icon('load')}${CR.t('w.install.do')}</button>` : html`<p class="hint">${CR.t('w.install.manual')}</p>`}</div>`);
  };

  // ---- Добавление ----
  CR.put('#models', D.products.map((p) => html`<option value="${CR.title(p)}"></option>`));
  const byTitle = (t) => D.products.find((p) => CR.title(p).toLowerCase() === t.trim().toLowerCase()) || (t.trim() && (CR.search(D, t)[0] || {}).p);
  CR.$('#add-model').addEventListener('change', (e) => {
    const p = byTitle(e.target.value);
    if (!p) return;
    e.target.value = CR.title(p);
    const b = D.sum[p.id].best;
    if (b) CR.$('#add-price').placeholder = CR.num(Math.floor(b.price * 0.95 / 1000) * 1000);
  });
  CR.$('#add').onsubmit = (e) => {
    e.preventDefault();
    const model = CR.$('#add-model'), field = CR.$('#add-price'), p = byTitle(model.value), v = priceOf(field.value || field.placeholder), wrong = CR.$('#add-wrong');
    model.toggleAttribute('aria-invalid', !p); wrong.textContent = '';
    if (!p) { wrong.textContent = CR.t('w.add.wrong'); model.focus(); return; }
    if (!v) { wrong.textContent = CR.t('watch.wrong', { v: CR.num(100000) }); field.focus(); return; }
    if (S.update((d) => { d.watch[p.id] = { target: v, any: true, at: Date.now() }; }, 'watch')) { CR.toast(CR.t('watch.saved', { v: CR.num(v) + '\u00a0₸' })); e.target.reset(); field.placeholder = ''; }
  };
  CR.on('#list', 'change', '[data-any]', (i) => S.update((d) => { d.watch[i.dataset.any].any = i.checked; }, 'watch'));
  CR.on('#list', 'click', '[data-del]', (b) => {
    const id = b.dataset.del, old = S.data.watch[id];
    if (S.update((d) => { delete d.watch[id]; }, 'watch')) CR.toast(CR.t('watch.removed'), { text: CR.t('do.undo'), fn: () => S.update((d) => { d.watch[id] = old; }, 'watch') });
  });
  CR.on('#list', 'click', '[data-edit]', (b) => {
    const id = b.dataset.edit;
    CR.dialog(CR.t('w.edit'), html`<form class="stack"><p>${CR.title(D.product[id])}</p><label class="field"><span>${CR.t('watch.target')}</span><input inputmode="numeric" autofocus required value="${CR.num(S.data.watch[id].target)}"></label><p class="wrong" role="alert"></p><div class="dlg-foot"><button class="btn">${CR.t('do.save')}</button></div></form>`, (d, close) => {
      CR.$('form', d).onsubmit = (e) => { e.preventDefault(); const v = priceOf(CR.$('input', d).value); if (v) close(v); else CR.$('.wrong', d).textContent = CR.t('watch.wrong', { v: CR.num(100000) }); };
    }).then((v) => { if (v) S.update((d) => { d.watch[id].target = v; d.watch[id].at = Date.now(); }, 'watch'); });
  });
  CR.on('#inbox', 'click', '[data-read]', () => S.update((d) => { d.inbox.forEach((m) => { m.read = true; }); }, 'inbox'));
  CR.on('#inbox', 'click', '[data-clear]', () => S.update((d) => { d.inbox = []; }, 'inbox'));
  CR.on('#notify', 'click', '[data-notify]', async (b) => {
    const on = b.dataset.notify === '1';
    if (on && await Notification.requestPermission() !== 'granted') { notify(); return; }
    S.update((d) => { d.settings.notify = on; }, 'settings');
    if (!on) await background(false);
  });
  CR.on('#notify', 'click', '[data-test]', () => show(CR.t('w.notify.example')));
  CR.on('#install', 'click', '[data-install]', async () => { CR.installPrompt.prompt(); await CR.installPrompt.userChoice; CR.installPrompt = null; install(); });
  document.addEventListener('cr:install', install);
  const all = () => { list(); inbox(); notify(); };
  S.on((why) => { if (why === 'favorites' || why === 'watch') list(); else if (why === 'inbox') inbox(); else if (why !== 'compare') all(); });
  all(); install();
});
