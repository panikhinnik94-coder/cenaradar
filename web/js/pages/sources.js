/* Источники: состояние магазинов, журнал запусков, ошибки последней проверки. */
CR.page((D) => {
  'use strict';
  const html = CR.html, names = { active: ['ok', 'src.shops.on'], home: ['warn', 'src.shops.home'], unsupported: ['bad', 'src.shops.off'] };
  const last = (id) => D.raw.offers.filter((o) => o.shop === id && o.ok).map((o) => CR.ms(o.ok)).sort((a, b) => b - a)[0];
  CR.put('#shops', html`<div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.shop')}</th><th>${CR.t('src.state')}</th><th>${CR.t('src.method')}</th><th>${CR.t('s.checked')}</th><th>${CR.t('src.note')}</th></tr></thead><tbody>${D.shops.map((s) => html`<tr><td><b>${s.name}</b></td><td><span class="state ${names[s.status][0]}">${CR.t(names[s.status][1])}</span></td><td>${s.method || ''}</td><td class="small">${last(s.id) ? CR.date(last(s.id), 'time') : ''}</td><td class="small soft">${CR.name(s.note)}</td></tr>`)}</tbody></table></div></div>`);
  const kind = (s) => (/^actions/.test(s) ? 'actions' : /browser|page/i.test(s) ? 'browser' : /copy|archive|stored/i.test(s) ? 'archive' : 'manual');
  const took = (r) => { const m = (CR.ms(r.finished) - CR.ms(r.started)) / 60000; return m >= 1 ? CR.t('count.minute', { n: Math.round(m) }) : ''; };
  let n = 15;
  const runs = () => {
    CR.put('#runs', html`<div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.time')}</th><th>${CR.t('src.runs.kind')}</th><th class="r">${CR.t('src.runs.checked')}</th><th class="r">${CR.t('src.runs.ok')}</th><th class="r">${CR.t('src.runs.changed')}</th><th class="r">${CR.t('src.runs.failed')}</th><th class="r">${CR.t('src.runs.time')}</th></tr></thead><tbody>${D.raw.runs.slice(0, n).map((r) => html`<tr><td>${CR.date(r.started, 'time')}</td><td>${CR.t('src.runs.source.' + kind(r.source))}</td><td class="r num">${r.checked}</td><td class="r num">${r.ok}</td><td class="r num">${r.changed}</td><td class="r num">${r.failed}</td><td class="r num">${took(r)}</td></tr>`)}</tbody></table></div></div>${D.raw.runs.length > n ? html`<p class="center"><button type="button" class="btn line" id="more">${CR.t('do.more')}</button></p>` : ''}`);
    if (CR.$('#more')) CR.$('#more').onclick = () => { n += 30; runs(); };
  };
  runs();
  const errors = D.raw.errors.filter((e) => D.product[e.product]);
  CR.put('#errors', errors.length ? html`<div class="sheet flush"><div class="scroll"><table class="table"><thead><tr><th>${CR.t('table.product')}</th><th>${CR.t('table.shop')}</th><th>${CR.t('src.errors.why')}</th></tr></thead><tbody>${errors.map((e) => html`<tr><td><a href="${CR.productUrl(e.product)}">${CR.title(D.product[e.product])}</a></td><td>${D.shop[e.shop].name}</td><td>${CR.status(e.status)}</td></tr>`)}</tbody></table></div></div>` : html`<p class="state ok">${CR.t('src.errors.none')}</p>`);
});
