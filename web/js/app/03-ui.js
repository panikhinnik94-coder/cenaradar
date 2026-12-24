/* Общие части страниц: шаблоны с экранированием, окна, сообщения, работа с адресом. */
(function () {
  'use strict';
  const CR = window.CR;

  // ---- Шаблоны: все подставленное экранируется, готовая разметка помечается классом Safe ----
  class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
  const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('')
    : v === null || v === undefined || v === false || v === true ? '' : String(v).replace(/[&<>"']/g, (c) => MAP[c]));
  CR.html = (parts, ...vals) => new Safe(parts.reduce((s, p, i) => s + esc(vals[i - 1]) + p));
  CR.raw = (s) => new Safe(s);
  CR.icon = (name, cls) => new Safe('<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>');
  const html = CR.html;

  CR.$ = (sel, el) => (el || document).querySelector(sel);
  CR.$$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  /** Заменяет содержимое, сохраняя фокус на элементе с тем же id или data-key. */
  CR.put = (el, content) => {
    if (typeof el === 'string') el = CR.$(el);
    if (!el) return null;
    const a = document.activeElement, inside = a && a !== document.body && el.contains(a);
    const mark = inside && (a.id ? '#' + CSS.escape(a.id) : a.dataset.key ? '[data-key="' + CSS.escape(a.dataset.key) + '"]' : null);
    const pos = inside && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
    el.innerHTML = esc(content);
    const next = mark && el.querySelector(mark);
    if (next) { next.focus({ preventScroll: true }); if (pos && pos[0] !== null) try { next.setSelectionRange(pos[0], pos[1]); } catch (e) { /* не текстовое поле */ } }
    return el;
  };
  /** Обработчик на общего предка: CR.on(el, 'click', '.btn', (кнопка, событие) => ...). */
  CR.on = (el, type, sel, fn) => {
    (typeof el === 'string' ? CR.$(el) : el || document).addEventListener(type, (e) => {
      const hit = e.target.closest && e.target.closest(sel);
      if (hit) fn(hit, e);
    });
  };
  CR.debounce = (fn, ms) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };
  CR.uid = (() => { let n = 0; return (p) => (p || 'x') + ++n; })();
  CR.busy = async (btn, work) => { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); try { return await work(); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); } };

  // ---- Сообщения ----
  let toasts = null;
  CR.toast = (text, action) => {
    if (!toasts) { toasts = document.createElement('div'); toasts.className = 'toasts'; toasts.setAttribute('role', 'status'); document.body.append(toasts); }
    while (toasts.children.length > 1) toasts.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = esc(html`<span>${text}</span>${action && (action.href ? html`<a href="${action.href}">${action.text}</a>` : html`<button type="button">${action.text}</button>`)}`);
    if (action && action.fn) CR.$('button', el).onclick = () => { action.fn(); el.remove(); };
    toasts.append(el);
    setTimeout(() => el.remove(), action ? 7000 : 4000);
  };

  // ---- Окна ----
  /** body - разметка, setup(окно, закрыть) вешает обработчики. Возвращает обещание с результатом. */
  CR.dialog = (title, body, setup, opt) => new Promise((resolve) => {
    const d = document.createElement('dialog'), id = CR.uid('dlg');
    let result;
    d.className = (opt || {}).cls || '';
    d.setAttribute('aria-labelledby', id);
    d.innerHTML = esc(html`<div class="dlg-head"><h2 id="${id}">${title}</h2><button type="button" class="iconbtn" data-close aria-label="${CR.t('do.close')}">${CR.icon('close')}</button></div><div class="dlg-body">${body}</div>`);
    document.body.append(d);
    const done = () => { d.remove(); resolve(result); };
    const close = (value) => { result = value; d.close(); done(); };       // ответ сразу: событие close приходит позже
    d.addEventListener('close', done);
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) close(); });
    if (setup) setup(d, close);
    d.showModal();
    const first = CR.$('[autofocus]', d); if (first) first.focus();
  });
  CR.confirm = (title, text, yes, danger) => CR.dialog(title, html`<p>${text}</p><div class="dlg-foot"><button type="button" class="btn line" data-close>${CR.t('do.cancel')}</button><button type="button" class="btn ${danger ? 'danger' : ''}" data-yes autofocus>${yes}</button></div>`,
    (d, close) => { CR.$('[data-yes]', d).onclick = () => close(true); });

  CR.copy = async (text) => {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const area = document.createElement('textarea');
      area.value = text; area.style.cssText = 'position:fixed;opacity:0';
      (CR.$('dialog[open]') || document.body).append(area); area.select();
      const ok = document.execCommand('copy'); area.remove();
      if (!ok) { CR.toast(CR.t('do.copyfail')); return false; }
    }
    CR.toast(CR.t('do.copied'));
    return true;
  };
  CR.download = (name, data, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type || 'text/plain;charset=utf-8' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  CR.csv = (head, rows) => '\ufeff' + [head].concat(rows).map((r) => r.map((v) => {
    v = v === null || v === undefined ? '' : String(v);
    if (/^[=+@\t\r]/.test(v) || (/^-/.test(v) && isNaN(v))) v = "'" + v;      // Excel не должен принять текст за формулу
    return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }).join(';')).join('\r\n') + '\r\n';

  // ---- Адрес страницы: фильтры и выбор можно переслать ссылкой ----
  CR.query = () => Object.fromEntries(new URLSearchParams(location.search));
  CR.setQuery = (obj, push) => {
    const q = new URLSearchParams();
    Object.entries(obj).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)) q.set(k, v === true ? 1 : v); });
    const url = location.pathname + (String(q) ? '?' + String(q).replace(/%2C/g, ',') : '') + location.hash;
    if (url !== location.pathname + location.search + location.hash) history[push ? 'pushState' : 'replaceState'](null, '', url);
  };
  CR.absolute = (href) => new URL(href, location.href).href;
  CR.share = async (title, url) => {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    CR.dialog(CR.t('share.title'), html`<div class="qr">${CR.raw(CR.qrSvg(url, CR.t('share.qr')))}</div><label class="field"><span>${CR.t('share.link')}</span><input readonly value="${url}"></label><div class="dlg-foot"><button type="button" class="btn" data-copy>${CR.icon('copy')}${CR.t('do.copy')}</button></div>`,
      (d) => { CR.$('[data-copy]', d).onclick = () => CR.copy(url); CR.$('input', d).onfocus = (e) => e.target.select(); });
  };
  CR.options = (list, value) => list.map(([v, text]) => html`<option value="${v}"${v === value ? CR.raw(' selected') : ''}>${text}</option>`);
  CR.empty = (text, action) => html`<div class="empty"><p>${text}</p>${action || ''}</div>`;
})();
