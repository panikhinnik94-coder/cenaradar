/* Подбор по бюджету: баллы считаются только по характеристикам с карточек товаров. */
(function (root) {
  'use strict';
  const CR = root.CR;

  // Что важно покупателю и какие характеристики за это отвечают (с долей каждой)
  CR.CRITERIA = {
    smartphone: { battery: { battery: 1 }, camera: { camera: 0.7, front: 0.3 }, screen: { screen: 0.6, refresh: 0.4 },
      memory: { storage: 0.6, ram: 0.4 }, light: { weight: 0.6, thickness: 0.4 } },
    tablet: { screen: { screen: 0.7, refresh: 0.3 }, battery: { battery: 1 }, memory: { storage: 0.6, ram: 0.4 }, light: { weight: 0.7, thickness: 0.3 } },
    laptop: { memory: { ram: 0.5, storage: 0.5 }, screen: { screen: 1 }, smooth: { refresh: 1 }, light: { weight: 1 }, battery: { hours: 0.6, battery: 0.4 } },
    headphones: { quiet: { noise: 1 }, battery: { hours: 0.6, hours_case: 0.4 }, light: { weight: 1 } },
    speaker: { loud: { power: 1 }, battery: { hours: 0.7, battery: 0.3 }, light: { weight: 1 } },
    watch: { battery: { hours: 0.6, battery: 0.4 }, screen: { screen: 0.6, case_size: 0.4 }, light: { weight: 0.7, thickness: 0.3 } },
    console: { memory: { storage: 1 }, light: { weight: 1 } },
    tv: { screen: { screen: 1 }, smooth: { refresh: 1 }, loud: { power: 1 }, ports: { hdmi: 1 } }
  };
  const PREFER = { screen: 'high', case_size: 'high', battery: 'high' };

  CR.criteria = (category) => CR.CRITERIA[category] || CR.CRITERIA.smartphone;

  /** Положение значения между худшим и лучшим в категории: от 0 до 1. */
  const scale = (D, category) => {
    const items = D.products.filter((p) => p.category === category), out = {};
    D.raw.specs.filter((s) => s.kind !== 'text').forEach((s) => {
      const vals = items.map((p) => p.specs[s.id]).filter((v) => typeof v === 'number');
      if (vals.length > 1) out[s.id] = { min: Math.min(...vals), max: Math.max(...vals), low: (PREFER[s.id] || s.better) === 'low' };
    });
    return (id, v) => {
      const r = out[id];
      if (!r || typeof v !== 'number' || r.max === r.min) return null;
      const x = (v - r.min) / (r.max - r.min);
      return r.low ? 1 - x : x;
    };
  };

  /** Оценка модели по каждому качеству и среднее по категории; качества, по которым нет данных, пропускаются. */
  const rate = (D, category) => {
    const crit = CR.criteria(category), norm = scale(D, category), items = D.products.filter((p) => p.category === category), usual = {};
    const part = (c, p) => {
      const vals = Object.entries(crit[c]).map(([id, k]) => [norm(id, p.specs[id]), k, id]).filter((x) => x[0] !== null);
      return vals.length ? { score: CR.sum(vals.map((x) => x[0] * x[1])) / CR.sum(vals.map((x) => x[1])), specs: vals.map((x) => x[2]) } : null;
    };
    Object.keys(crit).forEach((c) => { const all = items.map((p) => part(c, p)).filter(Boolean); if (all.length) usual[c] = CR.sum(all.map((x) => x.score)) / all.length; });
    return { part, usual };
  };
  /** Качества, по которым модели категории можно сравнить. */
  CR.qualities = (D, category) => Object.keys(rate(D, category).usual);

  /**
   * weights: {battery: 0..3, camera: 0..3, ...}. Если характеристики нет на карточке, вместо нее
   * берется среднее по категории: пробел в описании не делает модель ни лучше, ни хуже.
   */
  CR.pick = (D, opt) => {
    const { part, usual } = rate(D, opt.category), names = Object.keys(usual).filter((c) => (opt.weights || {})[c] > 0);
    const rows = CR.catalog(D, { category: opt.category, min: opt.min, max: opt.max, stock: true, brands: opt.brands, sort: 'cheap' });
    const total = CR.sum(names.map((c) => opt.weights[c]));
    const out = rows.map(({ p, s }) => {
      const parts = names.map((c) => Object.assign({ id: c, score: null, weight: opt.weights[c] }, part(c, p)));
      const got = CR.sum(parts.map((x) => (x.score === null ? usual[x.id] : x.score) * x.weight));
      return { p, s, parts, quality: total ? got / total : 0, full: parts.every((x) => x.score !== null) };
    });
    const prices = out.map((r) => r.s.best.price), lo = Math.min(...prices), hi = Math.max(...prices);
    const thrift = CR.clamp(opt.thrift === undefined ? 0.3 : opt.thrift, 0, 1);      // насколько важна низкая цена
    out.forEach((r) => {
      const cheap = hi > lo ? (hi - r.s.best.price) / (hi - lo) : 1;
      r.score = Math.round(100 * (names.length ? r.quality * (1 - thrift) + cheap * thrift : cheap));
    });
    return out.sort((a, b) => b.score - a.score || a.s.best.price - b.s.best.price);
  };
})(typeof window === 'undefined' ? globalThis : window);
