/* Поиск по названиям: понимает «айфон», опечатки и забытую русскую раскладку. */
(function (root) {
  'use strict';
  const CR = root.CR;
  const WORDS = { айфон: 'iphone', афон: 'iphone', айпад: 'ipad', макбук: 'macbook', эпл: 'apple', эппл: 'apple', аирподс: 'airpods',
    эирподс: 'airpods', эйрподс: 'airpods', самсунг: 'samsung', галакси: 'galaxy', гелакси: 'galaxy', гэлакси: 'galaxy',
    ультра: 'ultra', про: 'pro', макс: 'max', плюс: 'plus', эйр: 'air', аир: 'air', сяоми: 'xiaomi', ксиоми: 'xiaomi', шаоми: 'xiaomi',
    редми: 'redmi', поко: 'poco', хонор: 'honor', хуавей: 'huawei', сони: 'sony', плейстейшен: 'playstation', плейстейшн: 'playstation',
    пс5: 'ps5', иксбокс: 'xbox', нинтендо: 'nintendo', свитч: 'switch', леново: 'lenovo', асус: 'asus', асер: 'acer', лж: 'lg',
    вотч: 'watch', бадс: 'buds', таб: 'tab', смартфон: '#smartphone', смартфоны: '#smartphone', телефон: '#smartphone',
    телефоны: '#smartphone', планшет: '#tablet', планшеты: '#tablet', ноутбук: '#laptop', ноутбуки: '#laptop', ноут: '#laptop',
    наушники: '#headphones', құлаққап: '#headphones', часы: '#watch', сағат: '#watch', приставка: '#console', консоль: '#console',
    телевизор: '#tv', телевизоры: '#tv', теледидар: '#tv', phone: '#smartphone', phones: '#smartphone', headphones: '#headphones' };
  const RU = 'йцукенгшщзхъфывапролджэячсмитьбю', EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.";

  CR.normalize = (text) => String(text).toLowerCase().replace(/ё/g, 'е')
    .replace(/(\d+)\s*(gb|гб)(?![a-zа-я])/g, '$1').replace(/(\d+)\s*(tb|тб)(?![a-zа-я])/g, '$1tb')
    .replace(/[^a-z0-9а-яәғқңөұүһі#]+/g, ' ').trim();

  /** «шзрщту» -> «iphone»: слово набрали, забыв переключить клавиатуру. */
  CR.swapLayout = (word) => word.split('').map((c) => { const i = RU.indexOf(c); return i < 0 ? c : EN[i]; }).join('');

  /** Расстояние Дамерау - Левенштейна, не больше limit. */
  CR.distance = (a, b, limit) => {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
      }
      prev2 = prev; prev = row;
    }
    return prev[b.length];
  };

  const near = (word, tokens) => {
    let best = 0;
    for (const t of tokens) {
      if (t === word) return 1;
      if (t.startsWith(word)) best = Math.max(best, 0.9);
      else if (word.length > 1 && t.includes(word)) best = Math.max(best, 0.6);
      else if (word.length >= 4 && /[a-zа-я]/.test(word) && t.length >= 4) {
        const limit = word.length >= 7 ? 2 : 1;
        // модели вроде a57 и a37 различаются одной цифрой, их путать нельзя
        if (word.replace(/\D/g, '') === t.replace(/\D/g, '') && CR.distance(word, t, limit) <= limit) best = Math.max(best, 0.5);
      }
    }
    return best;
  };

  /** Товары по запросу, самые подходящие первыми. */
  CR.search = (D, query) => {
    const words = CR.normalize(query).split(' ').filter(Boolean);
    if (!words.length) return D.products.map((p) => ({ p, score: 0 }));
    const out = [];
    D.products.forEach((p) => {
      // артикулы вроде MG6J4HX берем из названий на сайтах магазинов
      const codes = CR.normalize((D.offers[p.id] || []).map((o) => o.name || '').join(' ')).split(' ').filter((t) => t.length >= 6 && /[a-z]/.test(t) && /\d/.test(t));
      const tokens = CR.normalize(p.title + ' ' + p.brand + ' ' + p.id).split(' ').concat(codes);
      let score = 0;
      const ok = words.every((w) => {
        const variants = [w, WORDS[w], CR.swapLayout(w)].filter(Boolean);
        const s = Math.max(...variants.map((v) => (v[0] === '#' ? (v.slice(1) === p.category ? 0.8 : 0) : near(v, tokens))));
        score += s;
        return s > 0;
      });
      if (ok) out.push({ p, score: score / words.length });
    });
    return out.sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title, 'ru'));
  };
})(typeof window === 'undefined' ? globalThis : window);
