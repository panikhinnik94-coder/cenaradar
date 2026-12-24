/* Графики на SVG: ступенчатая история цен, столбцы изменений, гистограмма. У каждого есть вид таблицей. */
(function () {
  'use strict';
  const CR = window.CR, html = CR.html;
  CR.seriesColor = (i) => 'var(--c' + (i % 7 + 1) + ')';
  const NS = 'http://www.w3.org/2000/svg';
  const f1 = (v) => Math.round(v * 10) / 10;

  /** Подписи оси времени: от нескольких дней до года. */
  const timeTicks = (from, to, count) => {
    const days = (to - from) / CR.DAY, out = [];
    if (days <= 45) {
      const step = Math.max(1, Math.ceil(days / count));
      for (let t = CR.ms(CR.day(from) + 'T00:00'); t <= to; t += step * CR.DAY) if (t >= from) out.push([t, CR.date(t, 'short')]);
    } else {
      const p = CR.parts(from), step = Math.max(1, Math.ceil(days / 30.4 / count));
      for (let i = 1; i < 60; i += step) {
        const y = p.y + Math.floor((p.m + i) / 12), m = (p.m + i) % 12, t = CR.ms(y + '-' + String(m + 1).padStart(2, '0') + '-01T00:00');
        if (t > to) break;
        out.push([t, CR.date(t, 'short')]);
      }
    }
    return out;
  };

  /** Рисует заново при изменении ширины. Возвращает функцию перерисовки. */
  const responsive = (box, draw) => {
    let w = 0;
    const run = (force) => { const now = Math.round(box.clientWidth); if (now && (force || now !== w)) { w = now; draw(w); } };
    new ResizeObserver(() => run()).observe(box);
    run();
    return () => run(true);
  };
  const svgInto = (box, W, H, content) => {
    const old = box.querySelector('svg'); if (old) old.remove();
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = content;
    box.prepend(svg);
  };
  const place = (tip, box, x, y) => {
    const w = tip.offsetWidth, W = box.clientWidth;
    tip.style.left = Math.max(0, Math.min(W - w, x + 14 + w > W ? x - w - 14 : x + 14)) + 'px';
    tip.style.top = Math.max(0, y - tip.offsetHeight / 2) + 'px';
  };
  const line = (cls, x1, y1, x2, y2) => '<line class="' + cls + '" x1="' + f1(x1) + '" y1="' + f1(y1) + '" x2="' + f1(x2) + '" y2="' + f1(y2) + '"/>';
  const label = (x, y, text, anchor) => '<text x="' + f1(x) + '" y="' + f1(y) + '"' + (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + String(text).replace(/[<&]/g, '') + '</text>';

  /**
   * Ступенчатый график: цена держится до проверки, которая увидела другую.
   * opt: {series: [{id, name, color, points: [{t, y, off}]}], from, to, value, tick, refs: [{y, label}], label, height, smooth}
   */
  CR.lineChart = (el, opt) => {
    const hidden = new Set(), id = CR.uid('chart');
    let table = false, cursor = null, geo = null;
    const value = opt.value || ((v) => CR.money(v)), tick = opt.tick || ((v) => CR.num(CR.inCurrency(v)));
    const at = (s, t) => { let p = null; for (const x of s.points) { if (x.t <= t) p = x; else break; } return p; };
    const visible = () => opt.series.filter((s) => !hidden.has(s.id));
    const moments = () => CR.uniq([].concat(...visible().map((s) => s.points.map((p) => p.t)))).filter((t) => t >= opt.from && t <= opt.to).sort((a, b) => a - b);
    CR.put(el, html`
      ${opt.series.length > 1 ? html`<ul class="legend">${opt.series.map((s) => html`<li><button type="button" aria-pressed="true" data-series="${s.id}" style="--c:${s.color}"><i></i>${s.name}</button></li>`)}</ul>` : ''}
      <div class="chart" id="${id}" tabindex="0" role="img" aria-label="${opt.label}"></div>
      <div class="scroll" data-table hidden></div>
      <div class="chart-foot"><span class="small soft">${opt.note || ''}</span><button type="button" class="btn bare small" data-toggle>${CR.icon('table')}${CR.t('do.table')}</button></div>`);
    const box = CR.$('#' + id), tableBox = CR.$('[data-table]', el);

    const draw = (W) => {
      const H = opt.height || (W < 560 ? 260 : 330), m = { l: W < 560 ? 60 : 76, r: 12, t: 12, b: 28 }, shown = visible();
      const inside = (s) => s.points.filter((p, i) => p.t <= opt.to && (i + 1 >= s.points.length || s.points[i + 1].t > opt.from)).map((p) => p.y);
      const vals = [].concat(...shown.map(inside)).concat((opt.refs || []).map((r) => r.y));
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const pad = (hi - lo || Math.abs(hi) * 0.06 || 1) * 0.12, list = CR.ticks(lo - pad, hi + pad, H < 280 ? 4 : 5).list;
      lo -= pad; hi += pad;
      const x = (t) => m.l + (t - opt.from) / (opt.to - opt.from || 1) * (W - m.l - m.r), y = (v) => H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b);
      const lines = shown.map((s) => {
        let solid = '', gap = '', dots = '';
        const start = at(s, opt.from), pts = (start ? [Object.assign({}, start, { t: opt.from, edge: start.t < opt.from })] : []).concat(s.points.filter((p) => p.t > opt.from && p.t <= opt.to));
        pts.forEach((p, i) => {
          const x0 = f1(x(p.t)), x1 = f1(x(i + 1 < pts.length ? pts[i + 1].t : opt.to)), yy = f1(y(p.y));
          if (opt.smooth) solid += (i ? 'L' : 'M') + x0 + ' ' + yy;
          else {
            const seg = 'M' + x0 + ' ' + yy + 'H' + x1;
            if (p.off) gap += seg; else solid += seg;
            if (i + 1 < pts.length) solid += 'M' + x1 + ' ' + yy + 'V' + f1(y(pts[i + 1].y));
          }
          if (!p.edge && pts.length < 60) dots += '<circle class="dot" cx="' + x0 + '" cy="' + yy + '" r="4" fill="' + s.color + '"/>';
        });
        return '<path class="gap" stroke="' + s.color + '" d="' + gap + '"/><path class="line" stroke="' + s.color + '" d="' + solid + '"/>' + (opt.smooth ? '' : dots);
      }).join('');
      svgInto(box, W, H, list.map((v) => line('grid', m.l, y(v), W - m.r, y(v)) + label(m.l - 8, y(v) + 4, tick(v), 'end')).join('')
        + timeTicks(opt.from, opt.to, Math.max(2, Math.floor((W - m.l) / 90))).map(([t, text]) => label(x(t), H - 8, text, x(t) < m.l + 20 ? 'start' : x(t) > W - 34 ? 'end' : 'middle')).join('')
        + line('axis', m.l, H - m.b, W - m.r, H - m.b)
        + (opt.refs || []).map((r) => line('ref', m.l, y(r.y), W - m.r, y(r.y)) + label(W - m.r, y(r.y) - 6, r.label, 'end')).join('')
        + lines + '<g data-cursor></g>');
      geo = { x, y, W, H, m, shown };
      if (cursor !== null) point(cursor);
    };

    const point = (t) => {
      cursor = t;
      let tip = box.querySelector('.tip');
      const g = box.querySelector('[data-cursor]');
      if (t === null) { if (tip) tip.remove(); if (g) g.innerHTML = ''; return; }
      if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'status'); box.append(tip); }
      const rows = geo.shown.map((s) => ({ s, p: at(s, t) })).filter((r) => r.p).sort((a, b) => b.p.y - a.p.y), px = geo.x(t);
      tip.innerHTML = String(html`<p>${CR.date(t, 'day')}</p><ul>${rows.map((r) => html`<li style="--c:${r.s.color}"><i></i><b>${value(r.p.y)}</b><span>${opt.series.length > 1 ? r.s.name : ''}${r.p.off ? ' (' + CR.t('chart.off') + ')' : ''}</span></li>`)}</ul>`);
      g.innerHTML = line('hair', px, geo.m.t, px, geo.H - geo.m.b) + rows.map((r) => '<circle class="dot" cx="' + f1(px) + '" cy="' + f1(geo.y(r.p.y)) + '" r="5" fill="' + r.s.color + '"/>').join('');
      place(tip, box, px, rows.length ? geo.y(rows[0].p.y) : geo.H / 2);
    };
    const redraw = responsive(box, draw);
    const move = (e) => {
      if (!geo) return;
      const r = box.getBoundingClientRect();
      point(opt.from + CR.clamp((e.clientX - r.left - geo.m.l) / (geo.W - geo.m.l - geo.m.r), 0, 1) * (opt.to - opt.from));
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerdown', move);
    box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') point(null); });
    box.addEventListener('blur', () => point(null));
    box.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Escape') { point(null); return; }
      const list = moments().concat(opt.to), now = cursor === null ? (e.key === 'ArrowRight' ? -Infinity : Infinity) : cursor;
      const next = e.key === 'ArrowRight' ? list.find((t) => t > now) : list.slice().reverse().find((t) => t < now);
      if (next !== undefined) point(next);
    });
    const fill = () => {
      const shown = visible();
      CR.put(tableBox, html`<table class="table"><thead><tr><th>${CR.t('table.date')}</th>${shown.map((s) => html`<th class="r">${s.name}</th>`)}</tr></thead><tbody>${moments().reverse().slice(0, 200).map((t) => html`<tr><td>${CR.date(t, opt.smooth ? 'day' : 'time')}</td>${shown.map((s) => { const p = at(s, t); return html`<td class="r num">${p ? value(p.y) : ''}</td>`; })}</tr>`)}</tbody></table>`);
    };
    CR.$$('[data-series]', el).forEach((b) => { b.onclick = () => {
      const sid = b.dataset.series;
      if (hidden.has(sid)) hidden.delete(sid); else if (hidden.size < opt.series.length - 1) hidden.add(sid);
      b.setAttribute('aria-pressed', !hidden.has(sid));
      if (table) fill(); else redraw();
    }; });
    CR.$('[data-toggle]', el).onclick = (e) => {
      table = !table; box.hidden = table; tableBox.hidden = !table;
      if (table) fill(); else redraw();
      CR.put(e.currentTarget, html`${CR.icon(table ? 'chart' : 'table')}${CR.t(table ? 'do.chart' : 'do.table')}`);
    };
  };

  /** История цен одного товара по магазинам. */
  CR.historyChart = (el, D, pid, days, target) => {
    const h = D.history[pid] || {}, shops = D.shops.filter((s) => h[s.id] && h[s.id].length);
    const first = Math.min(...shops.map((s) => h[s.id][0].from));
    CR.lineChart(el, {
      label: CR.t('chart.history', { title: CR.title(D.product[pid]) }),
      from: Math.max(first, days ? D.now - days * CR.DAY : first), to: D.now,
      series: shops.map((s) => ({ id: s.id, name: s.name, color: CR.seriesColor(D.shop[s.id].index), points: h[s.id].map((p) => ({ t: p.from, y: p.price, off: p.av !== 'in_stock' })) })),
      refs: target ? [{ y: target, label: CR.t('chart.target') }] : [], note: CR.t('chart.keys') });
  };

  // ---- Столбцы ----
  const hover = (box, content) => {
    const hide = () => { const t = box.querySelector('.tip'); if (t) t.remove(); };
    const show = (e) => {
      const g = e.target.closest('[data-i]');
      if (!g) { hide(); return; }
      let tip = box.querySelector('.tip');
      if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; box.append(tip); }
      tip.innerHTML = String(content(+g.dataset.i));
      const r = box.getBoundingClientRect();
      place(tip, box, e.clientX - r.left, e.clientY - r.top);
    };
    box.addEventListener('pointermove', show); box.addEventListener('pointerdown', show); box.addEventListener('pointerleave', hide);
  };
  /** Столбец с закругленным концом; b выше или ниже основания a. */
  const column = (cx, w, a, b, color) => {
    const h = Math.abs(b - a), r = Math.min(4, h, w / 2), k = b < a ? r : -r, l = cx - w / 2, e = cx + w / 2;
    return h < 0.5 ? '' : '<path fill="' + color + '" d="M' + f1(l) + ' ' + f1(a) + 'V' + f1(b + k) + 'Q' + f1(l) + ' ' + f1(b) + ' ' + f1(l + r) + ' ' + f1(b) + 'H' + f1(e - r) + 'Q' + f1(e) + ' ' + f1(b) + ' ' + f1(e) + ' ' + f1(b + k) + 'V' + f1(a) + 'Z"/>';
  };
  const tableView = (head, rows) => html`<details class="as-table"><summary class="small">${CR.t('do.table')}</summary><div class="scroll"><table class="table"><thead><tr>${head.map((h, i) => html`<th class="${i ? 'r' : ''}">${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((v, i) => html`<td class="${i ? 'r' : ''}">${v}</td>`)}</tr>`)}</tbody></table></div></details>`;

  /** Сколько цен упало (вверх от нуля) и выросло (вниз) по дням: [{day, down, up}]. */
  CR.updownChart = (el, rows, text) => {
    const id = CR.uid('bars');
    CR.put(el, html`<ul class="legend"><li><span style="--c:var(--down)"><i></i>${CR.t('chart.fell')}</span></li><li><span style="--c:var(--up)"><i></i>${CR.t('chart.rose')}</span></li></ul><div class="chart" id="${id}" role="img" aria-label="${text}"></div>
      ${tableView([CR.t('table.date'), CR.t('chart.fell'), CR.t('chart.rose')], rows.slice().reverse().map((r) => [CR.date(r.day, 'day'), r.down, r.up]))}`);
    const box = CR.$('#' + id), top = Math.max(1, ...rows.map((r) => r.down)), low = Math.max(1, ...rows.map((r) => r.up));
    responsive(box, (W) => {
      const H = 220, m = { l: 34, r: 8, t: 10, b: 26 }, step = (W - m.l - m.r) / rows.length, w = Math.min(26, Math.max(3, step - 2));
      const y = (v) => m.t + (top - v) / (top + low) * (H - m.t - m.b), every = Math.ceil(rows.length / Math.max(2, Math.floor((W - m.l) / 80)));
      svgInto(box, W, H, [top, 0, -low].map((v) => line(v ? 'grid' : 'axis', m.l, y(v), W - m.r, y(v)) + label(m.l - 8, y(v) + 4, Math.abs(v), 'end')).join('')
        + rows.map((r, i) => {
          const cx = m.l + step * (i + 0.5);
          return '<g class="bar" data-i="' + i + '">' + (r.down ? column(cx, w, y(0) - 1, y(r.down), 'var(--down)') : '') + (r.up ? column(cx, w, y(0) + 1, y(-r.up), 'var(--up)') : '')
            + '<rect class="hit" x="' + f1(cx - step / 2) + '" y="0" width="' + f1(step) + '" height="' + (H - m.b) + '"/></g>' + (i % every ? '' : label(cx, H - 6, CR.date(r.day, 'short'), 'middle'));
        }).join(''));
    });
    hover(box, (i) => html`<p>${CR.date(rows[i].day, 'day')}</p><ul><li style="--c:var(--down)"><i></i><b>${rows[i].down}</b><span>${CR.t('chart.fell')}</span></li><li style="--c:var(--up)"><i></i><b>${rows[i].up}</b><span>${CR.t('chart.rose')}</span></li></ul>`);
  };

  /** Гистограмма: сколько моделей в каждом промежутке цен. */
  CR.histogram = (el, buckets, text) => {
    const id = CR.uid('hist'), range = (b) => CR.t('chart.range', { a: CR.money(b.from), b: CR.money(b.to) });
    CR.put(el, html`<div class="chart" id="${id}" role="img" aria-label="${text}"></div>${tableView([CR.t('table.price'), CR.t('chart.models')], buckets.map((b) => [range(b), b.count]))}`);
    const box = CR.$('#' + id), top = Math.max(1, ...buckets.map((b) => b.count));
    responsive(box, (W) => {
      const H = 220, m = { l: 34, r: 8, t: 18, b: 26 }, step = (W - m.l - m.r) / buckets.length, base = H - m.b;
      const y = (v) => base - v / top * (base - m.t), every = Math.ceil(buckets.length / Math.max(2, Math.floor((W - m.l) / 84)));
      svgInto(box, W, H, CR.ticks(0, top, 4).list.filter((v) => v % 1 === 0).map((v) => line(v ? 'grid' : 'axis', m.l, y(v), W - m.r, y(v)) + label(m.l - 8, y(v) + 4, v, 'end')).join('')
        + buckets.map((b, i) => {
          const x0 = m.l + step * i;
          return '<g class="bar" data-i="' + i + '">' + (b.count ? column(x0 + step / 2, step - 2, base, y(b.count), 'var(--c1)') : '') + '<rect class="hit" x="' + f1(x0) + '" y="0" width="' + f1(step) + '" height="' + base + '"/></g>' + (i % every ? '' : label(x0 + 1, H - 6, CR.num(CR.inCurrency(b.from) / 1000)));
        }).join(''));
    });
    hover(box, (i) => html`<p>${range(buckets[i])}</p><b>${CR.t('chart.count', { n: buckets[i].count })}</b>`);
  };

  /** Горизонтальные полосы с подписями: [{name, value, text, color, href}]. */
  CR.barList = (rows, max) => {
    max = max || Math.max(...rows.map((r) => r.value), 1e-9);
    return html`<ul class="barlist">${rows.map((r) => html`<li><span>${r.href ? html`<a href="${r.href}">${r.name}</a>` : r.name}</span><span class="track"><i class="fill" style="width:${f1(Math.max(0, r.value) / max * 100)}%${r.color ? ';background:' + r.color : ''}"></i></span><b class="num">${r.text}</b></li>`)}</ul>`;
  };

  /** Маленькая линия лучшей цены без подписей. */
  CR.spark = (series, now) => {
    if (series.length < 2) return '';
    const lo = Math.min(...series.map((p) => p.price)), hi = Math.max(...series.map((p) => p.price)), t0 = series[0].t;
    const x = (t) => f1((t - t0) / (now - t0 || 1) * 90 + 1), y = (v) => f1(25 - (v - lo) / (hi - lo || 1) * 22);
    return CR.raw('<svg class="spark" viewBox="0 0 92 28" aria-hidden="true"><path d="' + series.map((p, i) => (i ? 'H' + x(p.t) + 'V' + y(p.price) : 'M' + x(p.t) + ' ' + y(p.price))).join('') + 'H' + x(now) + '"/></svg>');
  };
})();
