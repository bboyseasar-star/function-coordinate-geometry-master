/* 関数と座標図形：数学モデルの道具（乱数・有理数・直線・面積）。DOM に触らない。
 * 有理数は BigInt の分数で厳密に計算する（許容誤差を使わない）。
 * 乱数は seed 付きの mulberry32（Math.random・eval・Function は使わない）。 */
(function (root) {
  'use strict';
  const RNG_VERSION = 'mulberry32-v1';

  /* ---------- 乱数 ---------- */
  const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  function utf8(s) {
    if (encoder) return encoder.encode(s);
    const out = []; // TextEncoder が無い古い環境（ここには来ない想定）
    for (const ch of unescape(encodeURIComponent(s))) out.push(ch.charCodeAt(0));
    return out;
  }
  // FNV-1a 32bit。各要素を UTF-8 にして「{byteLength}:{value}」の形で連結してから混ぜる（共通仕様 §7）
  function fnv(...parts) {
    let h = 2166136261;
    for (const p of parts) {
      const bytes = utf8(typeof p === 'number' ? String(p >>> 0) : String(p));
      const head = utf8(bytes.length + ':');
      for (const b of head) h = Math.imul(h ^ b, 16777619);
      for (const b of bytes) h = Math.imul(h ^ b, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  function canonical(v) {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }

  /* ---------- 有理数（BigInt） ---------- */
  function bgcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { const t = a % b; a = b; b = t; } return a; }
  function fr(n, d) {
    if (n && typeof n === 'object' && 'n' in n) return fr(n.n, n.d * (d === undefined ? 1n : BigInt(d)));
    let N = typeof n === 'bigint' ? n : BigInt(n);
    let D = d === undefined ? 1n : (typeof d === 'bigint' ? d : BigInt(d));
    if (D === 0n) throw new Error('分母が0');
    if (D < 0n) { N = -N; D = -D; }
    const g = bgcd(N, D) || 1n;
    return Object.freeze({ n: N / g, d: D / g });
  }
  const F = x => (x && typeof x === 'object' && 'n' in x ? x : fr(x));
  const add = (a, b) => { a = F(a); b = F(b); return fr(a.n * b.d + b.n * a.d, a.d * b.d); };
  const sub = (a, b) => { a = F(a); b = F(b); return fr(a.n * b.d - b.n * a.d, a.d * b.d); };
  const mul = (a, b) => { a = F(a); b = F(b); return fr(a.n * b.n, a.d * b.d); };
  const div = (a, b) => { a = F(a); b = F(b); if (b.n === 0n) throw new Error('0でわった'); return fr(a.n * b.d, a.d * b.n); };
  const neg = a => { a = F(a); return fr(-a.n, a.d); };
  const abs = a => { a = F(a); return fr(a.n < 0n ? -a.n : a.n, a.d); };
  const eq = (a, b) => { a = F(a); b = F(b); return a.n === b.n && a.d === b.d; };
  const cmp = (a, b) => { const s = sub(a, b).n; return s < 0n ? -1 : s > 0n ? 1 : 0; };
  const isInt = a => F(a).d === 1n;
  const den = a => Number(F(a).d);
  const num = a => { a = F(a); return Number(a.n) / Number(a.d); };
  const sign = a => { const n = F(a).n; return n < 0n ? -1 : n > 0n ? 1 : 0; };
  // LaTeX（負の分数は分数の前にマイナス）
  function tex(a) {
    a = F(a);
    if (a.d === 1n) return String(a.n);
    const s = a.n < 0n ? '-' : '';
    const n = a.n < 0n ? -a.n : a.n;
    return `${s}\\frac{${n}}{${a.d}}`;
  }
  // 保存・fingerprint 用（整数は数、分数は "n/d" の文字列）
  function plain(a) { a = F(a); return a.d === 1n ? Number(a.n) : `${a.n}/${a.d}`; }
  function parsePlain(v) { if (typeof v === 'number') return fr(v); const [n, d] = String(v).split('/'); return fr(BigInt(n), BigInt(d || '1')); }

  /* ---------- 整数の道具 ---------- */
  function divisors(n) { n = Math.abs(n); const out = []; for (let i = 1; i <= n; i++) if (n % i === 0) out.push(i); return out; }
  function signedDivisors(n) { const d = divisors(n); return d.map(x => -x).reverse().concat(d); }
  // √n を a√b（b に平方因数なし）に
  function sqrtSimplify(n) { let a = 1, b = n; for (let i = 2; i * i <= b; i++) { while (b % (i * i) === 0) { b /= i * i; a *= i; } } return { a, b }; }
  function sqrtTex(n) { const { a, b } = sqrtSimplify(n); if (b === 1) return String(a); return (a === 1 ? '' : String(a)) + `\\sqrt{${b}}`; }

  /* ---------- 点・直線・面積 ---------- */
  const P = (x, y) => Object.freeze({ x: F(x), y: F(y) });
  function pointTex(p) { return `\\left({${tex(p.x)}},\\ {${tex(p.y)}}\\right)`; } // { } で囲み、負の数の前に二項演算の空きを出さない
  // 2点を通る直線 y=mx+c（垂直な直線は null）
  function lineThrough(p, q) {
    if (eq(p.x, q.x)) return null;
    const m = div(sub(q.y, p.y), sub(q.x, p.x));
    return { m, c: sub(p.y, mul(m, p.x)) };
  }
  const onLine = (L, p) => eq(p.y, add(mul(L.m, p.x), L.c));
  // y=mx+c の LaTeX（係数 1・-1 は書かない、切片 0 は書かない）
  function lineTex(L) {
    let s = 'y=';
    const m = F(L.m), c = F(L.c);
    if (m.n !== 0n) {
      if (eq(m, 1)) s += 'x';
      else if (eq(m, -1)) s += '-x';
      else s += tex(m) + 'x';
    }
    if (c.n !== 0n || m.n === 0n) {
      if (m.n !== 0n && c.n > 0n) s += '+';
      s += tex(c);
    }
    return s;
  }
  // 三角形の面積（座標の行列式＝shoelace）
  function shoelace(a, b, c) {
    const v = sub(mul(sub(b.x, a.x), sub(c.y, a.y)), mul(sub(c.x, a.x), sub(b.y, a.y)));
    return div(abs(v), 2);
  }
  const dist2 = (a, b) => add(mul(sub(a.x, b.x), sub(a.x, b.x)), mul(sub(a.y, b.y), sub(a.y, b.y)));

  root.FcoordModel = {
    RNG_VERSION, fnv, mulberry32, pick, canonical,
    fr, F, add, sub, mul, div, neg, abs, eq, cmp, isInt, den, num, sign, tex, plain, parsePlain,
    divisors, signedDivisors, sqrtSimplify, sqrtTex,
    P, pointTex, lineThrough, onLine, lineTex, shoelace, dist2
  };
})(typeof window !== 'undefined' ? window : globalThis);
