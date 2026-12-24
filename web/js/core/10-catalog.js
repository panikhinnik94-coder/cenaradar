/* Каталог для админ-панели: те же правила и тот же вид файла, что у сборщика (radar/catalog.py, radar/discover.py). */
(function (root) {
  'use strict';
  const CR = root.CR;
  const host = (url) => { try { return new URL(url).host.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
  CR.shopByUrl = (shops, url) => shops.find((s) => host(s.site) === host(url)) || null;

  /** Список ошибок; пустой, если каталог можно сохранять. */
  CR.validateCatalog = (catalog, shopList) => {
    const errors = [], shops = Object.fromEntries(shopList.map((s) => [s.id, s])), categories = new Set(catalog.categories.map((c) => c.id));
    const specs = Object.fromEntries(catalog.specs.map((s) => [s.id, s])), ids = new Set(), urls = {};
    const add = (id, code, value) => errors.push({ id, code, value: value === undefined ? '' : String(value) });
    catalog.products.forEach((p) => {
      const id = p.id || '?';
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) add(id, 'id');
      if (ids.has(id)) add(id, 'twice');
      ids.add(id);
      ['title', 'brand'].forEach((f) => { if (!String(p[f] || '').trim()) add(id, f); });
      if (!categories.has(p.category)) add(id, 'category', p.category);
      if (!(p.match || []).length) add(id, 'match');
      (p.match || []).filter((w) => (p.exclude || []).includes(w)).forEach((w) => add(id, 'both', w));
      Object.entries(p.specs || {}).forEach(([s, v]) => { if (!specs[s]) add(id, 'spec', s); else if (specs[s].kind !== 'text' && typeof v !== 'number') add(id, 'number', s); });
      Object.entries(p.urls || {}).forEach(([shop, url]) => {
        if (!shops[shop]) add(id, 'shop', shop); else if (!url.startsWith('https://') || host(url) !== host(shops[shop].site)) add(id, 'url', url);
        if (urls[url]) add(id, 'sameurl', urls[url]);
        urls[url] = id;
      });
    });
    return errors;
  };

  /** JSON с пробелами после запятых и двоеточий, как его пишет Python. */
  const dump = (v) => (Array.isArray(v) ? '[' + v.map(dump).join(', ') + ']'
    : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + dump(x)).join(', ') + '}' : JSON.stringify(v));

  /** Текст config/catalog.json: одна запись занимает одну строку, поэтому в истории видно каждую правку. */
  CR.catalogText = (c) => {
    const lists = ['categories', 'specs'].map((k) => '"' + k + '": [\n  ' + c[k].map(dump).join(',\n  ') + '\n]');
    const items = c.products.map((p) => {
      const head = {};
      ['id', 'title', 'brand', 'category', 'added'].forEach((k) => { if (p[k]) head[k] = p[k]; });
      const urls = Object.entries(p.urls || {}).map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',\n            ');
      return '  {' + [dump(head).slice(1, -1), '"match": ' + dump(p.match) + ', "exclude": ' + dump(p.exclude || []), '"specs": ' + dump(p.specs || {}), '"urls": {' + urls + '}'].join(',\n   ') + '}';
    });
    return '{\n' + lists.concat('"products": [\n' + items.join(',\n') + '\n]').join(',\n') + '\n}\n';
  };

  /** Что изменилось: добавленные, измененные и убранные товары. */
  CR.catalogDiff = (before, after) => {
    const a = new Map(before.products.map((p) => [p.id, p])), b = new Map(after.products.map((p) => [p.id, p]));
    return { added: [...b.keys()].filter((id) => !a.has(id)), removed: [...a.keys()].filter((id) => !b.has(id)),
      changed: [...b.keys()].filter((id) => a.has(id) && dump(a.get(id)) !== dump(b.get(id))) };
  };

  /** Слова для проверки модели из названия: «Apple iPhone 17, 256 ГБ» -> iphone, 17, 256. Бренд остается, если без него одни числа. */
  CR.guessMatch = (title, brand) => {
    const own = String(brand || '').toLowerCase().split(/\s+/).filter(Boolean), skip = new Set('смартфон планшет ноутбук наушники часы телевизор консоль колонка гб тб gb tb мм mm дюйм wi fi'.split(' '));
    const words = CR.uniq(String(title).toLowerCase().replace(/(\d+)\s*\/\s*(\d+)\s*(гб|gb)/g, '$2').replace(/(\d+)\s*(гб|gb)/g, '$1').replace(/[^a-zа-я0-9]+/g, ' ').trim().split(' ').filter((w) => w && !skip.has(w))), short = words.filter((w) => !own.includes(w));
    return short.some((w) => /[a-zа-я]/.test(w)) ? short : words;
  };
  CR.guessId = (title, taken) => {
    const base = String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'model';
    let id = base, n = 2;
    while (taken.includes(id)) id = base + '-' + n++;
    return id;
  };

  /** Заявка из Issues: название и ссылки, которые прислал посетитель. */
  CR.parseRequest = (body, shops) => {
    const text = String(body || ''), part = (name) => { const m = text.match(new RegExp('###\\s*' + name + '[^\\n]*\\n+([\\s\\S]*?)(?=\\n###|$)', 'i')); return m ? m[1].trim() : ''; };
    const urls = {};
    (text.match(/https:\/\/[^\s<>"')\]]+/g) || []).forEach((u) => { const s = CR.shopByUrl(shops, u); if (s && !urls[s.id]) urls[s.id] = u; });
    const title = part('Название') || part('Модель');
    return { title: title === '_No response_' ? '' : title.split('\n')[0].slice(0, 120), urls };
  };
})(typeof window === 'undefined' ? globalThis : window);
