/* Данные пользователя: профили в IndexedDB, по желанию зашифрованные паролем. На сервер ничего не уходит. */
(function () {
  'use strict';
  const CR = window.CR, ITER = 600000;
  const S = CR.store = { data: CR.emptyProfile(), id: null, name: '', locked: false, mode: 'memory', records: [] };
  const listeners = [], enc = new TextEncoder(), dec = new TextDecoder();
  let db = null, key = null, channel = null, saving = Promise.resolve();

  S.on = (fn) => { listeners.push(fn); };
  const emit = (why) => listeners.forEach((fn) => fn(why));

  // ---- Хранилище: IndexedDB, если его нет - localStorage, если нет и его - память вкладки ----
  const openDb = () => new Promise((resolve, reject) => {
    const r = indexedDB.open('cenaradar', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('profiles', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('blocked'));
  });
  const idb = (store, mode, fn) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
    if (mode === 'readwrite' && tx.commit) tx.commit();   // не ждем ответа: человек мог уже уйти со страницы
  });
  const local = {
    read: () => { try { return JSON.parse(localStorage.getItem('cr:store')) || { profiles: {}, meta: {} }; } catch (e) { return { profiles: {}, meta: {} }; } },
    write: (all) => localStorage.setItem('cr:store', JSON.stringify(all))
  };
  let memory = { profiles: {}, meta: {} };
  const box = {
    all: async () => (S.mode === 'idb' ? idb('profiles', 'readonly', (s) => s.getAll()) : Object.values((S.mode === 'local' ? local.read() : memory).profiles)),
    put: async (rec) => {
      if (S.mode === 'idb') return idb('profiles', 'readwrite', (s) => s.put(rec));
      const all = S.mode === 'local' ? local.read() : memory; all.profiles[rec.id] = rec;
      if (S.mode === 'local') local.write(all);
    },
    del: async (id) => {
      if (S.mode === 'idb') return idb('profiles', 'readwrite', (s) => s.delete(id));
      const all = S.mode === 'local' ? local.read() : memory; delete all.profiles[id];
      if (S.mode === 'local') local.write(all);
    },
    meta: async (k) => (S.mode === 'idb' ? idb('meta', 'readonly', (s) => s.get(k)) : (S.mode === 'local' ? local.read() : memory).meta[k]),
    setMeta: async (k, v) => {
      if (S.mode === 'idb') return idb('meta', 'readwrite', (s) => s.put(v, k));
      const all = S.mode === 'local' ? local.read() : memory; all.meta[k] = v;
      if (S.mode === 'local') local.write(all);
    }
  };
  S.meta = box.meta; S.setMeta = box.setMeta;

  // ---- Шифрование: PBKDF2 превращает пароль в ключ, AES-GCM шифрует и проверяет целостность ----
  const b64 = (buf) => { let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  CR.b64 = b64; CR.unb64 = unb64;
  S.canLock = !!(window.crypto && crypto.subtle);
  const derive = async (password, salt, iter) => {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  };
  const seal = async (k, value) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: b64(iv), box: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(value)))) };
  };
  const unseal = async (k, rec) => JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, k, unb64(rec.box))));
  // Ключ живет до закрытия вкладки, чтобы не вводить пароль на каждой странице
  const session = {
    save: async (id, k) => { try { sessionStorage.setItem('cr:key:' + id, b64(await crypto.subtle.exportKey('raw', k))); } catch (e) { /* без памяти вкладки пароль придется вводить снова */ } },
    load: async (id) => {
      try { const raw = sessionStorage.getItem('cr:key:' + id); return raw ? await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', true, ['encrypt', 'decrypt']) : null; } catch (e) { return null; }
    },
    drop: (id) => { try { sessionStorage.removeItem('cr:key:' + id); } catch (e) { /* нечего удалять */ } }
  };

  const newId = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pack = async () => {
    const old = S.records.find((r) => r.id === S.id) || {};
    const rec = { id: S.id, name: S.name, created: old.created || Date.now(), updated: Date.now() };
    return key ? Object.assign(rec, { salt: old.salt, iter: old.iter }, await seal(key, S.data)) : Object.assign(rec, { data: S.data });
  };
  const keep = async () => {
    const rec = await pack();
    S.records = S.records.filter((r) => r.id !== rec.id).concat(rec);
    await box.put(rec);
    if (channel) channel.postMessage(rec.id);
  };
  const use = async (rec) => {
    S.id = rec.id; S.name = rec.name; key = null; S.locked = false; S.protected = !!rec.box;
    if (!rec.box) { S.data = CR.cleanProfile(rec.data); return; }
    const k = await session.load(rec.id);
    try { if (!k) throw new Error('no key'); S.data = CR.cleanProfile(await unseal(k, rec)); key = k; } catch (e) { S.locked = true; S.data = CR.emptyProfile(); }
  };

  /** Данные прежней версии сайта: {товар: желаемая цена}. */
  const legacy = () => {
    const data = CR.emptyProfile();
    try {
      const old = JSON.parse(localStorage.getItem('cr:watch') || '{}');
      Object.assign(data, CR.cleanProfile({ watch: old }));
    } catch (e) { /* старых данных нет */ }
    return data;
  };

  S.ready = (async () => {
    try { db = await openDb(); S.mode = 'idb'; } catch (e) {
      try { localStorage.setItem('cr:test', '1'); localStorage.removeItem('cr:test'); S.mode = 'local'; } catch (e2) { S.mode = 'memory'; }
    }
    S.records = await box.all();
    const wanted = await box.meta('current');
    let rec = S.records.find((r) => r.id === wanted) || S.records.sort((a, b) => b.updated - a.updated)[0];
    if (!rec) {                                       // первый визит: профиль создается сам, без регистрации
      S.id = newId(); S.data = legacy(); await keep(); await box.setMeta('current', S.id);
    } else await use(rec);
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('cenaradar');
      channel.onmessage = async (e) => {              // та же страница открыта в другой вкладке
        S.records = await box.all();
        const mine = S.records.find((r) => r.id === S.id);
        if (!mine) { location.reload(); return; }
        if (e.data !== S.id) { emit('list'); return; }
        S.name = mine.name; S.protected = !!mine.box;
        if (mine.box && key) { try { S.data = CR.cleanProfile(await unseal(key, mine)); } catch (err) { S.locked = true; S.data = CR.emptyProfile(); } }
        else if (mine.box) { await use(mine); } else { key = null; S.locked = false; S.data = CR.cleanProfile(mine.data); }
        emit('sync');
      };
    }
  })();

  /** Изменить данные: fn получает профиль и правит его. Возвращает false, если профиль закрыт. */
  S.update = (fn, why) => {
    if (S.locked) { if (CR.askPassword) CR.askPassword(); return false; }
    fn(S.data);
    saving = saving.then(keep).catch((e) => { console.error(e); if (CR.toast) CR.toast(CR.t('store.fail')); });
    emit(why || 'change');
    return true;
  };
  S.saved = () => saving;

  S.unlock = async (password) => {
    const rec = S.records.find((r) => r.id === S.id);
    try {
      const k = await derive(password, unb64(rec.salt), rec.iter);
      S.data = CR.cleanProfile(await unseal(k, rec));
      key = k; S.locked = false; await session.save(S.id, k);
    } catch (e) { return false; }
    emit('unlock');
    return true;
  };
  S.lock = () => { session.drop(S.id); key = null; S.locked = true; S.data = CR.emptyProfile(); emit('lock'); };
  /** Новый пароль; пустая строка снимает защиту. */
  S.setPassword = async (password) => {
    if (S.locked) return false;
    await saving;
    const rec = S.records.find((r) => r.id === S.id);
    if (password) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      rec.salt = b64(salt); rec.iter = ITER;
      key = await derive(password, salt, ITER); await session.save(S.id, key);
    } else { key = null; session.drop(S.id); delete rec.box; }
    S.protected = !!password;
    await keep(); emit('password');
    return true;
  };
  S.rename = async (name) => { S.name = name; await keep(); emit('name'); };
  S.create = async (name) => {
    await saving;
    S.id = newId(); S.name = name; S.data = CR.emptyProfile(); key = null; S.locked = false; S.protected = false;
    await keep(); await box.setMeta('current', S.id); emit('switch');
  };
  S.switchTo = async (id) => {
    await saving;
    S.records = await box.all();
    const rec = S.records.find((r) => r.id === id);
    if (!rec) return;
    await use(rec); await box.setMeta('current', id); emit('switch');
  };
  S.remove = async (id) => {
    await saving;
    await box.del(id); session.drop(id);
    S.records = S.records.filter((r) => r.id !== id);
    if (id === S.id) {
      if (S.records.length) await S.switchTo(S.records[0].id); else { S.name = ''; await S.create(''); }
    }
    if (channel) channel.postMessage(id);
    emit('list');
  };
})();
