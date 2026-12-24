/* Сравнение до четырех моделей: цены, характеристики, размеры в одном масштабе. */
CR.page((D) => {
  'use strict';
  const html = CR.html, S = CR.store;
  let shared = (CR.query().ids || '').split(',').filter((id) => D.product[id]).slice(0, 4), onlyDiff = false;
  const ids = () => (shared.length ? shared : S.data.compare.filter((id) => D.product[id]));
  const set = (list) => { if (shared.length) { shared = list; CR.setQuery({ ids: list.join(',') }); show(); } else S.update((d) => { d.compare = list; }, 'compare'); };

  /** Лучшие значения строки: индексы товаров. */
  const winners = (values, better) => {
    if (better === 'none') return [];
    const known = values.filter((v) => typeof v === 'number');
    if (known.length < 2 || Math.min(...known) === Math.max(...known)) return [];
    const top = better === 'high' ? Math.max(...known) : Math.min(...known);
    return values.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  };

  /** Контур устройства: вид спереди и сбоку, миллиметр одинаковый у всех. */
  const outline = (items) => {
    const known = items.filter((p) => p.specs.width && p.specs.height);
    if (known.length < 2) return '';
    const H = Math.max(...known.map((p) => p.specs.height)), k = 230 / H, gap = 46;
    let x = 0;
    const parts = known.map((p) => {
      const w = p.specs.width * k, h = p.specs.height * k, t = (p.specs.thickness || 0) * k, y = 230 - h, r = Math.min(16, w * 0.1), at = x;
      x += w + (t ? t + 14 : 0) + gap;
      const screen = p.specs.screen ? html`<text x="${at + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle">${CR.specValue(D.spec.screen, p.specs.screen)}</text>` : '';
      return html`<g><rect class="body" x="${at}" y="${y}" width="${w}" height="${h}" rx="${r}"/>${screen}${t ? html`<rect class="edge" x="${at + w + 14}" y="${y}" width="${Math.max(2, t)}" height="${h}" rx="${Math.min(4, t / 2)}"/>` : ''}<text class="cap" x="${at}" y="254">${CR.num(p.specs.height, 1)} × ${CR.num(p.specs.width, 1)}${t ? ' × ' + CR.num(p.specs.thickness, 2) : ''} ${CR.lang === 'en' ? 'mm' : 'мм'}</text><text class="cap b" x="${at}" y="274">${CR.splitTitle(p)[0]}</text></g>`;
    });
    return html`<section class="block"><h2>${CR.t('c.size')}</h2><p class="soft">${CR.t('c.size.hint')}</p><div class="sheet"><div class="scroll"><svg class="outline" viewBox="-1 -1 ${Math.ceil(x + 60)} 286" width="${Math.ceil(x + 60)}" height="286" role="img" aria-label="${CR.t('c.size')}">${parts}</svg></div></div></section>`;
  };

  const show = () => {
    const list = ids(), items = list.map((id) => D.product[id]);
    CR.put('#tools', html`${list.length < 4 ? html`<label class="compare-add"><span class="sr">${CR.t('c.add')}</span><input id="add" list="models" autocomplete="off" placeholder="${CR.t('c.add')}"></label><datalist id="models">${D.products.filter((p) => !list.includes(p.id)).map((p) => html`<option value="${CR.title(p)}"></option>`)}</datalist>` : ''}
      ${list.length > 1 ? html`<label class="check"><input type="checkbox" id="diff"${onlyDiff ? CR.raw(' checked') : ''}>${CR.t('c.diff')}</label>` : ''}${list.length ? html`<button type="button" class="btn line small push" id="share">${CR.icon('share')}${CR.t('c.share')}</button><button type="button" class="btn bare small" id="clear">${CR.t('c.clear')}</button>` : ''}`);
    const add = CR.$('#add');
    if (add) add.onchange = () => { const t = add.value.trim(), p = D.products.find((x) => CR.title(x).toLowerCase() === t.toLowerCase()) || (t && (CR.search(D, t)[0] || {}).p); if (p && !list.includes(p.id)) set(list.concat(p.id)); };
    if (CR.$('#diff')) CR.$('#diff').onchange = (e) => { onlyDiff = e.target.checked; show(); };
    if (CR.$('#share')) CR.$('#share').onclick = () => CR.share(CR.t('c.title'), CR.absolute(CR.link('compare.html', { ids: list.join(',') })));
    if (CR.$('#clear')) CR.$('#clear').onclick = () => { if (shared.length) { shared = []; CR.setQuery({}); show(); } else set([]); };
    if (!items.length) { CR.put('#body', CR.empty(CR.t('c.none'), html`<a class="btn" href="${CR.link('catalog.html')}">${CR.t('b.open')}</a>`)); return; }

    const wins = items.map(() => []);
    const line = (name, cells, best) => ({ name, cells, best, same: cells.every((c) => String(c) === String(cells[0])) });
    const sums = items.map((p) => D.sum[p.id]), prices = sums.map((s) => (s.best && !s.soldOut ? s.best.price : null));
    const rows = [line(CR.t('c.price'), sums.map((s, i) => (s.best ? html`<b class="price">${CR.price(s.best.price)}</b><span class="small own">${prices[i] ? CR.whereBest(D, s) : CR.t('label.out')}</span>` : CR.t('label.none'))), winners(prices, 'low')),
      line(CR.t('c.shops'), sums.map((s) => CR.t('label.in', { n: s.inStock })), [])];
    rows[0].best.forEach((i) => wins[i].push(CR.t('c.price').toLowerCase()));
    D.raw.specs.filter((s) => items.some((p) => p.specs[s.id] !== undefined)).forEach((s) => {
      const best = winners(items.map((p) => p.specs[s.id]), s.better), name = CR.name(s);
      best.forEach((i) => wins[i].push(name.toLowerCase()));
      rows.push(line(name, items.map((p) => { const v = CR.specValue(s, p.specs[s.id]); return v === null ? CR.raw('<span class="soft">?</span>') : v; }), best));
    });
    const visible = rows.filter((r) => !onlyDiff || !r.same);
    CR.put('#body', html`${CR.uniq(items.map((p) => p.category)).length > 1 ? html`<p class="note">${CR.icon('info')}<span>${CR.t('c.other')}</span></p>` : ''}
      <div class="scroll compare"><table class="table"><thead><tr><td></td>${items.map((p) => html`<th scope="col"><div class="compare-name"><a href="${CR.productUrl(p.id)}">${CR.title(p)}</a><button type="button" class="iconbtn" data-remove="${p.id}" aria-label="${CR.t('c.remove', { title: CR.title(p) })}">${CR.icon('close')}</button></div></th>`)}</tr></thead>
      <tbody>${visible.map((r) => html`<tr><th scope="row">${r.name}</th>${r.cells.map((c, i) => html`<td class="${r.best.includes(i) ? 'best' : ''}">${c}${r.best.includes(i) ? html`<span class="sr"> (${CR.t('c.verdict')})</span>` : ''}</td>`)}</tr>`)}</tbody>
      ${items.length > 1 ? html`<tfoot><tr><th scope="row">${CR.t('c.verdict')}</th>${wins.map((w) => html`<td class="small">${w.length ? CR.t('c.wins', { n: w.length, v: w.join(', ') }) : ''}</td>`)}</tr></tfoot>` : ''}</table></div>
      ${items.length > 1 ? html`<p class="hint">${CR.t('c.legend')}</p>` : ''}${outline(items)}`);
  };
  CR.on('#body', 'click', '[data-remove]', (b) => set(ids().filter((id) => id !== b.dataset.remove)));
  S.on((why) => { if (['compare', 'switch', 'unlock', 'lock', 'sync'].includes(why)) show(); });
  show();
});
