/* Запуск страницы: данные, меню, тема, поиск, счетчики, уведомления и установка как приложения. */
(function () {
  'use strict';
  const CR = window.CR, html = CR.html, S = CR.store, doc = document.documentElement;
  const pages = [];
  /** Страница передает функцию, которая получит данные D, когда все готово. */
  CR.page = (fn) => { pages.push(fn); if (CR.D) run(fn); };
  const run = (fn) => { try { fn(CR.D); } catch (e) { fail(e); } };
  const fail = (e) => {
    console.error(e);
    const b = CR.$('#banner');
    if (b && !CR.$('.note.warn[data-error]', b)) b.insertAdjacentHTML('beforeend', String(html`<div class="note warn" data-error role="alert">${CR.icon('warn')}<div>${CR.t('error.page', { v: e.message || e })}</div></div>`));
  };
  window.addEventListener('unhandledrejection', (e) => fail(e.reason || e));

  // ---- Меню ----
  const closeMenus = (except) => CR.$$('[data-menu]').forEach((m) => {
    if (m === except) return;
    CR.$('ul', m).hidden = true; CR.$('button', m).setAttribute('aria-expanded', 'false');
  });
  const menus = () => {
    CR.$$('[data-menu]').forEach((m) => {
      const btn = CR.$('button', m), list = CR.$('ul', m);
      btn.onclick = () => { closeMenus(m); list.hidden = !list.hidden; btn.setAttribute('aria-expanded', !list.hidden); };
      m.addEventListener('keydown', (e) => {
        const items = CR.$$('a,button', list), i = items.indexOf(document.activeElement);
        if (e.key === 'Escape' && !list.hidden) { closeMenus(); btn.focus(); e.stopPropagation(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (list.hidden) btn.click();
          items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
        }
      });
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('[data-menu]')) closeMenus(); });
    const nav = doc.dataset.nav;
    CR.$$('a[data-nav="' + nav + '"]').forEach((a) => a.setAttribute('aria-current', 'page'));
    if (CR.$('#menu-more [aria-current="page"]')) CR.$('.nav-more').classList.add('on');
    // при смене языка остаются выбранные фильтры
    CR.$$('#menu-lang a').forEach((a) => { a.addEventListener('click', () => { a.href = a.getAttribute('href').split('?')[0] + location.search + location.hash; try { localStorage.setItem('cr:lang', a.hreflang); } catch (e) { /* не запомним, и ладно */ } }); });
  };
  const sections = () => {
    const items = CR.$$('.nav>a, #menu-more a').map((a) => ({ href: a.getAttribute('href'), text: a.childNodes[a.childNodes.length > 1 && a.firstElementChild && a.firstElementChild.tagName === 'svg' ? 1 : 0].textContent.trim() }));
    CR.dialog(CR.t('find.sections'), html`<ul class="sections">${items.map((i) => html`<li><a href="${i.href}">${i.text}</a></li>`)}<li><a href="${CR.link('cabinet.html')}">${CR.t('nav.cabinet')}</a></li></ul>`);
  };

  // ---- Тема ----
  CR.setTheme = (theme) => {
    const auto = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    try { if (theme === 'auto') localStorage.removeItem('cr:theme'); else localStorage.setItem('cr:theme', theme); } catch (e) { /* тема не запомнится */ }
    doc.dataset.theme = theme === 'auto' ? auto : theme;
    themeIcon();
  };
  CR.themeChoice = () => { try { return localStorage.getItem('cr:theme') || 'auto'; } catch (e) { return 'auto'; } };
  const themeIcon = () => { const b = CR.$('#theme'); if (b) CR.put(b, CR.icon(doc.dataset.theme === 'dark' ? 'sun' : 'moon')); };

  // ---- Поиск по Ctrl+K ----
  CR.openSearch = () => {
    if (CR.$('dialog.palette')) return;
    const D = CR.D, links = CR.$$('.nav>a, #menu-more a').map((a) => ({ href: a.getAttribute('href'), text: a.textContent.replace(/\d+$/, '').trim(), icon: 'right' }));
    let items = [], at = 0;
    CR.dialog(CR.t('find.title'), html`<input id="find" type="search" autocomplete="off" spellcheck="false" autofocus role="combobox" aria-expanded="true" aria-controls="find-list" aria-label="${CR.t('find.title')}" placeholder="${CR.t('find.placeholder')}"><div id="find-list" role="listbox"></div><p class="hint no-touch">${CR.t('find.keys')}</p>`, (d) => {
      const input = CR.$('input', d), box = CR.$('#find-list', d);
      const row = (it, i) => html`<a role="option" id="find-${i}" aria-selected="${i === at ? 'true' : 'false'}" href="${it.href}">${it.icon ? CR.icon(it.icon) : ''}<span>${it.text}</span>${it.price ? html`<b class="num">${it.price}</b>` : ''}</a>`;
      const product = (p) => ({ href: CR.productUrl(p.id), text: CR.title(p), price: D.sum[p.id].best ? CR.money(D.sum[p.id].best.price) : '' });
      const show = () => {
        const q = input.value.trim(), groups = [];
        if (q) {
          const found = CR.search(D, q), low = q.toLowerCase();
          if (found.length) groups.push(['', found.slice(0, 7).map((x) => product(x.p)).concat(found.length > 7 ? [{ href: CR.link('catalog.html', { q }), text: CR.t('find.all'), icon: 'search' }] : [])]);
          const sec = links.filter((l) => l.text.toLowerCase().includes(low));
          if (sec.length) groups.push([CR.t('find.sections'), sec]);
        } else {
          const recent = S.data.recent.map((id) => D.product[id]).filter(Boolean).slice(0, 5);
          if (recent.length) groups.push([CR.t('find.recent'), recent.map(product)]);
          groups.push([CR.t('find.sections'), links]);
        }
        items = [].concat(...groups.map((g) => g[1])); at = 0;
        let i = 0;
        CR.put(box, items.length ? groups.map(([title, list]) => html`${title ? html`<p class="find-title">${title}</p>` : ''}${list.map((it) => row(it, i++))}`) : html`<p class="soft" style="padding:12px 0">${CR.t('find.empty')}</p>`);
        input.setAttribute('aria-activedescendant', items.length ? 'find-0' : '');
      };
      input.oninput = show;
      input.onkeydown = (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); if (!items.length) return;
          at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          CR.$$('[role=option]', box).forEach((o, i) => { o.setAttribute('aria-selected', i === at); if (i === at) o.scrollIntoView({ block: 'nearest' }); });
          input.setAttribute('aria-activedescendant', 'find-' + at);
        }
        if (e.key === 'Enter' && items[at]) { e.preventDefault(); location.href = items[at].href; }
      };
      show();
    }, { cls: 'palette' });
  };

  // ---- Счетчики и имя в шапке ----
  const header = () => {
    const d = S.data, unread = d.inbox.filter((m) => !m.read).length;
    const set = (key, n, hot) => CR.$$('[data-count="' + key + '"]').forEach((c) => { c.textContent = n; c.hidden = !n; c.classList.toggle('hot', !!hot); });
    set('compare', d.compare.length); set('basket', CR.sum(Object.values(d.basket))); set('watch', unread || Object.keys(d.watch).length, unread > 0);
    CR.$$('[data-user]').forEach((el) => { el.textContent = S.name; });
    CR.syncButtons();
  };
  CR.askPassword = () => CR.dialog(CR.t('lock.title'), html`<form class="stack"><p>${CR.t('lock.text', { name: S.name || CR.t('cabinet.noname') })}</p><label class="field"><span>${CR.t('lock.password')}</span><input type="password" autocomplete="current-password" autofocus required></label><p class="wrong" role="alert"></p><div class="dlg-foot"><button class="btn">${CR.t('do.open')}</button></div></form>`, (d, close) => {
    CR.$('form', d).onsubmit = (e) => {
      e.preventDefault();
      const input = CR.$('input', d), btn = CR.$('.dlg-foot .btn', d);
      CR.busy(btn, async () => { if (await S.unlock(input.value)) close(true); else { CR.$('.wrong', d).textContent = CR.t('lock.wrong'); input.value = ''; input.focus(); } });
    };
  });

  // ---- Полосы с важными сообщениями ----
  const banners = () => {
    const box = CR.$('#banner'), D = CR.D, list = [];
    if (!box) return;
    const note = (kind, icon, text, btn) => html`<div class="note ${kind}">${CR.icon(icon)}<div>${text} ${btn || ''}</div></div>`;
    if (D.raw.demo) list.push(note('tag', 'info', CR.t('banner.demo'), html`<button type="button" class="btn small" data-demo-off>${CR.t('banner.demo.off')}</button>`));
    else if (!navigator.onLine) list.push(note('warn', 'info', CR.t('banner.offline', { ago: CR.ago(D.now) })));
    else if (Date.now() - D.now > 4 * CR.DAY) list.push(note('warn', 'clock', CR.t('banner.stale', { ago: CR.ago(D.now) })));
    if (S.locked) list.push(note('', 'lock', CR.t('banner.locked', { name: S.name || CR.t('cabinet.noname') }), html`<button type="button" class="btn small" data-unlock>${CR.t('banner.unlock')}</button>`));
    if (S.mode === 'memory') list.push(note('warn', 'warn', CR.t('banner.memory')));
    CR.put(box, list);
  };
  CR.demoOn = (on) => { try { if (on) sessionStorage.setItem('cr:demo', '1'); else sessionStorage.removeItem('cr:demo'); } catch (e) { /* без памяти вкладки режим не включить */ } location.reload(); };

  // ---- Уведомления ----
  CR.alertText = (D, m) => CR.t('alert.' + m.kind, { title: D.product[m.product] ? CR.title(D.product[m.product]) : m.product, shop: D.shop[m.shop] ? CR.inShop(D, m.shop) : '', price: CR.money(m.price), was: m.was ? CR.money(m.was) : '' });
  const alerts = async () => {
    const D = CR.D;
    if (S.locked || D.raw.demo) return;
    const fresh = CR.findAlerts(D, S.data);
    if (S.data.alertsAt === D.now && !fresh.length) return;
    S.update((d) => { d.inbox = fresh.map((m) => Object.assign({ read: false }, m)).concat(d.inbox).slice(0, 100); d.alertsAt = D.now; }, 'alerts');
    if (!fresh.length) return;
    CR.toast(fresh.length === 1 ? CR.alertText(D, fresh[0]) : CR.t('alert.many', { n: fresh.length }), { text: CR.t('do.show'), href: CR.link('watch.html') + '#inbox' });
    if (S.data.settings.notify && 'Notification' in window && Notification.permission === 'granted') {
      const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
      fresh.slice(0, 3).forEach((m) => {
        const body = CR.alertText(D, m), opt = { body, tag: m.id, icon: CR.base + 'assets/img/icon-192.png', data: { url: CR.absolute(CR.productUrl(m.product)) } };
        if (reg) reg.showNotification(CR.t('brand.name'), opt); else { const n = new Notification(CR.t('brand.name'), opt); n.onclick = () => { location.href = opt.data.url; }; }
      });
    }
  };
  /** Фоновая проверка живет отдельно от страниц, поэтому тексты и язык записываются в общую базу. */
  const forWorker = () => S.setMeta('worker', { lang: CR.lang, name: CR.t('brand.name'), hit: CR.t('alert.hit'), price_down: CR.t('alert.price_down'), in_stock: CR.t('alert.in_stock'), many: CR.t('alert.many.short') }).catch(() => {});

  /** Таблицы шире экрана можно прокручивать с клавиатуры. */
  const scrollable = CR.debounce(() => CR.$$('.scroll,.codebox').forEach((el) => {
    const wide = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    if (wide && !el.querySelector('a,button,input,select,[tabindex]')) el.tabIndex = 0; else if (el.getAttribute('tabindex') === '0') el.removeAttribute('tabindex');
  }), 200);

  // ---- Приложение ----
  const pwa = () => {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register(CR.base + 'sw.js').catch((e) => console.warn(e));
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); CR.installPrompt = e; document.dispatchEvent(new Event('cr:install')); });
  };

  const reveal = () => doc.classList.remove('wait');
  const start = async () => {
    menus(); themeIcon();
    if (CR.$('#theme')) CR.$('#theme').onclick = () => CR.setTheme(doc.dataset.theme === 'dark' ? 'light' : 'dark');
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (CR.themeChoice() === 'auto') CR.setTheme('auto'); });
    if (!window.CR_DATA) { CR.put('#banner', html`<div class="note warn" role="alert">${CR.icon('warn')}<div>${CR.t('error.data')}</div></div>`); reveal(); return; }
    let data = window.CR_DATA, history = window.CR_HISTORY || null;
    try { if (sessionStorage.getItem('cr:demo')) { const d = CR.demo(data); data = d.data; history = d.history; } } catch (e) { /* обычный режим */ }
    try { await S.ready; } catch (e) { console.error(e); S.mode = 'memory'; }
    CR.currency = CR.CURRENCIES.includes(S.data.settings.currency) ? S.data.settings.currency : 'KZT';
    CR.D = CR.dataset(data, history);
    CR.$$('[data-updated]').forEach((el) => { el.textContent = CR.date(CR.D.now, 'time'); });
    header(); banners();
    S.on(() => { header(); banners(); });
    window.addEventListener('online', banners); window.addEventListener('offline', banners);
    CR.on(document, 'click', '[data-open="search"]', () => CR.openSearch());
    CR.on(document, 'click', '[data-open="sections"]', sections);
    CR.on(document, 'click', '[data-unlock]', () => CR.askPassword());
    CR.on(document, 'click', '[data-demo-off]', () => CR.demoOn(false));
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'л')) || (e.key === '/' && !typing)) { e.preventDefault(); CR.openSearch(); }
    });
    pages.forEach(run); reveal();
    new MutationObserver(scrollable).observe(CR.$('main'), { childList: true, subtree: true }); window.addEventListener('resize', scrollable); scrollable();
    if (doc.dataset.page !== 'widget') { alerts().catch((e) => console.warn(e)); forWorker(); pwa(); }
    if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
