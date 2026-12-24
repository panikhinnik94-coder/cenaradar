/* QR-код без сторонних библиотек (ISO/IEC 18004, байтовый режим, уровни коррекции L и M). */
(function (root) {
  'use strict';
  const CR = root.CR;
  const ECC = { // число проверочных слов в блоке и число блоков для версий 1-40
    L: { bits: 1,
      words: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25] },
    M: { bits: 0,
      words: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
      blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49] }
  };

  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z & 255; };
  const generator = (degree) => {
    const out = new Array(degree - 1).fill(0).concat(1);
    let r = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) { out[j] = mul(out[j], r); if (j + 1 < degree) out[j] ^= out[j + 1]; }
      r = mul(r, 2);
    }
    return out;
  };
  const remainder = (data, gen) => {
    const out = gen.map(() => 0);
    data.forEach((b) => { const f = b ^ out.shift(); out.push(0); gen.forEach((g, i) => { out[i] ^= mul(g, f); }); });
    return out;
  };

  const rawModules = (v) => {
    let n = (16 * v + 128) * v + 64;
    if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
    return n;
  };
  const capacity = (v, level) => Math.floor(rawModules(v) / 8) - ECC[level].words[v - 1] * ECC[level].blocks[v - 1];

  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];

  const penalty = (m) => {
    const n = m.length;
    let score = 0, dark = 0;
    const line = (get) => {
      for (let i = 0; i < n; i++) {
        let run = 0, color = null, bits = '';
        for (let j = 0; j < n; j++) {
          const c = get(i, j);
          bits += c ? '1' : '0';
          if (c === color) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else { color = c; run = 1; }
        }
        for (const pat of ['10111010000', '00001011101']) for (let k = bits.indexOf(pat); k >= 0; k = bits.indexOf(pat, k + 1)) score += 40;
      }
    };
    line((i, j) => m[i][j]); line((i, j) => m[j][i]);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x + 1 < n && y + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
    return score + (Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1) * 10;
  };

  /** Матрица кода: массив строк из true и false. null, если текст не помещается. */
  CR.qr = (text) => {
    const bytes = [...new TextEncoder().encode(text)];
    let level = 'M', v = 0;
    for (const l of ['M', 'L']) {
      for (let i = 1; i <= 40; i++) if (4 + (i < 10 ? 8 : 16) + bytes.length * 8 <= capacity(i, l) * 8) { v = i; break; }
      if (v) { level = l; break; }
    }
    if (!v) return null;
    const bits = [], put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
    const cap = capacity(v, level) * 8;
    put(0, Math.min(4, cap - bits.length)); while (bits.length % 8) bits.push(0);
    for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    // блоки с проверочными словами и их перемешивание
    const nBlocks = ECC[level].blocks[v - 1], eccLen = ECC[level].words[v - 1], raw = Math.floor(rawModules(v) / 8);
    const shortCount = nBlocks - raw % nBlocks, shortLen = Math.floor(raw / nBlocks), gen = generator(eccLen), blocks = [];
    for (let i = 0, k = 0; i < nBlocks; i++) {
      const part = data.slice(k, k + shortLen - eccLen + (i < shortCount ? 0 : 1));
      k += part.length;
      const ecc = remainder(part, gen);
      if (i < shortCount) part.push(null);
      blocks.push(part.concat(ecc));
    }
    const words = [];
    for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b) => { if (b[i] !== null) words.push(b[i]); });

    // служебные узоры
    const n = v * 4 + 17, m = Array.from({ length: n }, () => new Array(n).fill(false)), fixed = m.map((r) => r.slice());
    const set = (x, y, dark) => { m[y][x] = !!dark; fixed[y][x] = true; };
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [n - 4, 3], [3, n - 4]].forEach(([cx, cy]) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
      }
    });
    const align = [];
    if (v > 1) {
      const count = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (count * 2 - 2)) * 2;
      for (let pos = n - 7; align.length < count - 1; pos -= step) align.unshift(pos);
      align.unshift(6);
    }
    align.forEach((x, i) => align.forEach((y, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const format = (mask) => {
      const d = ECC[level].bits << 3 | mask;
      let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const f = (d << 10 | r) ^ 0x5412, bit = (i) => (f >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
      set(8, n - 8, true);
    };
    format(0);
    if (v >= 7) {
      let r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const f = v << 12 | r;
      for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, b = Math.floor(i / 3), c = (f >>> i) & 1; set(a, b, c); set(b, a, c); }
    }

    // данные змейкой снизу вверх и обратно
    let i = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
        if (!fixed[y][x] && i < words.length * 8) { m[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
      }
    }
    const flip = (k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] = !m[y][x]; };
    let bestMask = 0, bestScore = Infinity;
    for (let k = 0; k < 8; k++) { flip(k); format(k); const s = penalty(m); if (s < bestScore) { bestScore = s; bestMask = k; } flip(k); }
    flip(bestMask); format(bestMask);
    return m;
  };

  /** Рисунок SVG с белым полем вокруг. */
  CR.qrSvg = (text, label) => {
    const m = CR.qr(text);
    if (!m) return '';
    const n = m.length + 8;
    let d = '';
    m.forEach((row, y) => row.forEach((on, x) => { if (on) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; }));
    return '<svg class="qr" viewBox="0 0 ' + n + ' ' + n + '" role="img" aria-label="' + String(label || 'QR').replace(/[<>&"]/g, '') +
      '" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h' + n + 'v' + n + 'H0z"/><path fill="#000" d="' + d + '"/></svg>';
  };
})(typeof window === 'undefined' ? globalThis : window);
