/* Описание API: каждый адрес можно попробовать прямо на странице. */
CR.page((D) => {
  'use strict';
  const html = CR.html, base = CR.absolute(CR.base + 'api/v1/'), sample = (D.products.find((p) => D.offers[p.id].length > 2) || D.products[0]).id;
  const LIST = [['products.json', 'products'], ['products/{id}.json', 'product'], ['shops.json', 'shops'], ['changes.json', 'changes'], ['runs.json', 'runs'], ['rates.json', 'rates'], ['openapi.json', 'openapi']];
  CR.put('#list', html`<ul class="endpoints">${LIST.map(([path, key], i) => html`<li><div class="endpoint"><div><p class="code path"><span class="soft">GET</span> /api/v1/${path}</p><p>${CR.t('api.' + key)}</p>${key === 'product' ? html`<label class="field small-field"><span class="sr">${CR.t('table.product')}</span><select id="pid">${CR.options(D.products.map((p) => [p.id, CR.title(p)]), sample)}</select></label>` : ''}</div>
    <div class="row"><button type="button" class="btn line small" data-try="${i}" aria-expanded="false">${CR.t('api.try')}</button><button type="button" class="iconbtn" data-copy="${i}" aria-label="${CR.t('api.copy')}" title="${CR.t('api.copy')}">${CR.icon('copy')}</button></div></div><div id="answer-${i}"></div></li>`)}</ul>`);
  const url = (i) => base + LIST[i][0].replace('{id}', CR.$('#pid').value);
  const load = async (i) => {
    const box = CR.$('#answer-' + i);
    try {
      const r = await fetch(url(i));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const text = await r.text(), cut = text.length > 4000;
      CR.put(box, html`<pre class="code codebox" tabindex="0">${cut ? text.slice(0, 4000) + '\n…' : text}</pre>${cut ? html`<p class="hint">${CR.t('api.more', { v: CR.num(text.length / 1024) + (CR.lang === 'en' ? ' KB' : ' КБ') })}</p>` : ''}`);
    } catch (e) { CR.put(box, html`<p class="wrong">${CR.t('api.fail', { v: e.message })}</p>`); }
  };
  CR.on('#list', 'click', '[data-try]', (b) => {
    const i = +b.dataset.try, open = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', !open); b.textContent = CR.t(open ? 'api.try' : 'api.hide');
    if (open) CR.put('#answer-' + i, ''); else load(i);
  });
  CR.on('#list', 'click', '[data-copy]', (b) => CR.copy(url(+b.dataset.copy)));
  CR.$('#pid').onchange = () => { if (CR.$('#answer-1').innerHTML) load(1); };

  const CODE = {
    Python: 'import json\nfrom urllib.request import urlopen\n\nwith urlopen("' + base + 'products.json") as r:\n    products = json.load(r)["products"]\n\nproducts = [p for p in products if p["best_price"]]\nproducts.sort(key=lambda p: -p["spread"])\nfor p in products[:10]:\n    print(p["title"], p["best_price"], p["spread"])',
    JavaScript: "const r = await fetch('" + base + "products.json');\nconst { products } = await r.json();\n\nproducts\n  .filter((p) => p.best_price)\n  .sort((a, b) => b.spread - a.spread)\n  .slice(0, 10)\n  .forEach((p) => console.log(p.title, p.best_price, p.spread));",
    curl: 'curl -s ' + base + "products.json \\\n  | jq -r '.products | map(select(.best_price)) | sort_by(-.spread) | .[:10][]\n      | [.title, .best_price, .spread] | @tsv'"
  };
  let lang = 'Python';
  const code = () => { CR.put('#langs', Object.keys(CODE).map((k) => html`<button type="button" data-lang="${k}" data-key="lang-${k}" aria-pressed="${k === lang ? 'true' : 'false'}">${k}</button>`)); CR.$('#code').textContent = CODE[lang]; };
  CR.on('#langs', 'click', 'button', (b) => { lang = b.dataset.lang; code(); });
  CR.$('#copy').onclick = () => CR.copy(CODE[lang]);
  code();
});
