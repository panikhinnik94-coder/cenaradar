/* Логика сайта: node --test web/tests/*.test.js */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { CR, offer, product, make } = require('./helpers.js');
const eq = assert.deepEqual;

test('формы слова при числе', () => {
  const f = 'магазин;магазина;магазинов';
  eq([1, 2, 5, 11, 21, 104, 0].map((n) => CR.plural(n, f, 'ru')), ['магазин', 'магазина', 'магазинов', 'магазинов', 'магазин', 'магазина', 'магазинов']);
  eq([CR.plural(1, 'shop;shops', 'en'), CR.plural(3, 'shop;shops', 'en'), CR.plural(3, 'дүкен', 'kk')], ['shop', 'shops', 'дүкен']);
});
test('деления шкалы круглые', () => {
  eq(CR.ticks(259990, 339990, 5).list, [260000, 280000, 300000, 320000]);
  eq(CR.ticks(0, 0, 4).list.length > 1, true);
});
test('время считается по Казахстану', () => {
  assert.equal(CR.day(CR.ms('2026-12-24T23:30:00+05:00')), '2026-12-24');
  assert.equal(CR.ms('2026-12-24T10:00'), CR.ms('2026-12-24T10:00:00+05:00'));
});

test('лучшая цена ищется среди свежих предложений в наличии', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 500000, { av: 'out_of_stock' }), offer('x', 'c', 550000, { fresh: 0 }), offer('y', 'a', 300000), offer('y', 'b', 270000), offer('y', 'c', 270000)]);
  assert.equal(D.sum.x.best.shop, 'a');
  eq([D.sum.x.spread, D.sum.x.list.length], [0, 3]);
  eq([D.sum.y.min, D.sum.y.spread, D.sum.y.pct, D.sum.y.tied], [270000, 30000, 10, ['b', 'c']]);
  assert.equal(D.sum.z.best, null);
});
test('если товара нет нигде, показываем последнюю цену и помечаем это', () => {
  const s = make([offer('x', 'a', 600000, { av: 'out_of_stock' })]).sum.x;
  eq([s.best.price, s.soldOut], [600000, true]);
});

const H = { 'x:a': [['2026-10-01T10:00', '2026-11-01T10:00', 700000, 1], ['2026-11-01T10:00', '2026-12-24T10:00', 600000, 1, 750000]], 'x:b': [['2026-10-01T10:00', '2026-12-24T10:00', 650000, 1]] };
test('история лучшей цены и ее изменение', () => {
  const D = make([offer('x', 'a', 600000, { old: 750000 }), offer('x', 'b', 650000)], H);
  eq(CR.bestSeries(D, 'x').map((p) => [CR.day(p.t), p.price]), [['2026-10-01', 650000], ['2026-11-01', 600000]]);
  const c = CR.changeFor(D, 'x', 60);
  eq([c.from, c.to, c.pct], [650000, 600000, -7.7]);
});
test('оценка цены появляется, только когда данных достаточно', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 650000)], H);
  assert.equal(CR.verdict(D, 'x', 90).level, 'lowest');
  const short = make([offer('y', 'a', 300000)], { 'y:a': [['2026-12-20T10:00', '2026-12-24T10:00', 300000, 1]] });
  assert.equal(CR.verdict(short, 'y', 90).level, 'few');
  assert.equal(CR.verdict(short, 'z', 90).level, 'none');
});
test('проверка зачеркнутой цены', () => {
  const D = make([offer('x', 'a', 600000, { old: 750000 }), offer('x', 'b', 650000)], H), c = CR.checkDiscount(D, D.offers.x[0]);
  eq([c.claimed, c.seen, c.highest.price, c.real, c.market], [20, null, 700000, 14.3, 650000]);
  const honest = make([offer('x', 'a', 600000, { old: 700000 })], H);
  assert.equal(CR.checkDiscount(honest, honest.offers.x[0]).seen.price, 700000);
  assert.equal(CR.checkDiscount(D, D.offers.x[1]), null);
});
test('рассрочка', () => eq(CR.installment(120000, 12, 10), { total: 132000, monthly: 11000, extra: 12000 }));

test('поиск понимает русские названия, опечатки и чужую раскладку', () => {
  const D = make([]), ids = (q) => CR.search(D, q).map((x) => x.p.id);
  eq(ids('айфон 17'), ['x']);
  eq(ids('шзрщту'), ['x']);
  eq(ids('самсунг a57'), ['y']);
  eq(ids('galxy a37'), ['z']);
  eq(ids('a5'), ['y']);
  eq(ids('пылесос'), []);
  const named = make([offer('x', 'a', 1, { name: 'Смартфон Apple iPhone 17 256GB Black (MG6J4HX/A)' })]);
  eq(CR.search(named, 'mg6j4hx').map((x) => x.p.id), ['x']);
  assert.equal(ids('смартфон').length, 3);
});
test('фильтры каталога', () => {
  const D = make([offer('x', 'a', 600000), offer('y', 'a', 300000), offer('y', 'b', 270000), offer('z', 'b', 200000, { av: 'out_of_stock' })]);
  const ids = (f) => CR.catalog(D, f).map((r) => r.p.id);
  eq(ids({}), ['y', 'z', 'x']);
  eq(ids({ sort: 'cheap' }), ['z', 'y', 'x']);
  eq(ids({ stock: true, sort: 'dear' }), ['x', 'y']);
  eq(ids({ max: 300000, sort: 'cheap' }), ['z', 'y']);
  eq(ids({ shops: ['b'], brands: ['Samsung'], stock: true }), ['y']);
  eq(ids({ specs: { battery: { min: 4000 } }, sort: 'name' }), ['z', 'y']);
  eq(ids({ specs: { battery: [3600] } }), ['x']);
  eq(ids({ deal: true }), ['y']);
});

test('корзина учитывает доставку', () => {
  const D = make([offer('x', 'a', 100000), offer('x', 'b', 101000), offer('y', 'a', 52000), offer('y', 'b', 50000)]), items = [{ product: 'x', qty: 1 }, { product: 'y', qty: 2 }];
  const free = CR.basketPlans(D, items, {});
  eq([free.best.total, free.best.shops.length], [200000, 2]);
  const paid = CR.basketPlans(D, items, { a: { cost: 3000 }, b: { cost: 2000, free: 150000 } });
  eq([paid.best.total, paid.best.shops], [201000, ['b']]);
  eq(CR.basketPlans(D, [{ product: 'z', qty: 1 }], {}).missing, ['z']);
});
test('если одного магазина мало, предлагаем ближайший', () => {
  const D = make([offer('x', 'a', 100000), offer('y', 'b', 50000)]), r = CR.basketPlans(D, [{ product: 'x', qty: 1 }, { product: 'y', qty: 1 }], {});
  eq([r.single.length, r.best.shops.sort(), r.nearest[0].absent.length], [0, ['a', 'b'], 1]);
});

test('подбор: важность качеств меняет порядок', () => {
  const D = make([offer('x', 'a', 600000), offer('y', 'a', 300000), offer('z', 'a', 250000)]);
  const first = (weights, thrift) => CR.pick(D, { category: 'smartphone', max: 700000, weights, thrift })[0].p.id;
  assert.equal(first({ light: 3 }, 0), 'x');
  assert.equal(first({ camera: 3 }, 0), 'y');
  assert.equal(first({}, 1), 'z');
  const z = CR.pick(D, { category: 'smartphone', weights: { camera: 2, battery: 1 } }).find((r) => r.p.id === 'z');
  eq([z.full, z.parts.find((p) => p.id === 'camera').score], [false, null]);
  assert.ok(z.quality > 0 && z.quality < 1);                         // вместо пробела среднее, а не ноль и не максимум
  eq(CR.qualities(D, 'tv'), []);
});

test('набор под общий бюджет', () => {
  const D = make([offer('x', 'a', 600000), offer('y', 'a', 300000), offer('z', 'b', 250000), offer('w', 'a', 50000), offer('v', 'b', 90000)], {}, {
    products: make([]).products.concat([product('w', 'Наушники 1', 'Apple', { category: 'headphones', specs: { weight: 60 } }), product('v', 'Наушники 2', 'Sony', { category: 'headphones', specs: { weight: 40 } })]) });
  const kit = (max, brands) => CR.kit(D, { categories: ['smartphone', 'headphones'], max, brands });
  assert.equal(kit(200000).min, 300000);
  eq(kit(200000).sets, []);
  const all = kit(1000000), names = (s) => s.items.map((i) => i.p.id);
  eq(names(all.sets[0]), ['z', 'w']);                                   // первый набор самый дешевый
  all.sets.forEach((s, i) => { if (i) assert.ok(s.total > all.sets[i - 1].total && s.score > all.sets[i - 1].score); });
  assert.ok(kit(400000).sets.every((s) => s.total <= 400000));
  eq(kit(1000000, ['Samsung']).empty, ['headphones']);
  const kinds = CR.kitChoices(all.sets).map((c) => c.kind);
  eq([kinds[0], kinds[kinds.length - 1]], ['best', 'cheap']);
  eq(CR.kitChoices([]), []);
});
test('два магазина лицом к лицу', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 660000), offer('y', 'a', 300000), offer('y', 'b', 270000), offer('z', 'a', 200000), offer('z', 'b', 210000, { av: 'out_of_stock' })]), d = CR.duel(D, 'a', 'b');
  eq(d.rows.map((r) => [r.p.id, r.diff]), [['x', 60000], ['y', -30000]]);
  eq([d.a, d.b, d.same, d.sumA, d.sumB], [1, 1, 0, 900000, 930000]);
  eq(CR.duel(D, 'a', 'c').rows, []);
});
test('рейтинг магазинов и карта цен', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 660000), offer('y', 'a', 300000), offer('y', 'b', 270000)]), board = CR.shopBoard(D);
  eq(board.filter((b) => b.inStock).map((b) => [b.shop.id, b.over, b.best]), [['b', 5, 1], ['a', 5.6, 1]]);
  const heat = CR.heat(D);
  eq(heat.rows.find((r) => r.p.id === 'x').cells.map((c) => c && c.pct), [0, 10, null]);
});
test('индекс цен не прыгает, когда в каталог добавляют товар', () => {
  const D = make([offer('x', 'a', 90000), offer('y', 'a', 500000)], { 'x:a': [['2026-12-01T10:00', '2026-12-10T10:00', 100000, 1], ['2026-12-10T10:00', '2026-12-24T10:00', 90000, 1]], 'y:a': [['2026-12-05T10:00', '2026-12-24T10:00', 500000, 1]] });
  eq(CR.priceIndex(D, {}).map((p) => p.value), [100, 100, 95, 95]);
  const cheaper = make([offer('x', 'a', 100000), offer('x', 'b', 70000)], { 'x:a': [['2026-12-01T10:00', '2026-12-24T10:00', 100000, 1]], 'x:b': [['2026-12-10T10:00', '2026-12-20T10:00', 70000, 1], ['2026-12-20T10:00', '2026-12-24T10:00', 63000, 1]] });
  eq(CR.priceIndex(cheaper, {}).map((p) => p.value), [100, 100, 90, 90]);           // новый магазин дешевле, но цены не падали
});

test('уведомления приходят один раз', () => {
  const events = [{ id: 7, product: 'x', shop: 'a', at: '2026-12-24T09:00:00+05:00', kind: 'price_down', was: 650000, now: 600000 }];
  const D = make([offer('x', 'a', 600000)], {}, { events }), me = CR.cleanProfile({ watch: { x: { target: 610000, any: true, at: 1 } } });
  const first = CR.findAlerts(D, me);
  eq(first.map((m) => m.kind).sort(), ['hit', 'price_down']);
  me.inbox = first;
  eq(CR.findAlerts(D, me), []);
});
test('сохраненный поиск сообщает о новых моделях один раз', () => {
  const D = make([offer('y', 'a', 300000), offer('z', 'b', 250000)]);
  const me = CR.cleanProfile({ searches: [{ name: 'Samsung до 300 000', query: '?b=Samsung&max=300000', notify: true, known: ['y'] }, { name: 'Без уведомлений', query: '?b=Samsung' }, { name: 'Перенесен', query: '?b=Samsung', notify: true }] });
  const fresh = CR.findAlerts(D, me);
  eq(fresh.map((m) => [m.kind, m.product, m.price, m.search]), [['search', 'z', 250000, 'Samsung до 300 000']]);
  CR.receive(D, me, fresh);
  eq(me.searches.map((s) => s.known), [['y', 'z'], null, ['z', 'y']]);  // перенесенный поиск сначала запоминает, что уже есть
  me.inbox = [];                                                        // ящик очистили, а повторять все равно не нужно
  eq(CR.findAlerts(D, me), []);
  eq(CR.readFilter('?c=tv&b=LG,Sony&s.screen=55&max=300000').specs, { screen: [55] });
});
test('данные прежней версии и мусор не ломают профиль', () => {
  const p = CR.cleanProfile({ watch: { x: 500000, y: -1, z: { target: '1e5' } }, basket: { x: '2', y: 0 }, compare: [1, 'x'], purchases: [{ id: 1, product: 'x', price: 5 }, null] });
  eq([p.watch, p.basket, p.compare, p.purchases.length], [{ x: { target: 500000, any: false, at: 0 }, z: { target: 100000, any: false, at: 0 } }, { x: 2 }, ['x'], 1]);
  eq(CR.cleanProfile('мусор'), CR.emptyProfile());
});
test('объединение двух устройств', () => {
  const a = { watch: { x: { target: 1, at: 5 } }, favorites: { x: 1 }, purchases: [{ id: 'p', product: 'x', price: 9, date: '2026-12-01' }] };
  const b = { watch: { x: { target: 2, at: 9 }, y: { target: 3, at: 1 } }, favorites: { y: 2 }, purchases: [{ id: 'p', product: 'x', price: 9, date: '2026-12-01' }] };
  const m = CR.mergeProfiles(a, b);
  eq([m.watch.x.target, m.watch.y.target, Object.keys(m.favorites).sort(), m.purchases.length], [2, 3, ['x', 'y'], 1]);
});
test('сколько сэкономлено на покупке', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 650000)], H), r = CR.purchaseReport(D, [{ id: '1', product: 'x', shop: 'a', price: 610000, date: '2026-12-10' }]);
  eq([r.spent, r.saved, r.rows[0].fell], [610000, 40000, 10000]);
});

test('QR-код правильного размера и с метками по углам', () => {
  const m = CR.qr('https://example.kz/');
  assert.equal((m.length - 17) % 4, 0);
  eq([m[0][0], m[0][m.length - 1], m[m.length - 1][0], m[7][7]].map(Boolean), [true, true, true, false]);
  assert.equal(CR.qr('x'.repeat(4000)), null);
});
test('демонстрационная история помечена и повторяется', () => {
  const D = make([offer('x', 'a', 600000), offer('x', 'b', 650000)]), one = CR.demo(D.raw, 60), two = CR.demo(D.raw, 60);
  assert.equal(one.data.demo, true);
  eq(one.history, two.history);
});

const root = path.join(__dirname, '..', '..'), read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
test('панель сохраняет каталог в том же виде, что и сборщик', () => {
  const text = read('config/catalog.json');
  assert.equal(CR.catalogText(JSON.parse(text)), text);
});
test('проверка каталога в панели', () => {
  const catalog = JSON.parse(read('config/catalog.json')), shops = JSON.parse(read('config/shops.json'));
  eq(CR.validateCatalog(catalog, shops), []);
  const bad = Object.assign({}, catalog.products[0], { id: 'Плохой код', match: [], urls: { technodom: 'https://evil.example/p/1' }, specs: { ram: '8 ГБ' } });
  eq(CR.validateCatalog(Object.assign({}, catalog, { products: [bad] }), shops).map((e) => e.code), ['id', 'match', 'number', 'url']);
});
test('подсказки для новой модели', () => {
  eq(CR.guessMatch('Apple iPhone 17, 256 ГБ', 'Apple'), ['iphone', '17', '256']);
  eq(CR.guessMatch('Samsung Galaxy A57, 8/256 ГБ', 'Samsung'), ['galaxy', 'a57', '256']);
  eq(CR.guessMatch('Honor 700, 8/256 ГБ', 'Honor'), ['honor', '700', '256']);
  assert.equal(CR.guessId('Apple iPhone 17, 256 ГБ', ['apple-iphone-17-256']), 'apple-iphone-17-256-2');
});
test('разбор заявки посетителя', () => {
  const shops = JSON.parse(read('config/shops.json'));
  const r = CR.parseRequest('### Название модели\n\nHonor 600\n\n### Ссылки на магазины\n\nhttps://www.technodom.kz/p/honor-600\nhttps://evil.example/x\nhttps://evrika.com/catalog/honor/p1\n\n### Что еще стоит знать\n\n_No response_', shops);
  eq(r, { title: 'Honor 600', urls: { technodom: 'https://www.technodom.kz/p/honor-600', evrika: 'https://evrika.com/catalog/honor/p1' } });
});
