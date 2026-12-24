/* Рейка с ценниками: место ценника на шкале равно цене, поэтому разницу между магазинами видно сразу. */
(function () {
  'use strict';
  const CR = window.CR, html = CR.html;
  const f1 = (v) => Math.round(v * 10) / 10;

  /** Цена, набранная как на ценнике: знак валюты мельче. */
  CR.price = (v) => { const t = CR.money(v), i = t.lastIndexOf('\u00a0'); return html`${t.slice(0, i)}<small>${t.slice(i)}</small>`; };

  /** Раздвигает ценники, чтобы они не накладывались, но остались как можно ближе к своей цене. */
  CR.spread = (wanted, size, gap, from, to) => {
    const need = size + gap, blocks = [];
    wanted.forEach((w, i) => {
      let b = { sum: w - i * need, n: 1 };
      while (blocks.length && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n > b.sum / b.n) {
        const a = blocks.pop(); b = { sum: a.sum + b.sum, n: a.n + b.n };
      }
      blocks.push(b);
    });
    const lo = from + size / 2, hi = Math.max(lo, to - size / 2 - (wanted.length - 1) * need), out = [];
    blocks.forEach((b) => { for (let k = 0; k < b.n; k++) out.push(CR.clamp(b.sum / b.n, lo, hi) + out.length * need); });
    return out;
  };

  /** Ценники одного товара: магазины с одинаковой ценой висят на одном ценнике. */
  const tags = (s) => {
    const live = [...CR.groupBy(s.pool, (o) => o.price).entries()].map(([price, list]) => ({ price, list, off: false }));
    const rest = s.list.filter((o) => !s.pool.includes(o)).map((o) => ({ price: o.price, list: [o], off: true }));
    return live.concat(rest).sort((a, b) => a.price - b.price || a.off - b.off);
  };

  CR.rail = (el, D, pid, opt) => {
    opt = opt || {};
    const s = D.sum[pid];
    if (!s.best) { CR.put(el, CR.empty(CR.t('label.none'))); return; }
    const list = tags(s), prices = list.map((t) => t.price), min = Math.min(...prices), max = Math.max(...prices);
    const pad = (max - min) * 0.06 || max * 0.05, lo = min - pad, hi = max + pad;
    const card = (t, i) => {
      const best = !t.off && t.price === s.min, o = t.list[0];
      const note = t.off ? (o.fresh ? CR.t('av.' + o.av) : CR.t('offer.stale', { d: CR.date(o.ok, 'short') }))
        : best ? (s.spread ? CR.t('rail.best') : '') : CR.t('rail.more', { v: CR.money(t.price - s.min) });
      const target = t.list.length === 1 ? html`href="${o.url}" target="_blank" rel="noopener nofollow"` : html`href="${opt.offers || CR.productUrl(pid) + '#offers'}"`;
      return html`<a class="tagcard${best ? ' best' : ''}${t.off ? ' off' : ''}" style="--i:${i}" ${target}><span>${CR.shopNames(D, t.list.map((x) => x.shop))}</span><b>${CR.price(t.price)}</b>${note ? html`<em>${note}</em>` : ''}</a>`;
    };
    CR.put(el, html`<div class="rail${opt.swing ? ' swing' : ''}" role="group" aria-label="${CR.t('rail.label', { title: CR.title(D.product[pid]) })}"><div class="rail-ticks" aria-hidden="true"></div><div class="rail-line"></div><svg aria-hidden="true"></svg><div class="rail-tags">${list.map(card)}</div></div>`);
    const box = CR.$('.rail', el), cards = CR.$$('.tagcard', box), strings = CR.$('svg', box), ticks = CR.$('.rail-ticks', box), holder = CR.$('.rail-tags', box);
    const layout = () => {
      const W = el.clientWidth, n = list.length;
      if (!W) return;
      const w = CR.clamp((W - 10) / n - 12, 128, 188), tall = W < 640 || n * (w + 12) > W + 12;
      const at = (v, size) => (v - lo) / (hi - lo) * size;
      box.classList.toggle('tall', tall);
      if (tall) {
        box.style.removeProperty('--w'); holder.style.height = ''; strings.style.height = '';
        cards.forEach((c) => { c.style.left = ''; });
        const size = Math.max(...cards.map((c) => c.offsetHeight)), H = Math.max(260, n * (size + 10));
        box.style.setProperty('--h', H + 'px');
        const pos = CR.spread(prices.map((v) => at(v, H)), size, 10, 0, H);
        cards.forEach((c, i) => { c.style.top = f1(pos[i] - c.offsetHeight / 2) + 'px'; });
        ticks.innerHTML = CR.ticks(lo, hi, 5).list.map((v) => { const y = at(v, H); return y < 10 || y > H - 10 ? '' : '<span style="top:' + f1(y) + 'px">' + (CR.currency !== 'KZT' ? CR.num(CR.inCurrency(v)) : v >= 1e6 ? CR.t('rail.million', { v: CR.num(v / 1e6, 2) }) : CR.t('rail.thousand', { v: CR.num(v / 1000) })) + '</span>'; }).join('');
        strings.setAttribute('viewBox', '0 0 44 ' + H);
        strings.innerHTML = prices.map((v, i) => { const a = f1(at(v, H)), b = f1(pos[i]); return '<path d="M0 ' + a + 'C22 ' + a + ' 18 ' + b + ' 50 ' + b + '"/><circle cx="0" cy="' + a + '" r="3.500"/>'; }).join('');
      } else {
        const drop = 34, pos = CR.spread(prices.map((v) => at(v, W)), w, 12, 0, W);
        box.style.setProperty('--w', w + 'px');
        cards.forEach((c, i) => { c.style.top = drop + 'px'; c.style.left = f1(pos[i] - w / 2) + 'px'; });
        holder.style.height = drop + Math.max(...cards.map((c) => c.offsetHeight)) + 'px';
        ticks.innerHTML = CR.ticks(lo, hi, Math.max(3, Math.floor(W / 170))).list.map((v) => { const x = at(v, W); return x < 30 || x > W - 36 ? '' : '<span style="left:' + f1(x) + 'px">' + CR.money(v) + '</span>'; }).join('');
        strings.setAttribute('viewBox', '0 0 ' + W + ' ' + drop); strings.style.height = drop + 'px';
        strings.innerHTML = prices.map((v, i) => { const a = f1(at(v, W)), b = f1(pos[i]); return '<path d="M' + a + ' -4V2C' + a + ' 22 ' + b + ' 10 ' + b + ' ' + (drop + 9) + '"/><circle cx="' + a + '" cy="-4.500" r="3.500"/>'; }).join('');
      }
    };
    let last = 0;
    new ResizeObserver(() => { if (el.clientWidth !== last) { last = el.clientWidth; layout(); } }).observe(el);
    layout();
    if (document.fonts) document.fonts.ready.then(layout);
  };

  /** Рейка в карточке каталога: засечка на каждый магазин. */
  CR.miniRail = (s) => {
    if (s.pool.length < 2 || !s.spread) return html`<div class="ruler" aria-hidden="true">${s.best ? html`<i class="best" style="left:50%"></i>` : ''}</div>`;
    return html`<div class="ruler" aria-hidden="true">${s.pool.map((o) => html`<i class="${o.price === s.min ? 'best' : ''}" style="left:${f1(3 + (o.price - s.min) / s.spread * 94)}%"></i>`)}</div>`;
  };
})();
