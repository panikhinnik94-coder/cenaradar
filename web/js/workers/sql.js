/* Рабочий поток с SQLite: тяжелый запрос не подвешивает страницу, а слишком долгий можно оборвать. */
importScripts('../vendor/sql-wasm.js');
let db = null;
const LIMIT = 2000;

const open = async (url) => {
  const [SQL, file] = await Promise.all([initSqlJs({ locateFile: (f) => '../vendor/' + f }), fetch(url).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })]);
  db = new SQL.Database(new Uint8Array(file));
  return { size: file.byteLength, schema: schema() };
};
const rows = (sql) => { const r = db.exec(sql)[0]; return r ? r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : []; };
const schema = () => rows("SELECT name, type, sql FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name").map((t) => ({
  name: t.name, type: t.type, sql: t.sql, count: rows('SELECT count(*) AS n FROM "' + t.name + '"')[0].n,
  columns: rows('PRAGMA table_info("' + t.name + '")').map((c) => ({ name: c.name, type: c.type, pk: c.pk > 0 })),
  links: t.type === 'table' ? rows('PRAGMA foreign_key_list("' + t.name + '")').map((f) => ({ from: f.from, table: f.table, to: f.to })) : [] }));

const run = (sql) => {
  const started = performance.now(), out = [];
  for (const st of db.iterateStatements(sql)) {
    const r = { columns: st.getColumnNames(), rows: [], more: false };
    while (st.step()) { if (r.rows.length >= LIMIT) { r.more = true; break; } r.rows.push(st.get()); }
    r.changes = r.columns.length ? 0 : db.getRowsModified();
    out.push(r);
  }
  return { results: out, ms: performance.now() - started };
};
onmessage = async (e) => {
  const { id, type, value } = e.data;
  try { postMessage({ id, ok: type === 'open' ? await open(value) : run(value) }); } catch (err) { postMessage({ id, error: String(err.message || err) }); }
};
