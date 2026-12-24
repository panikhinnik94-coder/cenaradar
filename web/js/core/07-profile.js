/* Данные пользователя: что хранится, как объединяется с копией и какие уведомления положены. */
(function (root) {
  'use strict';
  const CR = root.CR;

  CR.emptyProfile = () => ({ v: 1, watch: {}, favorites: {}, compare: [], basket: {}, delivery: {}, notes: {}, purchases: [],
    searches: [], recent: [], inbox: [], seen: null, alertsAt: null,
    settings: { notify: false, currency: 'KZT', view: 'labels' } });

  /** Приводит сохраненные данные к текущему виду: отбрасывает мусор и добавляет недостающее. */
  CR.cleanProfile = (raw) => {
    const base = CR.emptyProfile(), out = Object.assign({}, base);
    if (!raw || typeof raw !== 'object') return base;
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}), arr = (v) => (Array.isArray(v) ? v : []);
    Object.entries(obj(raw.watch)).forEach(([id, w]) => {
      const target = Math.round(Number(w && typeof w === 'object' ? w.target : w));
      if (target > 0) out.watch[id] = { target, any: !!(w && w.any), at: (w && w.at) || 0 };
    });
    Object.entries(obj(raw.favorites)).forEach(([id, at]) => { if (at) out.favorites[id] = Number(at) || 1; });
    Object.entries(obj(raw.basket)).forEach(([id, n]) => { const q = Math.round(Number(n)); if (q > 0) out.basket[id] = Math.min(q, 99); });
    Object.entries(obj(raw.delivery)).forEach(([id, d]) => { if (d && Number(d.cost) >= 0) out.delivery[id] = { cost: Number(d.cost) || 0, free: Number(d.free) || 0 }; });
    Object.entries(obj(raw.notes)).forEach(([id, text]) => { if (String(text).trim()) out.notes[id] = String(text).slice(0, 2000); });
    out.compare = arr(raw.compare).filter((x) => typeof x === 'string').slice(0, 4);
    out.recent = arr(raw.recent).filter((x) => typeof x === 'string').slice(0, 12);
    out.purchases = arr(raw.purchases).filter((p) => p && p.id && p.product && Number(p.price) > 0)
      .map((p) => ({ id: String(p.id), product: String(p.product), shop: p.shop || null, price: Math.round(Number(p.price)), date: String(p.date).slice(0, 10) }));
    out.searches = arr(raw.searches).filter((s) => s && s.name && typeof s.query === 'string').slice(0, 30)
      .map((s) => ({ name: String(s.name).slice(0, 80), query: s.query, notify: !!s.notify, known: Array.isArray(s.known) ? s.known.filter((x) => typeof x === 'string') : null }));
    out.inbox = arr(raw.inbox).filter((m) => m && m.id && m.product).slice(0, 100);
    out.settings = Object.assign({}, base.settings, obj(raw.settings));
    out.seen = raw.seen || null; out.alertsAt = raw.alertsAt || null;
    return out;
  };

  /** Объединяет две копии (например, с телефона и компьютера). При споре побеждает более новая запись. */
  CR.mergeProfiles = (a, b) => {
    a = CR.cleanProfile(a); b = CR.cleanProfile(b);
    const out = CR.cleanProfile(a);
    Object.entries(b.watch).forEach(([id, w]) => { if (!out.watch[id] || out.watch[id].at < w.at) out.watch[id] = w; });
    Object.entries(b.favorites).forEach(([id, at]) => { out.favorites[id] = Math.max(at, out.favorites[id] || 0); });
    Object.entries(b.basket).forEach(([id, n]) => { out.basket[id] = Math.max(n, out.basket[id] || 0); });
    out.delivery = Object.assign({}, b.delivery, a.delivery);
    out.notes = Object.assign({}, b.notes, a.notes);
    out.compare = CR.uniq(a.compare.concat(b.compare)).slice(0, 4);
    out.recent = CR.uniq(a.recent.concat(b.recent)).slice(0, 12);
    const byId = (list) => [...new Map(list.map((x) => [x.id, x])).values()];
    out.purchases = byId(b.purchases.concat(a.purchases)).sort((x, y) => (x.date < y.date ? 1 : -1));
    out.searches = [...new Map(b.searches.concat(a.searches).map((s) => [s.name, s])).values()];
    out.inbox = byId(b.inbox.concat(a.inbox)).sort((x, y) => y.at - x.at).slice(0, 100);
    return out;
  };

  /** Модели, которые подходят под сохраненный поиск. */
  CR.searchMatches = (D, profile, search) => CR.filtered(D, CR.readFilter(search.query), profile.favorites).map((r) => r.p.id);

  /**
   * Новые уведомления: желаемые цены, события по отслеживаемым товарам после прошлой проверки
   * и модели, которые впервые подошли под сохраненный поиск. Сам ничего не сохраняет.
   */
  CR.findAlerts = (D, profile) => {
    const out = [], since = profile.alertsAt || 0, sent = new Set(profile.inbox.map((m) => m.id));
    Object.entries(profile.watch).forEach(([pid, w]) => {
      const s = D.sum[pid];
      if (!s || !s.best) return;
      const st = CR.watchStatus(w.target, s), hitId = 'hit:' + pid + ':' + w.target + ':' + s.best.price;
      if (st.state === 'hit' && !s.outdated && !sent.has(hitId)) {
        out.push({ id: hitId, product: pid, kind: 'hit', at: D.now, price: s.best.price, target: w.target, shop: s.best.shop });
      }
      if (!w.any) return;
      D.events.filter((e) => e.product === pid && (e.kind === 'price_down' || e.kind === 'in_stock') && CR.ms(e.at) > Math.max(since, w.at || 0))
        .forEach((e) => {
          const id = 'event:' + e.id;
          if (!sent.has(id)) out.push({ id, product: pid, kind: e.kind, at: CR.ms(e.at), price: e.now, was: e.was, shop: e.shop });
        });
    });
    profile.searches.filter((q) => q.notify && q.known).forEach((q) => CR.searchMatches(D, profile, q).forEach((pid) => {
      const id = 'search:' + q.name + ':' + pid, best = D.sum[pid].best;
      if (best && !q.known.includes(pid) && !sent.has(id)) out.push({ id, product: pid, kind: 'search', at: D.now, price: best.price, shop: best.shop, search: q.name });
    }));
    return out.sort((a, b) => b.at - a.at);
  };

  /** Кладет уведомления в профиль и запоминает, о каких моделях уже сказано. */
  CR.receive = (D, profile, fresh) => {
    profile.inbox = fresh.map((m) => Object.assign({ read: false }, m)).concat(profile.inbox).slice(0, 100);
    profile.searches.forEach((q) => { if (q.notify) q.known = CR.uniq((q.known || []).concat(CR.searchMatches(D, profile, q))); });
    profile.alertsAt = D.now;
  };

  /** Покупки: сколько сэкономлено против самого дорогого предложения в день покупки и что с ценой сейчас. */
  CR.purchaseReport = (D, purchases) => {
    const rows = purchases.map((b) => {
      const h = (D.history || {})[b.product], t = CR.ms(b.date + 'T23:59');
      const then = h ? Object.values(h).map((l) => CR.pointAt(l, t)).filter((p) => p && p.av === 'in_stock').map((p) => p.price) : [];
      const max = then.length ? Math.max(...then) : null, now = D.sum[b.product] && D.sum[b.product].best;
      return { b, product: D.product[b.product] || null, max, saved: max && max > b.price ? max - b.price : 0,
        now: now ? now.price : null, fell: now && now.price < b.price ? b.price - now.price : 0 };
    });
    return { rows, spent: CR.sum(rows.map((r) => r.b.price)), saved: CR.sum(rows.map((r) => r.saved)) };
  };
})(typeof window === 'undefined' ? globalThis : window);
