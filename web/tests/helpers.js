/* Общее для тестов: загрузка логики сайта и маленький набор данных. */
'use strict';
const fs = require('fs'), path = require('path');
const core = path.join(__dirname, '..', 'js', 'core');
fs.readdirSync(core).sort().forEach((f) => require(path.join(core, f)));
const CR = globalThis.CR;

const offer = (product, shop, price, extra) => Object.assign({ product, shop, url: 'https://' + shop + '.kz/p/' + product, name: product, price, old: null,
  av: 'in_stock', ret: null, status: 'ok', checked: '2026-12-24T10:00:00+05:00', ok: '2026-12-24T10:00:00+05:00', fresh: 1 }, extra);
const product = (id, title, brand, extra) => Object.assign({ id, title, brand, category: 'smartphone', added: '2026-12-01', specs: {} }, extra);
const make = (offers, history, extra) => CR.dataset(Object.assign({
  updated: '2026-12-24T10:00:00+05:00', since: '2026-09-01T10:00:00+05:00', demo: false, rates: null, runs: [], errors: [], events: [],
  shops: ['a', 'b', 'c'].map((id) => ({ id, name: 'Магазин ' + id, site: 'https://' + id + '.kz', status: 'active', note: {} })),
  categories: [{ id: 'smartphone', ru: 'Смартфоны', kk: '', en: '' }],
  specs: [{ id: 'battery', ru: 'Батарея', unit: 'mah', kind: 'number', better: 'high' }, { id: 'weight', ru: 'Вес', unit: 'g', kind: 'number', better: 'low' },
    { id: 'camera', ru: 'Камера', unit: 'mp', kind: 'number', better: 'high' }, { id: 'os', ru: 'Система', unit: null, kind: 'text', better: 'none' }],
  products: [product('x', 'Apple iPhone 17, 256 ГБ', 'Apple', { specs: { battery: 3600, weight: 170, camera: 48 } }),
    product('y', 'Samsung Galaxy A57, 8/256 ГБ', 'Samsung', { specs: { battery: 5000, weight: 200, camera: 50 } }),
    product('z', 'Samsung Galaxy A37, 8/256 ГБ', 'Samsung', { specs: { battery: 5000, weight: 190 } })],
  offers }, extra), history || {});
module.exports = { CR, offer, product, make, near: (a, b) => Math.abs(a - b) < 1e-6 };
