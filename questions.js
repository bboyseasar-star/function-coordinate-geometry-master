/* EX-FCOORD 関数と座標図形：数学モデル → 問題文・図・正答・ヒント・解説 を同じ生成値から作る。
 * 1セット＝選んだレーンの2場面×5問。場面ごとに関数・点を先に作り、5問はその同じモデルから作る。
 * 正答はモデル（有理数・BigInt）だけから計算し、図の座標からは求めない。
 * 乱数は seed 付きの mulberry32（Math.random・eval・Function は使わない）。 */
(function (root) {
  'use strict';
  const Mo = root.FcoordModel, R = root.FcoordRenderer;
  const { fr, add, sub, mul, div, neg, abs, eq, cmp, isInt, den, num, tex, plain, P, pointTex, lineThrough, onLine, lineTex, shoelace, pick, fnv, mulberry32, canonical, divisors, signedDivisors, sqrtSimplify, sqrtTex } = Mo;

  const COURSE_ID = 'function-coordinate-geometry';
  const RNG_VERSION = Mo.RNG_VERSION;
  const SCHEMA_VERSION = 1;
  const MAX_RETRY = 50;
  const DEN_MAX = 6;          // 答えの分数の分母の上限（目安）
  const X_MAX = 12, Y_MAX = 18; // 点の座標の上限（表示範囲）

  const TRACKS = {
    inverse: { label: '反比例', letter: 'A' },
    quadratic: { label: '二次関数', letter: 'B' }
  };
  const SCENE_LABEL = { 1: '場面1　関数', 2: '場面2　座標図形' };
  const COVERAGE_REQUIRED_GROUPS_BY_TRACK = {
    inverse: ['fcoord.inverse', 'fcoord.line', 'fcoord.area', 'fcoord.transfer'],
    quadratic: ['fcoord.quadratic', 'fcoord.line', 'fcoord.area', 'fcoord.transfer']
  };
  const COVERAGE_GROUP_MAP = {
    'fcoord.inverse': ['fcoord.inverse_point', 'fcoord.axis_tangent'],
    'fcoord.quadratic': ['fcoord.quad_coeff', 'fcoord.quad_rate_range', 'fcoord.moving_area_quadratic'],
    'fcoord.line': ['fcoord.line_two_points'],
    'fcoord.area': ['fcoord.area'],
    'fcoord.transfer': ['fcoord.equal_area', 'fcoord.symmetry']
  };
  const TAG_GROUP = {};
  for (const g of Object.keys(COVERAGE_GROUP_MAP)) for (const t of COVERAGE_GROUP_MAP[g]) TAG_GROUP[t] = g;

  // 各問の小類型・難易度・変種（SPEC §10-1・§10-2）
  const SLOTS = {
    inverse: [
      { n: 1, scene: 1, tag: 'fcoord.inverse_point', diff: { a: 1 }, variants: ['a'] },
      { n: 2, scene: 1, tag: 'fcoord.inverse_point', diff: { a: 1, b: 2 }, variants: ['a', 'b'] },
      { n: 3, scene: 1, tag: 'fcoord.axis_tangent', diff: { a: 3, b: 2 }, variants: ['a', 'b'] },
      { n: 4, scene: 1, tag: 'fcoord.inverse_point', diff: { a: 2 }, variants: ['a'] },
      { n: 5, scene: 1, tag: 'fcoord.line_two_points', diff: { a: 2 }, variants: ['a'] },
      { n: 6, scene: 2, tag: 'fcoord.inverse_point', diff: { a: 1 }, variants: ['a'] },
      { n: 7, scene: 2, tag: 'fcoord.line_two_points', diff: { a: 2, b: 2 }, variants: ['a', 'b'] },
      { n: 8, scene: 2, tag: 'fcoord.area', diff: { a: 2 }, variants: ['a'] },
      { n: 9, scene: 2, tag: 'fcoord.equal_area', diff: { a: 3, b: 2 }, variants: ['a', 'b'] },
      { n: 10, scene: 2, tag: 'fcoord.symmetry', diff: { a: 3, b: 3 }, variants: ['a', 'b'] }
    ],
    quadratic: [
      { n: 1, scene: 1, tag: 'fcoord.quad_coeff', diff: { a: 1 }, variants: ['a'] },
      { n: 2, scene: 1, tag: 'fcoord.quad_coeff', diff: { a: 1 }, variants: ['a'] },
      { n: 3, scene: 1, tag: 'fcoord.quad_rate_range', diff: { a: 2 }, variants: ['a'] },
      { n: 4, scene: 1, tag: 'fcoord.quad_rate_range', diff: { a: 2 }, variants: ['a'] },
      { n: 5, scene: 1, tag: 'fcoord.line_two_points', diff: { a: 2 }, variants: ['a'] },
      { n: 6, scene: 2, tag: 'fcoord.quad_coeff', diff: { a: 1, b: 2 }, variants: ['a', 'b'] },
      { n: 7, scene: 2, tag: 'fcoord.line_two_points', diff: { a: 2 }, variants: ['a'] },
      { n: 8, scene: 2, tag: 'fcoord.area', diff: { a: 2 }, variants: ['a'] },
      { n: 9, scene: 2, tag: 'fcoord.equal_area', tagByVariant: { c: 'fcoord.symmetry' }, diff: { a: 3, b: 2, c: 3 }, variants: ['a', 'b', 'c'] },
      { n: 10, scene: 2, tag: 'fcoord.moving_area_quadratic', diff: { a: 3 }, variants: ['a'] }
    ]
  };
  const templateIdOf = (track, n, v) => `${TRACKS[track].letter}-Q${n}${v}`;
  function parseTemplateId(id) {
    const m = /^([AB])-Q(\d+)([abc])$/.exec(String(id));
    if (!m) return null;
    const track = m[1] === 'A' ? 'inverse' : 'quadratic';
    const slot = SLOTS[track].find(s => s.n === Number(m[2]));
    if (!slot || !slot.variants.includes(m[3])) return null;
    return { track, n: slot.n, variant: m[3], slot };
  }

  /* ---------- 表示の小物 ---------- */
  // HTML の中に置くので、数式の < > は \lt \gt にする（そのままだとタグとして読まれて表示がこわれる）
  // 「A=B=C」の、となりどうしが同じ式なら1つにまとめる（24/5=24/5 のような重なりを出さない）
  const eqChain = (...xs) => xs.filter((x, i) => i === 0 || x !== xs[i - 1]).join('=');
  const Mx = s => `\\(${String(s).replace(/</g, '\\lt ').replace(/>/g, '\\gt ')}\\)`;
  const par = f => (Mo.sign(f) < 0 ? `\\left(${tex(f)}\\right)` : tex(f));
  const ptTex = (name, p) => `\\mathrm{${name}}${pointTex(p)}`;
  const ptM = (name, p) => Mx(ptTex(name, p));
  const invTex = k => `y=\\dfrac{${tex(k)}}{x}`;
  function quadTex(a) {
    a = Mo.F(a);
    if (eq(a, 1)) return 'y=x^2';
    if (eq(a, -1)) return 'y=-x^2';
    return `y=${tex(a)}x^2`;
  }
  const dfrac = s => String(s).replace(/\\frac(?![A-Za-z])/g, '\\dfrac');
  const setTex = pts => pts.map(p => pointTex(p)).join(',\\ ');
  const rangeTex = (lo, hi) => `${tex(lo)}\\leqq y\\leqq ${tex(hi)}`;
  const n2 = v => Number(v);

  /* ---------- 図のデータ（数で持つ。描画専用） ---------- */
  const fp = p => ({ x: num(p.x), y: num(p.y) });
  function viewFor(pts, o) {
    const xs = pts.map(p => p.x).concat([0]), ys = pts.map(p => p.y).concat([0]);
    let x0, x1, y0, y1;
    if (o.symmetric) {
      const X = Math.max(o.minX || 4, Math.ceil(Math.max(...xs.map(Math.abs))) + 1);
      const Y = Math.max(o.minY || 4, Math.ceil(Math.max(...ys.map(Math.abs))) + 1);
      x0 = -X; x1 = X; y0 = -Y; y1 = Y;
    } else {
      x0 = Math.floor(Math.min(...xs)) - 1; x1 = Math.ceil(Math.max(...xs)) + 1;
      y0 = Math.floor(Math.min(...ys)) - 1; y1 = Math.ceil(Math.max(...ys)) + 1;
      if (o.symX) { const X = Math.max(-x0, x1, o.minX || 3); x0 = -X; x1 = X; }
      if (o.minY && y1 < o.minY) y1 = o.minY;
    }
    return { x0, x1, y0, y1, equal: !!o.equal };
  }

  /* ---------- 誤答の見立て ---------- */
  const mt = (code, value, message) => ({ code: code || null, value, message });

  /* ============================================================
   * 場面の生成（レーンA 反比例）
   * ============================================================ */
  const okInvPt = (k, x) => x !== 0 && Math.abs(x) <= X_MAX && Math.abs(k / x) <= Y_MAX;
  function lineDenOk(L, lim) { return den(L.m) <= lim && den(L.c) <= lim; }
  function farEnough(p, q) { return num(Mo.dist2(p, q)) >= 1; }

  // 場面1：y=a/x（a=k）。v は {Q2, Q3}
  function genA1(r, v) {
    const K = pick(r, [8, 12, 18, 20, 24]);
    const k = r() < 0.3 ? -K : K;
    const divs = signedDivisors(K).filter(x => okInvPt(k, x));
    const p = pick(r, divs);
    const A = P(p, fr(k, p));
    const lineOk = s => { const L = lineThrough(A, P(s, fr(k, s))); return lineDenOk(L, 3); };
    let m, s;
    if (v.Q2 === 'a') {
      const c = divs.filter(x => x !== p && lineOk(x));
      if (!c.length) return null;
      m = pick(r, c); s = m;
    } else {
      const c = [];
      for (let x = -X_MAX; x <= X_MAX; x++) if (x !== 0 && K % Math.abs(x) !== 0 && Math.abs(k / x) <= Y_MAX && den(fr(k, x)) >= 2 && den(fr(k, x)) <= 5) c.push(x);
      if (!c.length) return null;
      m = pick(r, c);
      const B = P(m, fr(k, m));
      const cs = divs.filter(x => x !== p && lineOk(x) && farEnough(P(x, fr(k, x)), B));
      if (!cs.length) return null;
      s = pick(r, cs);
    }
    let quad = null, rr = null;
    if (v.Q3 === 'a') quad = pick(r, k > 0 ? [1, 3] : [2, 4]);
    else {
      // 円の上端（中心から半径の2倍）と右端（中心の x 座標＋半径）も表示範囲に入れる
      const c = divisors(K).filter(x => K / x + x <= X_MAX && 2 * x <= Y_MAX);
      if (!c.length) return null;
      rr = pick(r, c);
    }
    return { k, p, m, s, quad, rr, v2: v.Q2, v3: v.Q3 };
  }

  // 場面2：y=a/x（a>0）、0<xA<xB、yA・yB は整数で12以下、c=yA+yB（3〜12）。v は {Q7, Q9, Q10}
  function genA2(r, v) {
    const k = pick(r, [6, 8, 12, 16, 18, 24]);
    const pairs = [];
    const ds = divisors(k).filter(x => x <= X_MAX && k / x <= 12);
    for (const xA of ds) for (const xB of ds) {
      if (xA >= xB) continue;
      const yA = k / xA, yB = k / xB, c = yA + yB;
      if (c < 3 || c > 12) continue;
      if (v.Q7 === 'b') {
        const m = fr(yA, xA), b = sub(fr(yB), mul(m, xB));
        if (den(m) > 3 || den(b) > 3) continue;
      }
      let rs = [];
      if (v.Q9 === 'a') { if (c % 2 === 0 && 3 * c / 2 <= Y_MAX) rs.push('1/2'); if (3 * c <= Y_MAX) rs.push('2'); if (!rs.length) continue; }
      if (v.Q9 === 'b' && 2 * c > Y_MAX) continue;
      if (v.Q10 === 'a') { const xq = add(xA, mul(xB - xA, fr(yA, yA + yB))); if (den(xq) > 3) continue; }
      if (v.Q10 === 'b') { const yq = add(yA, mul(yB - yA, fr(xA, xA + xB))); if (den(yq) > 3) continue; }
      pairs.push({ xA, xB, rs });
    }
    if (!pairs.length) return null;
    const pr = pick(r, pairs);
    return { k, xA: pr.xA, xB: pr.xB, ratio: v.Q9 === 'a' ? pick(r, pr.rs) : null, v7: v.Q7, v9: v.Q9, v10: v.Q10 };
  }

  /* ============================================================
   * 場面の生成（レーンB 二次関数）
   * ============================================================ */
  const A_POS1 = ['1/4', '1/3', '1/2', '1', '2', '3'], A_NEG1 = ['-1/2', '-1', '-2'];
  const A2_LIST = ['1/4', '1/3', '1/2', '1', '2'];
  function validXs(a, withZero) {
    const out = [];
    for (let x = -6; x <= 6; x++) {
      if (x === 0 && !withZero) continue;
      const y = mul(a, x * x);
      if (isInt(y) && Math.abs(num(y)) <= Y_MAX) out.push(x);
    }
    return out;
  }
  // 場面1：y=ax^2
  function genB1(r) {
    const aS = r() < 0.3 ? pick(r, A_NEG1) : pick(r, A_POS1);
    const a = Mo.parsePlain(aS);
    const xs = validXs(a, false);
    const p = pick(r, xs);
    const ms = xs.filter(x => x !== p && x + p !== 0 && lineDenOk({ m: mul(a, p + x), c: neg(mul(a, p * x)) }, 3));
    if (!ms.length) return null;
    const m = pick(r, ms);
    // Q3：m3<n3、m3+n3≠0。4割は負の数をまぜる
    const xs0 = validXs(a, true);
    const pairs3 = [];
    for (const x1 of xs0) for (const x2 of xs0) if (x1 < x2 && x1 + x2 !== 0 && !(x1 === p && x2 === m)) pairs3.push([x1, x2]);
    const wantNeg = r() < 0.4;
    const p3 = pairs3.filter(q => (wantNeg ? q[0] < 0 : q[0] >= 0));
    const [m3, n3] = pick(r, p3.length ? p3 : pairs3);
    // Q4：半分は 0 が端になる（m4<0<n4、|m4|≠n4）、残りは同じ符号
    const zero = r() < 0.5;
    const pairs4 = [];
    for (const x1 of xs) for (const x2 of xs) {
      if (x1 >= x2) continue;
      if (zero ? !(x1 < 0 && x2 > 0 && -x1 !== x2) : !(x1 * x2 > 0)) continue;
      if (x1 === m3 && x2 === n3) continue;
      pairs4.push([x1, x2]);
    }
    if (!pairs4.length) return null;
    const [m4, n4] = pick(r, pairs4);
    return { a: aS, p, m, m3, n3, m4, n4 };
  }
  // 場面2：y=ax^2（a>0）、u<0<v、u+v≠0、v-u≧4、c=-auv は整数で2〜12。v は {Q6, Q9}
  function genB2(r, v) {
    const aS = pick(r, A2_LIST), a = Mo.parsePlain(aS);
    const xs = validXs(a, false);
    const pairs = [];
    for (const u of xs) for (const w of xs) {
      if (!(u < 0 && w > 0 && u + w !== 0 && w - u >= 4)) continue;
      const c = neg(mul(a, u * w));
      if (!isInt(c) || num(c) < 2 || num(c) > 12) continue;
      if (v.Q9 === 'a') { const y = mul(a, (u + w) * (u + w)); if (den(y) > 4) continue; }
      if (v.Q9 === 'b' && 2 * num(c) > Y_MAX) continue;
      if (v.Q9 === 'c') { const xq = fr(u * w * (u + w), u * u + w * w); if (den(xq) > 5) continue; }
      // Q10：u<t1<t2<v、t1+t2=u+v、t1≠t2、t1・t2≠0、y の分母は4以下
      const ts = [];
      for (let t = u + 1; t < w; t++) {
        const t2 = u + w - t;
        if (!(t < t2) || t === 0 || t2 === 0) continue;
        if (den(mul(a, t * t)) > 4 || den(mul(a, t2 * t2)) > 4) continue;
        ts.push(t);
      }
      if (!ts.length) continue;
      pairs.push({ u, w, ts });
    }
    if (!pairs.length) return null;
    const pr = pick(r, pairs);
    return { a: aS, u: pr.u, v: pr.w, t1: pick(r, pr.ts), v6: v.Q6, v9: v.Q9 };
  }

  // どの組み合わせでも成り立つ予備の値（tests で検査済み）
  const SAFE = {
    A1: { a: { k: 12, p: 2, m: 3, s: 3 }, b: { k: 12, p: 2, m: 5, s: 4 } },
    A1Q3: { a: { quad: 1 }, b: { rr: 2 } },
    A2: { k: 12, xA: 2, xB: 6 },   // yA=6, yB=2, c=8
    B1: { a: '1/2', p: -2, m: 4, m3: 2, n3: 4, m4: -2, n4: 4 },
    B2: { a: '1/2', u: -2, v: 4, t1: -1 }
  };

  /* ============================================================
   * 問題の組み立て：各問は（場面の値, 変種）→ 問題文・正答・図・ヒント・解説
   * answer の値はすべて有理数（BigInt）から作る
   * ============================================================ */
  // 係数（1・-1 は書かない）つきの文字
  function coefTex(m, v) { m = Mo.F(m); if (eq(m, 1)) return v; if (eq(m, -1)) return '-' + v; return dfrac(tex(m)) + v; }
  // mt+c の形（直線の右辺の x を別の文字にしたもの）
  function linearIn(L, v) { return dfrac(lineTex(L).replace(/^y=/, '')).replace(/x/g, v); }
  function lineSolution(A, B, nA, nB, L) {
    const dy = `${par(B.y)}-${par(A.y)}`, dx = `${par(B.x)}-${par(A.x)}`;
    return `傾きは ${Mx(`\\dfrac{${dy}}{${dx}}=${dfrac(tex(L.m))}`)}。`
      + `${Mx(`y=${coefTex(L.m, 'x')}+b`)} に点 ${nA} の座標を代入すると ${Mx(`${tex(A.y)}=${dfrac(tex(L.m))}\\times${par(A.x)}+b`)}、${Mx(`b=${dfrac(tex(L.c))}`)}。`
      + `よって ${Mx(dfrac(lineTex(L)))}。`;
  }
  function lineMatchers(A, L) {
    const out = [];
    if (L.m.n !== 0n && !eq(div(1, L.m), L.m)) { const m2 = div(1, L.m); out.push(mt('FCOORD-SLOPE', lineTex({ m: m2, c: sub(A.y, mul(m2, A.x)) }), '傾きは（yの増加量）÷（xの増加量）。分母と分子が逆になっていないか確かめよう。')); }
    if (L.c.n !== 0n) out.push(mt('FCOORD-LINE', lineTex({ m: L.m, c: neg(L.c) }), '切片の符号を確かめよう。求めた式に点の座標を入れて成り立つか確かめるとよい。'));
    return out;
  }
  const solutionBox = (steps, ansHtml) => `${steps}<br><b>答え</b>　${ansHtml}`;

  // 答えの種類ごとの正答の表示（MathJax）と、採点用の正答
  // lhs: 答えの前に書いてもよい「◯=」の文字（比例定数は a、x 座標は x。それ以外は書かない）
  function ansRational(f, unit, lhs) { return { kind: 'rational', latex: tex(f), html: Mx(dfrac(tex(f)) + (unit ? `\\ \\text{${unit}}` : '')), model: plain(f), unit: unit || null, lhs: lhs || [] }; }
  function ansRadical(n) { return { kind: 'radicalTerm', latex: sqrtTex(n), html: Mx(sqrtTex(n)), model: { sqrtOf: n }, lhs: ['r'] }; } // ヒント・解説で半径を r とおくので「r=」は書いてよい
  function ansCoord(p) { return { kind: 'coordinate', x: tex(p.x), y: tex(p.y), html: Mx(dfrac(pointTex(p))), model: { x: plain(p.x), y: plain(p.y) } }; }
  function ansSet(pts) { return { kind: 'unorderedSet', points: pts.map(p => ({ x: tex(p.x), y: tex(p.y) })), html: Mx(dfrac(setTex(pts))), model: pts.map(p => ({ x: plain(p.x), y: plain(p.y) })) }; }
  function ansLine(L) { return { kind: 'linearExpression', latex: lineTex(L), html: Mx(dfrac(lineTex(L))), model: { m: plain(L.m), c: plain(L.c) } }; }
  function ansRange(lo, hi) { return { kind: 'range', lo: tex(lo), hi: tex(hi), html: Mx(dfrac(rangeTex(lo, hi))), model: { lo: plain(lo), hi: plain(hi) } }; }
  const cv = p => ({ x: tex(p.x), y: tex(p.y) });

  /* ----- レーンA 場面1 ----- */
  function buildA1(n, s) {
    const k = fr(s.k), K = Math.abs(s.k);
    const A = P(s.p, fr(s.k, s.p)), B = P(s.m, fr(s.k, s.m));
    const curve = { key: 'curve', type: 'inverse', k: s.k };
    const fname = `関数 ${Mx(invTex(k))}`;
    const desc0 = `反比例 ${invTex(k).replace(/\\dfrac\{([^}]*)\}\{x\}/, '$1/x')} のグラフ`;
    if (n === 1) {
      const ans = ansRational(k, null, ['a']);
      const ms = [];
      const q = A.y;
      if (!eq(div(q, A.x), k)) ms.push(mt('FCOORD-COEFF', tex(div(q, A.x)), '反比例では、x と y をかけた値が比例定数になるよ。わり算ではないよ。'));
      if (!eq(div(A.x, q), k)) ms.push(mt('FCOORD-COEFF', tex(div(A.x, q)), '反比例では、x と y をかけた値が比例定数になるよ。'));
      ms.push(mt('FCOORD-COEFF', tex(neg(k)), '符号を確かめよう。x と y の符号に注意してかけ算しよう。'));
      return {
        prompt: `${Mx('y')} は ${Mx('x')} に反比例し、そのグラフは点 ${ptM('A', A)} を通ります。比例定数 ${Mx('a')} の値を求めなさい。`,
        ans, matchers: ms,
        hints: [`反比例の式は ${Mx('y=\\dfrac{a}{x}')}。${Mx('x')} と ${Mx('y')} をかけると、比例定数 ${Mx('a')} になります。`,
          `${Mx('y=\\dfrac{a}{x}')} に、点 A の ${Mx('x')} 座標と ${Mx('y')} 座標を代入して、${Mx('a')} についての式をつくろう。`],
        solution: solutionBox(`${Mx('y=\\dfrac{a}{x}')} に ${Mx(`x=${tex(A.x)},\\ y=${tex(A.y)}`)} を代入すると ${Mx(`${tex(A.y)}=\\dfrac{a}{${tex(A.x)}}`)}。よって ${Mx(`a=${par(A.y)}\\times${par(A.x)}=${tex(k)}`)}。`, ans.html),
        point: `反比例 ${Mx('y=\\dfrac{a}{x}')} では、${Mx('xy')} の値（${Mx('x\\times y')}）が比例定数 ${Mx('a')} になる。`,
        diagram: { view: viewFor([fp(A)], { symmetric: true, minX: 5, minY: 5 }), curves: [curve], points: [{ name: 'A', ...fp(A), tag: true }], title: '反比例のグラフと点A', desc: `座標平面に${'反比例のグラフ'}と、グラフ上の点Aをかいた図。` }
      };
    }
    if (n === 2) {
      const ans = ansCoord(B);
      const ms = [];
      ms.push(mt('FCOORD-SUBSTITUTE', cv(P(s.m, mul(k, s.m))), `${Mx('y=\\dfrac{a}{x}')} では、比例定数を ${Mx('x')} でわるよ。かけ算になっていないか確かめよう。`));
      if (!eq(B.y, B.x)) ms.push(mt('FCOORD-SUBSTITUTE', cv(P(B.y, B.x)), 'x 座標と y 座標が逆になっていないか確かめよう。(x 座標, y 座標) の順に書くよ。'));
      return {
        prompt: `比例定数は ${Mx(`a=${tex(k)}`)} です。この関数のグラフ上で、${Mx('x')} 座標が ${Mx(tex(B.x))} である点 B の座標を求めなさい。`,
        ans, matchers: ms,
        hints: [`点 B はグラフ上にあるので、点 B の座標は式 ${Mx(invTex(k))} を満たします。`,
          `式 ${Mx(invTex(k))} の ${Mx('x')} に ${Mx(tex(B.x))} を代入して、${Mx('y')} を求めよう。${s.v2 === 'b' ? '割り切れないときは分数のままでよい（約分はしよう）。' : ''}`],
        solution: solutionBox(`式は ${Mx(invTex(k))}。${Mx(`x=${tex(B.x)}`)} を代入すると ${Mx(`y=${eqChain(`\\dfrac{${tex(k)}}{${tex(B.x)}}`, dfrac(tex(B.y)))}`)}。よって点 B の座標は ${Mx(`\\mathrm{B}${dfrac(pointTex(B))}`)}。`, ans.html),
        point: '点がグラフ上にあるとき、その点の座標は関数の式を満たす。',
        diagram: { view: viewFor([fp(A), fp(B)], { symmetric: true, minX: 5, minY: 5 }), curves: [curve], points: [{ name: 'A', ...fp(A) }, { name: 'B', ...fp(B) }], ticks: [{ axis: 'x', v: s.m }], segments: [{ key: 'xb', a: { x: s.m, y: 0 }, b: fp(B), cls: 'dot' }], title: '反比例のグラフと点A・B', desc: '座標平面に反比例のグラフと、グラフ上の点A・点Bをかいた図。' }
      };
    }
    if (n === 3 && s.v3 === 'a') {
      const sgn = { 1: [1, 1], 2: [-1, 1], 3: [-1, -1], 4: [1, -1] }[s.quad];
      const rv = Math.sqrt(K), Pp = { x: sgn[0] * rv, y: sgn[1] * rv };
      const ans = ansRadical(K);
      return {
        prompt: `この関数の式は ${Mx(invTex(k))} です。グラフ上の点 P を中心とし、${Mx('x')} 軸と ${Mx('y')} 軸の両方に接する円をかきます。点 P は第${s.quad}象限にあります。この円の半径を求めなさい。`,
        ans, matchers: [mt('FCOORD-SUBSTITUTE', String(K), `半径を2乗した値が ${K} だよ。半径そのものは、2乗して ${K} になる正の数。`)],
        hints: [`円が ${Mx('x')} 軸に接するとき、中心から ${Mx('x')} 軸までの距離が半径になります。${Mx('x')} 軸と ${Mx('y')} 軸の両方に接するなら、中心の座標はどうなるかな。`,
          `点 P の ${Mx('x')} 座標と ${Mx('y')} 座標の絶対値は、どちらも半径 ${Mx('r')} に等しい。${Mx('x\\times y')} が比例定数になることから、${Mx('r\\times r')} がいくつになるかを考えよう。`],
        solution: solutionBox(`半径を ${Mx('r')} とすると、点 P の ${Mx('x')} 座標・${Mx('y')} 座標の絶対値はどちらも ${Mx('r')}。点 P はグラフ上にあるので ${Mx(`x\\times y=${tex(k)}`)} より ${Mx(`r^2=${K}`)}。${Mx('r>0')} なので ${Mx(`r=\\sqrt{${K}}=${sqrtTex(K)}`)}（根号の中はできるだけ小さく）。`, ans.html),
        point: '軸に接する円の半径は、中心から軸までの距離。√ の中はできるだけ小さい自然数にする。',
        diagram: { view: viewFor([Pp, { x: Pp.x + sgn[0] * rv, y: Pp.y + sgn[1] * rv }], { symmetric: true, equal: true, minX: 6, minY: 6 }), curves: [curve], circles: [{ key: 'circle', c: Pp, r: rv }], points: [{ name: 'P', ...Pp, prefer: sgn[1] > 0 ? 90 : -90 }], title: '反比例のグラフと、両方の軸に接する円', desc: '座標平面に反比例のグラフと、グラフ上の点Pを中心として x軸・y軸の両方に接する円をかいた図。' }
      };
    }
    if (n === 3) {
      const rr = s.rr, sg = s.k > 0 ? 1 : -1;
      const Pq = P(fr(K, rr), fr(sg * rr));
      const ans = ansCoord(Pq);
      const ms = [mt('FCOORD-SUBSTITUTE', cv(P(sg * rr, fr(s.k, sg * rr))), 'x 座標と y 座標が逆になっていないか確かめよう。半径と等しいのは、中心から x 軸までの距離（y 座標の絶対値）。')];
      if (sg < 0) ms.push(mt('FCOORD-SUBSTITUTE', cv(P(fr(K, rr), fr(rr))), '比例定数が負なので、x 座標が正の点の y 座標は負になるよ。'));
      const fpP = fp(Pq);
      return {
        prompt: `この関数の式は ${Mx(invTex(k))} です。グラフ上の点 P を中心とし、${Mx('x')} 軸に接する半径 ${Mx(String(rr))} の円をかきます。点 P の ${Mx('x')} 座標が正のとき、点 P の座標を求めなさい。`,
        ans, matchers: ms,
        hints: [`${Mx('x')} 軸に接する円では、中心から ${Mx('x')} 軸までの距離（中心の ${Mx('y')} 座標の絶対値）が半径になります。`,
          `まず点 P の ${Mx('y')} 座標を決めよう（${Mx('x')} 座標が正のとき、このグラフの ${Mx('y')} 座標は正か負か）。そのあと、式から ${Mx('x')} 座標を求めよう。`],
        solution: solutionBox(`${Mx('x>0')} のとき、${Mx(invTex(k))} の ${Mx('y')} は${sg > 0 ? '正' : '負'}。${Mx('x')} 軸に接するので、P の ${Mx('y')} 座標は ${Mx(String(sg * rr))}。${Mx(`${sg * rr}=\\dfrac{${tex(k)}}{x}`)} より ${Mx(`x=${tex(Pq.x)}`)}。よって ${Mx(`\\mathrm{P}${pointTex(Pq)}`)}。`, ans.html),
        point: 'x 軸に接する円の半径は、中心の y 座標の絶対値と等しい。',
        diagram: { view: viewFor([fpP, { x: fpP.x + rr, y: fpP.y + rr }, { x: fpP.x - rr, y: fpP.y - rr }], { symmetric: true, equal: true, minX: 6, minY: 6 }), curves: [curve], circles: [{ key: 'circle', c: fpP, r: rr }], points: [{ name: 'P', ...fpP, prefer: sg > 0 ? 45 : -45 }], title: '反比例のグラフと、x軸に接する円', desc: '座標平面に反比例のグラフと、グラフ上の点Pを中心として x軸に接する円をかいた図。' }
      };
    }
    if (n === 4) {
      const ds = divisors(K), cnt = ds.length * 2;
      const ans = ansRational(fr(cnt), '個');
      ans.units = ['個'];
      return {
        prompt: `この関数の式は ${Mx(invTex(k))} です。グラフ上の点のうち、${Mx('x')} 座標と ${Mx('y')} 座標がどちらも整数である点は、全部で何個ありますか。`,
        ans, matchers: [mt(null, String(ds.length), `${Mx('x')} 座標が負の点も数えよう。答えはそれだけではないよ。`)],
        hints: [`${Mx('x')} 座標が整数のとき、${Mx('y')} 座標も整数になるのは、${Mx('x')} が比例定数の約数（または約数にマイナスをつけた数）のときです。`,
          `${Mx('x')} が負の数のときも数えよう。たとえば ${Mx('x=-1')} のとき、${Mx('y')} は整数になるかな。`],
        solution: solutionBox(`${K} の正の約数は ${ds.join('、')} の ${ds.length} 個。${Mx('x')} がこれらのとき ${Mx('y')} も整数。${Mx('x')} が負の約数 ${ds.map(d => Mx(String(-d))).join('、')} のときも ${Mx('y')} は整数なので、全部で ${Mx(`${ds.length}\\times2=${cnt}`)}（個）。`, ans.html),
        point: '反比例のグラフは、x が負の側にもある（2つの曲線）。',
        diagram: { view: viewFor([fp(A)], { symmetric: true, minX: 6, minY: 6 }), curves: [curve], points: [], title: '反比例のグラフ', desc: '座標平面に反比例のグラフ（2つの曲線）をかいた図。' }
      };
    }
    // n === 5：直線（Q2 が変種a なら A と B、変種b なら A と新しい点 C）
    const name2 = s.v2 === 'a' ? 'B' : 'C';
    const C = P(s.s, fr(s.k, s.s));
    const L = lineThrough(A, C);
    const ans = ansLine(L);
    return {
      prompt: `この関数のグラフ上に、点 ${ptM('A', A)} と点 ${ptM(name2, C)} があります。2点 A、${name2} を通る直線の式を求めなさい。`,
      ans, matchers: lineMatchers(A, L),
      hints: ['2点を通る直線は、まず傾きを求めよう。',
        `傾き＝（${Mx('y')} の増加量）÷（${Mx('x')} の増加量）。求めた傾きと1点の座標を ${Mx('y=ax+b')} に代入して、${Mx('b')} を求めよう。`],
      solution: solutionBox(lineSolution(A, C, 'A', name2, L), ans.html),
      point: '2点を通る直線は「傾き → 切片」の順に求める。式は y= から書く。',
      diagram: { view: viewFor([fp(A), fp(C)], { symmetric: true, minX: 5, minY: 5 }), curves: [curve], lines: [{ key: 'line', ...lnum(L), cls: 'dash' }], points: [{ name: 'A', ...fp(A), tag: true }, { name: name2, ...fp(C), tag: true }], title: `反比例のグラフと直線A${name2}`, desc: `座標平面に反比例のグラフと、グラフ上の点A・点${name2}、2点を通る直線（破線）をかいた図。` }
    };
  }
  const lnum = L => ({ m: num(L.m), c: num(L.c) });
  const factorT = t => (t > 0 ? `(t-${t})` : `(t+${-t})`);

  /* ----- レーンA 場面2 ----- */
  function buildA2(n, s) {
    const k = fr(s.k);
    const A = P(s.xA, fr(s.k, s.xA)), B = P(s.xB, fr(s.k, s.xB));
    const O = P(0, 0);
    const L = lineThrough(A, B), c = L.c, C = P(0, c);
    const S = shoelace(O, A, B);
    const curve = { key: 'curve', type: 'inverse', k: s.k };
    const head = `O は原点です。関数 ${Mx(invTex(k))} のグラフ上に、2点 ${ptM('A', A)}、${ptM('B', B)} があります。`;
    const base = (extra, o) => ({
      view: viewFor([fp(A), fp(B), fp(C)].concat(extra || []), {}),
      curves: [curve],
      points: ((o && o.ab) || [{ name: 'A', ...fp(A), tag: true }, { name: 'B', ...fp(B), tag: true }]).concat((o && o.pts) || []),
      lines: (o && o.lines) || [], segments: (o && o.segs) || [], polygons: (o && o.polys) || [], ticks: (o && o.ticks) || [],
      title: (o && o.title) || '反比例のグラフと点A・B', desc: (o && o.desc) || '座標平面に反比例のグラフと、グラフ上の点A・点Bをかいた図。'
    });
    const auxC = { name: 'C', ...fp(C), aux: 'aux:C', prefer: 180 };
    const tri = { key: 'tri', pts: [fp(O), fp(A), fp(B)] };
    const segOC = { key: 'oc', a: fp(O), b: fp(C), cls: 'thick', aux: 'aux:C' };
    if (n === 6) {
      const ans = ansRational(fr(s.xB), null, ['x']);
      const ms = [mt('FCOORD-SUBSTITUTE', tex(mul(fr(B.y), k)), '比例定数を求めたら、式の y に代入して x を求めよう（かけ算ではなく、比例定数 ÷ y）。')];
      return {
        prompt: `O は原点です。関数 ${Mx('y=\\dfrac{a}{x}')}（${Mx('a')} は正の定数）のグラフは、点 ${ptM('A', A)} を通ります。このグラフ上で、${Mx('y')} 座標が ${Mx(tex(B.y))} である点 B の ${Mx('x')} 座標を求めなさい。`,
        ans, matchers: ms,
        hints: [`まず、点 A の座標から比例定数 ${Mx('a')} を求めよう。`,
          `式 ${Mx('y=\\dfrac{a}{x}')} の ${Mx('y')} に ${Mx(tex(B.y))} を入れて、${Mx('x')} を求めよう。`],
        solution: solutionBox(`${Mx(`a=${tex(A.x)}\\times${tex(A.y)}=${s.k}`)}。式は ${Mx(invTex(k))}。${Mx(`${tex(B.y)}=\\dfrac{${s.k}}{x}`)} より ${Mx(`x=\\dfrac{${s.k}}{${tex(B.y)}}=${s.xB}`)}。`, ans.html),
        point: 'y 座標から x 座標を求めるときも、まず比例定数を求めて式をつくる。',
        // B は名前だけ（x 座標が答え）。与えた y 座標は y 軸上の数と点線で示す
        diagram: base(null, { ab: [{ name: 'A', ...fp(A), tag: true }, { name: 'B', ...fp(B) }], ticks: [{ axis: 'y', v: num(B.y) }], segs: [{ key: 'yb', a: { x: 0, y: num(B.y) }, b: fp(B), cls: 'dot' }] })
      };
    }
    if (n === 7 && s.v7 === 'a') {
      const ans = ansLine(L);
      return {
        prompt: `${head}直線 AB の式を求めなさい。`, ans, matchers: lineMatchers(A, L),
        hints: ['2点 A、B の座標から、まず傾きを求めよう。', `傾きが求まったら、点 A の座標を ${Mx('y=ax+b')} に代入して ${Mx('b')} を求めよう。`],
        solution: solutionBox(lineSolution(A, B, 'A', 'B', L), ans.html),
        point: '2点を通る直線は「傾き → 切片」の順に求める。',
        diagram: base(null, { lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], title: '反比例のグラフと直線AB', desc: '座標平面に反比例のグラフ、グラフ上の点A・点B、直線AB（破線）をかいた図。' })
      };
    }
    if (n === 7) {
      const m = div(A.y, A.x), L2 = { m, c: sub(B.y, mul(m, B.x)) };
      const ans = ansLine(L2);
      const ms = [mt('FCOORD-LINE', lineTex({ m, c: fr(0) }), 'それは直線 OA の式。点 B を通る直線にしよう。')];
      if (!eq(div(1, m), m)) { const m2 = div(A.x, A.y); ms.push(mt('FCOORD-SLOPE', lineTex({ m: m2, c: sub(B.y, mul(m2, B.x)) }), '直線 OA の傾きは（y の増加量）÷（x の増加量）。逆になっていないか確かめよう。')); }
      return {
        prompt: `${head}点 B を通り、直線 OA に平行な直線の式を求めなさい。`, ans, matchers: ms,
        hints: ['平行な2つの直線は、傾きが等しい。', `直線 OA の傾きは ${Mx('\\dfrac{\\text{A の } y \\text{ 座標}}{\\text{A の } x \\text{ 座標}}')}。その傾きで、点 B を通る直線の式を考えよう。`],
        solution: solutionBox(`直線 OA の傾きは ${Mx(eqChain(`\\dfrac{${tex(A.y)}}{${tex(A.x)}}`, dfrac(tex(m))))}。求める直線は ${Mx(`y=${coefTex(m, 'x')}+b`)} で、点 B を通るので ${Mx(`${tex(B.y)}=${dfrac(tex(m))}\\times${tex(B.x)}+b`)}、${Mx(`b=${dfrac(tex(L2.c))}`)}。よって ${Mx(dfrac(lineTex(L2)))}。`, ans.html),
        point: '平行な直線は傾きが等しい。通る点を使って切片を求める。',
        // 答えの直線（B を通り OA に平行）は問題の図にかかず、解説の段階で出す
        hintHl: [[], [], ['aux:par']],
        diagram: base(null, { lines: [{ key: 'oa', ...lnum({ m, c: fr(0) }) }, { key: 'par', ...lnum(L2), cls: 'dash', aux: 'aux:par' }], title: '反比例のグラフと直線OA', desc: '座標平面に反比例のグラフ、点A・点B、直線OA（実線）をかいた図。' })
      };
    }
    const triDiagram = (title, desc) => base(null, { lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], polys: [tri], pts: [auxC], segs: [segOC], title, desc });
    const headL = `${head}直線 AB の式は ${Mx(dfrac(lineTex(L)))} です。`;
    if (n === 8) {
      const ans = ansRational(S);
      return {
        prompt: `${headL}△OAB の面積を求めなさい。`, ans,
        matchers: [mt('FCOORD-AREA', tex(mul(fr(1, 2), mul(c, s.xA + s.xB))), '△OAB は △OCB から △OCA をひいた形。足していないか確かめよう（C は直線 AB と y 軸の交点）。'),
          mt('FCOORD-AREA', tex(mul(c, s.xB - s.xA)), '三角形の面積は 底辺×高さ÷2。÷2 を忘れていないか確かめよう。')],
        hints: [`直線 AB と ${Mx('y')} 軸の交点を C とします。△OAB を、△OCB から △OCA をひいたものと考えよう。`,
          `OC を底辺とすると、△OCB の高さは点 B の ${Mx('x')} 座標、△OCA の高さは点 A の ${Mx('x')} 座標です。`],
        hintHl: [['aux:C'], ['aux:C', 'tri'], ['aux:C', 'tri']],
        solution: solutionBox(`直線 AB と ${Mx('y')} 軸の交点を C とすると ${Mx(`\\mathrm{C}${pointTex(C)}`)}、OC＝${Mx(tex(c))}。${Mx(`\\triangle\\mathrm{OAB}=\\triangle\\mathrm{OCB}-\\triangle\\mathrm{OCA}=\\dfrac{1}{2}\\times${tex(c)}\\times${s.xB}-\\dfrac{1}{2}\\times${tex(c)}\\times${s.xA}=${dfrac(tex(S))}`)}。`, ans.html),
        point: '座標平面の三角形は、y 軸上の線分を底辺にして分けて考えるとよい。',
        diagram: triDiagram('反比例のグラフと△OAB', '座標平面に反比例のグラフ、点A・点B、直線AB（破線）と、斜線をつけた△OABをかいた図。')
      };
    }
    if (n === 9 && s.v9 === 'a') {
      const rt = Mo.parsePlain(s.ratio), d = mul(rt, c);
      const pts = [P(0, sub(c, d)), P(0, add(c, d))].sort((p, q) => cmp(p.y, q.y));
      const ans = ansSet(pts);
      return {
        prompt: `${headL}△OAB の面積は ${Mx(dfrac(tex(S)))} です。${Mx('y')} 軸上に点 P をとります。△PAB の面積が △OAB の面積の ${Mx(dfrac(tex(rt)))} 倍になるような点 P の座標を、すべて求めなさい。`,
        ans, matchers: [mt('FCOORD-AREA', [cv(P(0, d)), cv(P(0, neg(d)))], 'P までの長さは、原点 O からではなく、直線 AB と y 軸の交点 C から測ろう。')],
        hints: [`直線 AB と ${Mx('y')} 軸の交点を C とすると、${Mx('y')} 軸上の点 P について △PAB＝△PCB−△PCA（または和）と考えられます。底辺を PC にしよう。`,
          `△PAB＝${Mx('\\dfrac{1}{2}')}×PC×（B と A の ${Mx('x')} 座標の差）。PC が OC の何倍になればよいかを考え、C の上側と下側の両方を探そう。`],
        hintHl: [['aux:C'], ['aux:C'], ['aux:C', 'tri']],
        solution: solutionBox(`直線 AB と ${Mx('y')} 軸の交点は ${Mx(`\\mathrm{C}${pointTex(C)}`)}、OC＝${Mx(tex(c))}。△PAB＝${Mx(`\\dfrac{1}{2}\\times\\mathrm{PC}\\times(${s.xB}-${s.xA})`)}、△OAB＝${Mx(`\\dfrac{1}{2}\\times\\mathrm{OC}\\times(${s.xB}-${s.xA})`)} なので、PC＝${Mx(dfrac(tex(rt)))}×OC＝${Mx(dfrac(tex(d)))}。C から上に ${Mx(dfrac(tex(d)))} の点と、下に ${Mx(dfrac(tex(d)))} の点の2つ。`, ans.html),
        point: '面積の条件を満たす点は、1つとは限らない。直線の上側と下側の両方を調べる。',
        diagram: triDiagram('反比例のグラフと△OAB', '座標平面に反比例のグラフ、点A・点B、直線AB（破線）と、斜線をつけた△OABをかいた図。') // 答えの点 P は図の範囲の計算に入れない
      };
    }
    if (n === 9) {
      const Pp = P(0, mul(2, c));
      const ans = ansCoord(Pp);
      return {
        prompt: `${headL}${Mx('y')} 軸上に O と異なる点 P をとり、△PAB と △OAB の面積が等しくなるようにします。点 P の座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-AREA', cv(P(0, neg(c))), '長さは原点 O からではなく、直線 AB と y 軸の交点 C から測ろう。')],
        hints: [`底辺 AB が共通なら、高さが等しければ面積は等しい。${Mx('y')} 軸上の点なら、直線 AB と ${Mx('y')} 軸の交点 C からの距離で考えよう。`,
          'PC＝OC となる点を、C から見て O と反対側に探そう。'],
        hintHl: [['aux:C'], ['aux:C'], ['aux:C', 'tri']],
        solution: solutionBox(`直線 AB と ${Mx('y')} 軸の交点は ${Mx(`\\mathrm{C}${pointTex(C)}`)}、OC＝${Mx(tex(c))}。PC＝OC となる点のうち O でないものは、C から上に ${Mx(tex(c))} 進んだ点で、${Mx('y')} 座標は ${Mx(`${tex(c)}+${tex(c)}=${tex(Pp.y)}`)}。`, ans.html),
        point: '底辺が共通な三角形は、高さが等しければ面積が等しい。',
        diagram: triDiagram('反比例のグラフと△OAB', '座標平面に反比例のグラフ、点A・点B、直線AB（破線）と、斜線をつけた△OABをかいた図。') // 答えの点 P は図の範囲の計算に入れない
      };
    }
    // n === 10：最短距離
    if (s.v10 === 'a') {
      const B2 = P(B.x, neg(B.y)), L2 = lineThrough(A, B2), xq = div(neg(L2.c), L2.m), Q = P(xq, 0);
      const ans = ansCoord(Q);
      const wrongX = div(neg(c), L.m);
      return {
        prompt: `${head}${Mx('x')} 軸上に点 Q をとります。AQ＋QB の長さが最も短くなるときの、点 Q の座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-SYMMETRY', cv(P(wrongX, 0)), 'それは直線 AB と x 軸の交点。A と B は x 軸の同じ側にあるので、一方を x 軸について対称移動しよう。')],
        hints: [`点 B を ${Mx('x')} 軸について対称移動した点 B′を考えよう。QB＝QB′になります。`,
          `AQ＋QB＝AQ＋QB′が最も短くなるのは、A、Q、B′が一直線に並ぶとき。B′の座標と直線 AB′の式を求めよう。`],
        hintHl: [['aux:refl'], ['aux:refl', 'aux:refl2'], ['aux:refl', 'aux:refl2']],
        solution: solutionBox(`B を ${Mx('x')} 軸について対称移動すると ${Mx(`\\mathrm{B'}${pointTex(B2)}`)}。直線 AB′の式を求める。${lineSolution(A, B2, 'A', 'B′', L2)}${Mx('y=0')} とすると ${Mx(`x=${dfrac(tex(xq))}`)}。`, ans.html),
        point: '折れ線の長さを最小にするときは、一方の点を対称移動して一直線にする。',
        diagram: base([fp(B2)], { pts: [{ name: 'B′', ...fp(B2), aux: 'aux:refl', prefer: -30 }], segs: [{ key: 'refl2', a: fp(A), b: fp(B2), cls: 'dash', aux: 'aux:refl2' }], title: '反比例のグラフと点A・B', desc: '座標平面に反比例のグラフと、グラフ上の点A・点Bをかいた図。点Qはx軸上にある。' })
      };
    }
    const A2 = P(neg(A.x), A.y), L2 = lineThrough(A2, B), Q = P(0, L2.c);
    const ans = ansCoord(Q);
    return {
      prompt: `${head}${Mx('y')} 軸上に点 Q をとります。AQ＋QB の長さが最も短くなるときの、点 Q の座標を求めなさい。`,
      ans, matchers: [mt('FCOORD-SYMMETRY', cv(C), 'それは直線 AB と y 軸の交点。A と B は y 軸の同じ側にあるので、一方を y 軸について対称移動しよう。')],
      hints: [`点 A を ${Mx('y')} 軸について対称移動した点 A′ を考えよう。AQ＝A′Q になります。`,
        `AQ＋QB＝A′Q＋QB が最も短くなるのは、A′、Q、B が一直線に並ぶとき。A′ の座標と直線 A′B の式を求めよう。`],
      hintHl: [['aux:refl'], ['aux:refl', 'aux:refl2'], ['aux:refl', 'aux:refl2']],
      solution: solutionBox(`A を ${Mx('y')} 軸について対称移動すると ${Mx(`\\mathrm{A'}${pointTex(A2)}`)}。直線 A′B の式を求める。${lineSolution(A2, B, 'A′', 'B', L2)}${Mx('y')} 軸との交点は切片なので ${Mx(`\\mathrm{Q}${dfrac(pointTex(Q))}`)}。`, ans.html),
      point: '折れ線の長さを最小にするときは、一方の点を対称移動して一直線にする。',
      diagram: base([fp(A2)], { pts: [{ name: 'A′', ...fp(A2), aux: 'aux:refl', prefer: 135 }], segs: [{ key: 'refl2', a: fp(A2), b: fp(B), cls: 'dash', aux: 'aux:refl2' }], title: '反比例のグラフと点A・B', desc: '座標平面に反比例のグラフと、グラフ上の点A・点Bをかいた図。点Qはy軸上にある。' })
    };
  }

  // 与えた x の値を、x 軸上の数と、グラフ上の点までの点線で示す（y 側には何も書かない）
  function xGuides(list) {
    const ticks = [], segs = [];
    for (const g of list) {
      if (g.x === 0) continue;
      ticks.push({ axis: 'x', v: g.x });
      segs.push({ key: 'gx' + g.x, a: { x: g.x, y: 0 }, b: { x: g.x, y: g.y }, cls: 'dot' });
    }
    return { ticks, segs };
  }

  /* ----- レーンB 場面1 ----- */
  function buildB1(n, s) {
    const a = Mo.parsePlain(s.a);
    const f = x => mul(a, mul(x, x));
    const A = P(s.p, f(s.p)), B = P(s.m, f(s.m));
    const curve = { key: 'curve', type: 'quadratic', a: num(a) };
    const qt = quadTex(a);
    const view = extra => viewFor([fp(A), fp(B)].concat(extra || []), { symX: true, minX: 4, minY: num(a) > 0 ? 6 : 2 }); // 下に開く放物線でも、y 軸の上に名前 y と O を置く余白をとる
    const dg = (pts, o) => ({ view: view(o && o.extra), curves: [curve], points: pts, lines: (o && o.lines) || [], segments: (o && o.segs) || [], ticks: (o && o.ticks) || [], title: (o && o.title) || '関数 y=ax² のグラフ', desc: (o && o.desc) || '座標平面に関数 y=ax² のグラフ（放物線）をかいた図。' });
    if (n === 1) {
      const ans = ansRational(a, null, ['a']);
      const ms = [mt('FCOORD-COEFF', tex(div(A.y, A.x)), `${Mx('y')} は ${Mx('x')} の2乗に比例する。${Mx('y\\div x')} ではなく、${Mx('y\\div x^2')} を計算しよう。`), mt('FCOORD-COEFF', tex(neg(a)), '符号を確かめよう。負の数の2乗は正になるよ。')];
      return {
        prompt: `${Mx('y')} は ${Mx('x')} の2乗に比例し、そのグラフは点 ${ptM('A', A)} を通ります。比例定数 ${Mx('a')} の値を求めなさい。`,
        ans, matchers: ms,
        hints: [`${Mx('y=ax^2')} に、点 A の座標を代入しよう。`, `${Mx(`${tex(A.y)}=a\\times${par(A.x)}^2`)}。${Mx(`${par(A.x)}^2`)} を先に計算しよう（負の数の2乗は正）。`],
        solution: solutionBox(`${Mx('y=ax^2')} に ${Mx(`x=${tex(A.x)},\\ y=${tex(A.y)}`)} を代入すると ${Mx(`${tex(A.y)}=a\\times${par(A.x)}^2=${s.p * s.p}a`)}。よって ${Mx(`a=${eqChain(`\\dfrac{${tex(A.y)}}{${s.p * s.p}}`, dfrac(tex(a)))}`)}。`, ans.html),
        point: `${Mx('y=ax^2')} の比例定数は、${Mx('y\\div x^2')} で求められる。`,
        diagram: dg([{ name: 'A', ...fp(A), tag: true }], { title: '関数 y=ax² のグラフと点A', desc: '座標平面に関数 y=ax² のグラフ（放物線）と、グラフ上の点Aをかいた図。' })
      };
    }
    if (n === 2) {
      const ans = ansCoord(B);
      const ms = [mt('FCOORD-SUBSTITUTE', cv(P(s.m, mul(a, 2 * s.m))), `${Mx('x^2')} は ${Mx('x\\times x')}。${Mx('x\\times 2')} ではないよ。`), mt('FCOORD-SUBSTITUTE', cv(P(s.m, mul(mul(a, a), s.m * s.m))), '2乗するのは x だけ。比例定数まで2乗していないか確かめよう。')];
      if (s.m < 0) ms.push(mt('FCOORD-SUBSTITUTE', cv(P(s.m, neg(B.y))), '負の数の2乗は正になるよ。'));
      return {
        prompt: `比例定数は ${Mx(`a=${dfrac(tex(a))}`)} です。この関数のグラフ上で、${Mx('x')} 座標が ${Mx(String(s.m))} である点 B の座標を求めなさい。`,
        ans, matchers: ms,
        hints: [`式は ${Mx(dfrac(qt))}。点 B はグラフ上にあるので、この式を満たします。`, `${Mx('x')} に ${Mx(String(s.m))} を代入しよう。${Mx(`${par(fr(s.m))}^2`)} を先に計算してから、比例定数をかけよう。`],
        solution: solutionBox(`${Mx(`y=${dfrac(tex(a))}\\times${par(fr(s.m))}^2=${dfrac(tex(a))}\\times${s.m * s.m}=${tex(B.y)}`)}。よって ${Mx(`\\mathrm{B}${pointTex(B)}`)}。`, ans.html),
        point: `${Mx('x^2')} を先に計算してから、比例定数をかける。`,
        diagram: dg([{ name: 'A', ...fp(A) }, { name: 'B', ...fp(B) }], { ...xGuides([fp(B)]), title: '関数 y=ax² のグラフと点A・B', desc: '座標平面に関数 y=ax² のグラフ（放物線）と、グラフ上の点A・点Bをかいた図。' })
      };
    }
    if (n === 3) {
      const ym = f(s.m3), yn = f(s.n3), rate = mul(a, s.m3 + s.n3);
      const ans = ansRational(rate);
      const ms = [];
      if (!eq(a, rate)) ms.push(mt('FCOORD-SLOPE', tex(a), `${Mx('y=ax^2')} の変化の割合は一定ではなく、比例定数とはちがうよ。`));
      const dy = sub(yn, ym);
      if (!eq(dy, rate)) ms.push(mt('FCOORD-SLOPE', tex(dy), 'それは y の増加量。x の増加量でわろう。'));
      const r3 = mul(a, s.n3 - s.m3);
      if (!eq(r3, rate)) ms.push(mt('FCOORD-SLOPE', tex(r3), '変化の割合＝（y の増加量）÷（x の増加量）。両端の y の値を先に求めよう。'));
      return {
        prompt: `この関数の式は ${Mx(dfrac(qt))} です。${Mx('x')} の値が ${Mx(String(s.m3))} から ${Mx(String(s.n3))} まで増加するときの、変化の割合を求めなさい。`,
        ans, matchers: ms,
        hints: [`変化の割合＝（${Mx('y')} の増加量）÷（${Mx('x')} の増加量）。`, `${Mx(`x=${s.m3}`)} のときと ${Mx(`x=${s.n3}`)} のときの ${Mx('y')} の値を、それぞれ求めよう。`],
        solution: solutionBox(`${Mx(`x=${s.m3}`)} のとき ${Mx(`y=${tex(ym)}`)}、${Mx(`x=${s.n3}`)} のとき ${Mx(`y=${tex(yn)}`)}。変化の割合は ${Mx(`\\dfrac{${tex(yn)}-${par(ym)}}{${s.n3}-${par(fr(s.m3))}}=${eqChain(`\\dfrac{${tex(dy)}}{${s.n3 - s.m3}}`, dfrac(tex(rate)))}`)}。（${Mx('y=ax^2')} の変化の割合は、一次関数とちがって一定ではない。）`, ans.html),
        point: `変化の割合＝（${Mx('y')} の増加量）÷（${Mx('x')} の増加量）。${Mx('y=ax^2')} では区間によって変わる。`,
        diagram: dg([], { extra: [fp(P(s.m3, ym)), fp(P(s.n3, yn))], ...xGuides([fp(P(s.m3, ym)), fp(P(s.n3, yn))]), title: '関数 y=ax² のグラフと x の値', desc: '座標平面に関数 y=ax² のグラフ（放物線）と、x の値が変わる両端を示す点線をかいた図。' })
      };
    }
    if (n === 4) {
      const ym = f(s.m4), yn = f(s.n4);
      let lo, hi;
      if (s.m4 < 0 && s.n4 > 0) {
        const far = Math.abs(s.m4) > Math.abs(s.n4) ? ym : yn;
        if (Mo.sign(a) > 0) { lo = fr(0); hi = far; } else { lo = far; hi = fr(0); }
      } else { lo = cmp(ym, yn) < 0 ? ym : yn; hi = cmp(ym, yn) < 0 ? yn : ym; }
      const ans = ansRange(lo, hi);
      const ms = [];
      const elo = cmp(ym, yn) < 0 ? ym : yn, ehi = cmp(ym, yn) < 0 ? yn : ym;
      if (!(eq(elo, lo) && eq(ehi, hi))) ms.push(mt('FCOORD-RANGE', { lo: tex(elo), hi: tex(ehi) }, 'x の変域に 0 がふくまれるときは、x=0 のときの y=0 も最大値か最小値になるよ。グラフをかいて確かめよう。'));
      const zero = s.m4 < 0 && s.n4 > 0;
      return {
        prompt: `この関数の式は ${Mx(dfrac(qt))} です。${Mx('x')} の変域が ${Mx(`${s.m4}\\leqq x\\leqq ${s.n4}`)} のとき、${Mx('y')} の変域を求めなさい。`,
        ans, matchers: ms,
        hints: [`グラフをかいて、${Mx('x')} の変域の中で ${Mx('y')} がいちばん大きいところ・小さいところを見よう。`, `${Mx('x')} の変域に ${Mx('0')} がふくまれるかを確かめよう。ふくまれるなら、${Mx('x=0')} のときの ${Mx('y')} も考えよう。`],
        solution: solutionBox(zero
          ? `${Mx('x')} の変域に 0 がふくまれるので、${Mx('x=0')} のとき ${Mx('y=0')} が${Mo.sign(a) > 0 ? '最小値' : '最大値'}。両端は ${Mx(`x=${s.m4}`)} で ${Mx(`y=${tex(ym)}`)}、${Mx(`x=${s.n4}`)} で ${Mx(`y=${tex(yn)}`)}。絶対値の大きい ${Mx(`x=${Math.abs(s.m4) > Math.abs(s.n4) ? s.m4 : s.n4}`)} のほうが${Mo.sign(a) > 0 ? '最大値' : '最小値'}。`
          : `${Mx('x')} の変域に 0 はふくまれないので、両端で最大・最小になる。${Mx(`x=${s.m4}`)} で ${Mx(`y=${tex(ym)}`)}、${Mx(`x=${s.n4}`)} で ${Mx(`y=${tex(yn)}`)}。`, ans.html),
        point: `${Mx('y=ax^2')} の変域は、${Mx('x')} の変域に 0 がふくまれるかどうかを先に確かめる。`,
        diagram: dg([], { extra: [{ x: s.m4, y: num(ym) }, { x: s.n4, y: num(yn) }], ...xGuides([{ x: s.m4, y: num(ym) }, { x: s.n4, y: num(yn) }]), title: '関数 y=ax² のグラフと x の変域', desc: '座標平面に関数 y=ax² のグラフ（放物線）と、x の変域の両端を示す点線をかいた図。' })
      };
    }
    const L = lineThrough(A, B);
    const ans = ansLine(L);
    return {
      prompt: `この関数のグラフ上の2点 A、B の ${Mx('x')} 座標は、それぞれ ${Mx(String(s.p))}、${Mx(String(s.m))} で、${ptM('A', A)}、${ptM('B', B)} です。直線 AB の式を求めなさい。`,
      ans, matchers: lineMatchers(A, L),
      hints: ['2点 A、B の座標から、まず傾きを求めよう。', `傾きが求まったら、点 A の座標を ${Mx('y=ax+b')} に代入して ${Mx('b')} を求めよう。`],
      solution: solutionBox(lineSolution(A, B, 'A', 'B', L), ans.html),
      point: '2点を通る直線は「傾き → 切片」の順に求める。式は y= から書く。',
      diagram: dg([{ name: 'A', ...fp(A), tag: true }, { name: 'B', ...fp(B), tag: true }], { lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], title: '関数 y=ax² のグラフと直線AB', desc: '座標平面に関数 y=ax² のグラフ（放物線）、グラフ上の点A・点B、直線AB（破線）をかいた図。' })
    };
  }

  /* ----- レーンB 場面2 ----- */
  function buildB2(n, s) {
    const a = Mo.parsePlain(s.a);
    const f = x => mul(a, mul(x, x));
    const A = P(s.u, f(s.u)), B = P(s.v, f(s.v)), O = P(0, 0);
    const L = lineThrough(A, B), c = L.c, C = P(0, c), S = shoelace(O, A, B);
    const curve = { key: 'curve', type: 'quadratic', a: num(a) };
    const qt = dfrac(quadTex(a));
    const head = `O は原点です。関数 ${Mx(qt)} のグラフ上に、2点 ${ptM('A', A)}、${ptM('B', B)} があります。`;
    const headL = `${head}直線 AB の式は ${Mx(dfrac(lineTex(L)))} です。`;
    const base = (o) => ({
      view: viewFor([fp(A), fp(B), fp(C)].concat((o && o.extra) || []), { symX: true, minX: 4 }),
      curves: [curve], points: [{ name: 'A', ...fp(A), prefer: 135, tag: true }, { name: 'B', ...fp(B), tag: true }].concat((o && o.pts) || []),
      lines: (o && o.lines) || [], segments: (o && o.segs) || [], polygons: (o && o.polys) || [], ticks: (o && o.ticks) || [],
      title: (o && o.title) || '関数 y=ax² のグラフと点A・B', desc: (o && o.desc) || '座標平面に関数 y=ax² のグラフ（放物線）と、グラフ上の点A・点Bをかいた図。'
    });
    const tri = { key: 'tri', pts: [fp(O), fp(A), fp(B)] };
    const auxC = { name: 'C', ...fp(C), aux: 'aux:C', prefer: 150 };
    const triBase = (title, desc) => base({ lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], polys: [tri], pts: [auxC], segs: [{ key: 'oc', a: fp(O), b: fp(C), cls: 'thick', aux: 'aux:C' }], title: title || '関数 y=ax² のグラフと△OAB', desc: desc || '座標平面に関数 y=ax² のグラフ（放物線）、点A・点B、直線AB（破線）と、斜線をつけた△OABをかいた図。' });
    if (n === 6 && s.v6 === 'a') {
      const ans = ansCoord(A);
      return {
        prompt: `O は原点です。関数 ${Mx(qt)} のグラフ上に2点 A、B があり、A、B の ${Mx('x')} 座標はそれぞれ ${Mx(String(s.u))}、${Mx(String(s.v))} です。点 A の座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-SUBSTITUTE', cv(P(s.u, neg(A.y))), '負の数の2乗は正になるよ。')],
        hints: [`式の ${Mx('x')} に ${Mx(String(s.u))} を代入しよう（${Mx(String(s.u))} は負の数）。`, `${Mx(`${par(fr(s.u))}^2`)} を先に計算しよう。負の数の2乗は正になります。`],
        solution: solutionBox(`${Mx(`y=${dfrac(tex(a))}\\times${par(fr(s.u))}^2=${dfrac(tex(a))}\\times${s.u * s.u}=${tex(A.y)}`)}。よって ${Mx(`\\mathrm{A}${pointTex(A)}`)}。`, ans.html),
        point: `負の数の2乗は正。${Mx('y=ax^2')}（${Mx('a>0')}）のグラフは ${Mx('x')} 軸より上にある。`,
        // A・B は名前だけ（A の座標が答え）。与えた x 座標は x 軸上の数と点線で示す
        diagram: { ...base(xGuides([fp(A), fp(B)])), points: [{ name: 'A', ...fp(A), prefer: 135 }, { name: 'B', ...fp(B) }] }
      };
    }
    if (n === 6) {
      const ans = ansRational(fr(s.u), null, ['x']);
      return {
        prompt: `O は原点です。関数 ${Mx(qt)} のグラフ上の点 A は、${Mx('y')} 座標が ${Mx(tex(A.y))} で、${Mx('x')} 座標は負の数です。点 A の ${Mx('x')} 座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-SUBSTITUTE', String(-s.u), `y=${tex(A.y)} となる x は2つある。x 座標が負のほうを選ぼう。`)],
        hints: [`${Mx(`y=${tex(A.y)}`)} となる ${Mx('x')} は、正と負の2つあります。`, `${Mx(`${tex(A.y)}=${dfrac(tex(a))}x^2`)} から ${Mx('x^2')} を求め、${Mx('x<0')} のほうを選ぼう。`],
        solution: solutionBox(`${Mx(`${tex(A.y)}=${dfrac(tex(a))}x^2`)} より ${Mx(`x^2=${s.u * s.u}`)}、${Mx(`x=\\pm${Math.abs(s.u)}`)}。${Mx('x<0')} なので ${Mx(`x=${s.u}`)}。`, ans.html),
        point: `${Mx('y=ax^2')} で ${Mx('y')} から ${Mx('x')} を求めると、${Mx('x')} は正と負の2つ。条件で選ぶ。`,
        // A は名前だけ（x 座標が答え）。与えた y 座標は y 軸上の数と点線で示す
        diagram: { ...base({ ticks: [{ axis: 'y', v: num(A.y) }], segs: [{ key: 'ya', a: { x: 0, y: num(A.y) }, b: fp(A), cls: 'dot' }] }), points: [{ name: 'A', ...fp(A), prefer: 135 }] }
      };
    }
    if (n === 7) {
      const ans = ansLine(L);
      return {
        prompt: `${head}直線 AB の式を求めなさい。`, ans, matchers: lineMatchers(A, L),
        hints: ['2点 A、B の座標から、まず傾きを求めよう。', `傾きが求まったら、点 A の座標を ${Mx('y=ax+b')} に代入して ${Mx('b')} を求めよう。`],
        solution: solutionBox(lineSolution(A, B, 'A', 'B', L), ans.html),
        point: '放物線上の2点を通る直線も、「傾き → 切片」の順に求める。',
        diagram: base({ lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], title: '関数 y=ax² のグラフと直線AB', desc: '座標平面に関数 y=ax² のグラフ（放物線）、点A・点B、直線AB（破線）をかいた図。' })
      };
    }
    if (n === 8) {
      const ans = ansRational(S);
      return {
        prompt: `${headL}△OAB の面積を求めなさい。`, ans,
        matchers: [mt('FCOORD-AREA', tex(mul(fr(1, 2), mul(c, s.v + s.u))), '高さは y 軸までの距離。点 A の x 座標は負なので、距離は符号をとった値にしよう。'),
          mt('FCOORD-AREA', tex(mul(c, s.v - s.u)), '三角形の面積は 底辺×高さ÷2。÷2 を忘れていないか確かめよう。')],
        hints: [`直線 AB と ${Mx('y')} 軸の交点を C として、△OAB を △OAC と △OBC に分けよう。`, `OC を共通の底辺にすると、それぞれの高さは A、B から ${Mx('y')} 軸までの距離です。`],
        hintHl: [['aux:C'], ['aux:C', 'tri'], ['aux:C', 'tri']],
        solution: solutionBox(`直線 AB と ${Mx('y')} 軸の交点は ${Mx(`\\mathrm{C}${pointTex(C)}`)}、OC＝${Mx(tex(c))}。${Mx(`\\triangle\\mathrm{OAC}=\\dfrac{1}{2}\\times${tex(c)}\\times${-s.u}`)}、${Mx(`\\triangle\\mathrm{OBC}=\\dfrac{1}{2}\\times${tex(c)}\\times${s.v}`)}。合わせて ${Mx(`\\dfrac{1}{2}\\times${tex(c)}\\times(${-s.u}+${s.v})=${dfrac(tex(S))}`)}。`, ans.html),
        point: 'y 軸をはさむ三角形は、y 軸上の線分を共通の底辺にして2つに分ける。',
        diagram: triBase()
      };
    }
    const headS = `${headL}△OAB の面積は ${Mx(dfrac(tex(S)))} です。`;
    if (n === 9 && s.v9 === 'a') {
      const xp = s.u + s.v, Pp = P(xp, f(xp));
      const ans = ansCoord(Pp);
      return {
        prompt: `${headS}放物線上に O と異なる点 P をとり、△PAB と △OAB の面積が等しくなるようにします。このような点 P のうち、${Mx('x')} 座標が ${Mx(String(s.u))} と ${Mx(String(s.v))} の間にあるものの座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-AREA', cv(P(xp, add(f(xp), c))), 'O を通り AB に平行な直線（切片 0）と放物線の交点を考えよう。')],
        hints: ['底辺 AB が共通なら、高さが等しい点を探せばよい。O を通り、直線 AB に平行な直線を考えよう。', 'その直線の傾きは直線 AB と同じ。その直線の式と放物線の式から、交点の x 座標を求めよう。'],
        hintHl: [['tri'], ['tri', 'aux:par'], ['tri', 'aux:par']],
        solution: solutionBox(`O を通り AB に平行な直線は ${Mx(`y=${coefTex(L.m, 'x')}`)}。放物線との交点は ${Mx(`${coefTex(a, 'x^2')}=${coefTex(L.m, 'x')}`)} より ${Mx('x=0')} と ${Mx(`x=${xp}`)}。${Mx('x=0')} は O なので、P の ${Mx('x')} 座標は ${Mx(String(xp))}、${Mx('y')} 座標は ${Mx(tex(Pp.y))}。`, ans.html),
        point: '底辺が共通な三角形の面積を等しくするには、平行線を使う（等積変形）。',
        diagram: base({ lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }, { key: 'par', m: num(L.m), c: 0, cls: 'dot', aux: 'aux:par' }], polys: [tri], title: '関数 y=ax² のグラフと△OAB', desc: '座標平面に関数 y=ax² のグラフ（放物線）、点A・点B、直線AB（破線）と、斜線をつけた△OABをかいた図。' })
      };
    }
    if (n === 9 && s.v9 === 'b') {
      const Pp = P(0, mul(2, c));
      const ans = ansCoord(Pp);
      return {
        prompt: `${headS}${Mx('y')} 軸上に O と異なる点 P をとり、△PAB と △OAB の面積が等しくなるようにします。点 P の座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-AREA', cv(P(0, neg(c))), '長さは原点 O からではなく、直線 AB と y 軸の交点 C から測ろう。')],
        hints: [`底辺 AB が共通。${Mx('y')} 軸上の点なら、直線 AB と ${Mx('y')} 軸の交点 C からの距離で高さを考えよう。`, 'PC＝OC となる点を、C から見て O と反対側（上側）に探そう。'],
        hintHl: [['aux:C'], ['aux:C'], ['aux:C', 'tri']],
        solution: solutionBox(`直線 AB と ${Mx('y')} 軸の交点は ${Mx(`\\mathrm{C}${pointTex(C)}`)}、OC＝${Mx(tex(c))}。PC＝OC で O でない点は、C から上に ${Mx(tex(c))} 進んだ点で、${Mx('y')} 座標は ${Mx(tex(Pp.y))}。`, ans.html),
        point: '底辺が共通な三角形は、高さが等しければ面積が等しい。',
        diagram: triBase()
      };
    }
    if (n === 9) {
      const B2 = P(B.x, neg(B.y)), L2 = lineThrough(A, B2), xq = div(neg(L2.c), L2.m), Q = P(xq, 0);
      const ans = ansCoord(Q);
      const wrongX = div(neg(c), L.m);
      return {
        prompt: `${head}${Mx('x')} 軸上に点 Q をとります。AQ＋QB の長さが最も短くなるときの、点 Q の座標を求めなさい。`,
        ans, matchers: [mt('FCOORD-SYMMETRY', cv(P(wrongX, 0)), 'それは直線 AB と x 軸の交点。A と B は x 軸の同じ側にあるので、一方を x 軸について対称移動しよう。')],
        hints: [`点 B を ${Mx('x')} 軸について対称移動した点 B′を考えよう。QB＝QB′になります。`, `A、Q、B′が一直線に並ぶとき AQ＋QB が最も短い。直線 AB′ と ${Mx('x')} 軸の交点を求めよう。`],
        hintHl: [['aux:refl'], ['aux:refl', 'aux:refl2'], ['aux:refl', 'aux:refl2']],
        solution: solutionBox(`B を ${Mx('x')} 軸について対称移動すると ${Mx(`\\mathrm{B'}${pointTex(B2)}`)}。直線 AB′の式を求める。${lineSolution(A, B2, 'A', 'B′', L2)}${Mx('y=0')} とすると ${Mx(`x=${dfrac(tex(xq))}`)}。`, ans.html),
        point: '折れ線の長さを最小にするときは、一方の点を対称移動して一直線にする。',
        diagram: base({ extra: [fp(B2)], pts: [{ name: 'B′', ...fp(B2), aux: 'aux:refl', prefer: -30 }], segs: [{ key: 'refl2', a: fp(A), b: fp(B2), cls: 'dash', aux: 'aux:refl2' }], desc: '座標平面に関数 y=ax² のグラフ（放物線）と、グラフ上の点A・点Bをかいた図。点Qはx軸上にある。' })
      };
    }
    // n === 10：動点と面積
    const t1 = s.t1, t2 = s.u + s.v - t1;
    const P1 = P(t1, f(t1)), P2 = P(t2, f(t2));
    const PQ = t => sub(add(mul(L.m, t), c), f(t));
    const T = mul(fr(1, 2), mul(s.v - s.u, PQ(t1)));
    const Kc = div(mul(2, T), s.v - s.u); // PQ の値
    const prod = add(div(Kc, a), s.u * s.v); // t1*t2
    const ans = ansSet([P1, P2]);
    const t0 = fr(s.u + s.v, 2), P0 = P(t0, f(t0)), Q0 = P(t0, add(mul(L.m, t0), c));
    const sumT = s.u + s.v;
    const quadEq = `t^2${sumT === 0 ? '' : (sumT > 0 ? `-${sumT === 1 ? '' : sumT}t` : `+${-sumT === 1 ? '' : -sumT}t`)}${Mo.sign(prod) === 0 ? '' : (Mo.sign(prod) > 0 ? '+' : '') + tex(prod)}=0`;
    return {
      prompt: `${headL}点 P は放物線上の A と B の間を動き、P の ${Mx('x')} 座標を ${Mx('t')}（${Mx(`${s.u}<t<${s.v}`)}）とします。P を通り ${Mx('y')} 軸に平行な直線と直線 AB との交点を Q とします。△PAB の面積が ${Mx(dfrac(tex(T)))} となるときの点 P の座標を、すべて求めなさい。`,
      ans, matchers: [],
      hints: [`PQ を底辺とみると、△PAB＝△PAQ＋△PBQ で、2つの三角形の高さの合計は A と B の ${Mx('x')} 座標の差です。`,
        `${Mx(`\\mathrm{P}\\left(t,\\ ${coefTex(a, 't^2')}\\right)`)}、Q は直線 AB 上で ${Mx('x')} 座標が ${Mx('t')} の点。PQ を ${Mx('t')} の式で表し、面積の式をつくろう。`],
      hintHl: [['aux:pq'], ['aux:pq'], ['aux:pq']],
      solution: solutionBox(`PQ＝${Mx(`\\left(${linearIn(L, 't')}\\right)-${coefTex(a, 't^2')}`)}。△PAB＝${Mx(`\\dfrac{1}{2}\\times\\mathrm{PQ}\\times\\{${s.v}-(${s.u})\\}`)}＝${Mx(dfrac(tex(T)))} より、PQ＝${Mx(dfrac(tex(Kc)))}。整理すると ${Mx(quadEq)}、${Mx(`${factorT(t1)}${factorT(t2)}=0`)} より ${Mx(`t=${t1},\\ ${t2}`)}（どちらも ${Mx(`${s.u}<t<${s.v}`)} を満たす）。答えは2つある。`, ans.html),
      point: '動く点の問題は、座標を文字で表して方程式をつくる。範囲に合う解をすべて答える。',
      diagram: base({ extra: [fp(P0)], lines: [{ key: 'ab', ...lnum(L), cls: 'dash' }], pts: [{ name: 'P', ...fp(P0), prefer: -90 }, { name: 'Q', ...fp(Q0), prefer: 90 }], segs: [{ key: 'pq', a: fp(P0), b: fp(Q0), cls: 'thick' }, { key: 'pa', a: fp(P0), b: fp(A), cls: 'dot' }, { key: 'pb', a: fp(P0), b: fp(B), cls: 'dot' }], title: '関数 y=ax² のグラフと動く点P', desc: '座標平面に関数 y=ax² のグラフ（放物線）、点A・点B、直線AB（破線）、A と B の間を動く点P と、P を通り y 軸に平行な直線と直線AB の交点Q をかいた図（P の位置は一例）。' })
    };
  }

  /* ============================================================
   * 場面の生成と検査
   * ============================================================ */
  const GEN = { A1: genA1, A2: genA2, B1: genB1, B2: genB2 };
  const BUILD = { A1: buildA1, A2: buildA2, B1: buildB1, B2: buildB2 };
  const sceneKey = (track, scene) => `${TRACKS[track].letter}${scene}`;
  function variantsFor(track, scene, ids) {
    const v = {};
    for (const slot of SLOTS[track]) if (slot.scene === scene) v['Q' + slot.n] = slot.variants[0];
    for (const id of ids || []) { const t = parseTemplateId(id); if (t && t.track === track && t.slot.scene === scene) v['Q' + t.n] = t.variant; }
    return v;
  }
  function safeParams(key, v) {
    if (key === 'A1') { const b = SAFE.A1[v.Q2]; const q3 = SAFE.A1Q3[v.Q3]; return { k: b.k, p: b.p, m: b.m, s: b.s, quad: q3.quad || null, rr: q3.rr || null, v2: v.Q2, v3: v.Q3 }; }
    if (key === 'A2') return { ...SAFE.A2, ratio: v.Q9 === 'a' ? '1/2' : null, v7: v.Q7, v9: v.Q9, v10: v.Q10 };
    if (key === 'B1') return { ...SAFE.B1 };
    return { ...SAFE.B2, v6: v.Q6, v9: v.Q9 };
  }
  // 場面の値が成り立つか（生成のたびに確かめる。tests でも同じ関数を使い、さらに別の計算でも確かめる）
  function sceneFailures(key, s) {
    const fail = [];
    const inRange = p => Math.abs(num(p.x)) <= X_MAX && Math.abs(num(p.y)) <= Y_MAX;
    try {
      if (key === 'A1') {
        const pts = [P(s.p, fr(s.k, s.p)), P(s.m, fr(s.k, s.m)), P(s.s, fr(s.k, s.s))];
        if (!pts.every(inRange)) fail.push('表示範囲外');
        if (eq(pts[0].x, pts[2].x)) fail.push('直線が垂直');
        const L = lineThrough(pts[0], pts[2]);
        if (!L || !lineDenOk(L, 3)) fail.push('直線の係数の分母');
        if (s.v2 === 'b' && (den(pts[1].y) < 2 || den(pts[1].y) > 5)) fail.push('Q2b の分母');
        if (s.v2 === 'a' && !isInt(pts[1].y)) fail.push('Q2a が整数でない');
        if (s.v3 === 'b' && (Math.abs(s.k) % s.rr !== 0 || Math.abs(s.k) / s.rr + s.rr > X_MAX)) fail.push('Q3b の半径');
      } else if (key === 'A2') {
        const A = P(s.xA, fr(s.k, s.xA)), B = P(s.xB, fr(s.k, s.xB));
        if (!(s.xA > 0 && s.xA < s.xB && isInt(A.y) && isInt(B.y))) fail.push('A・B の条件');
        const c = add(A.y, B.y);
        if (num(c) < 3 || num(c) > 12) fail.push('切片の範囲');
        if (s.v9 === 'a') { const d = mul(Mo.parsePlain(s.ratio), c); if (num(add(c, d)) > Y_MAX) fail.push('Q9a の範囲'); }
        if (s.v9 === 'b' && 2 * num(c) > Y_MAX) fail.push('Q9b の範囲');
      } else if (key === 'B1') {
        const a = Mo.parsePlain(s.a);
        for (const x of [s.p, s.m, s.m4, s.n4]) { const y = mul(a, x * x); if (!isInt(y) || Math.abs(num(y)) > Y_MAX || Math.abs(x) > 6) fail.push('点の値'); }
        if (s.p === s.m || s.p + s.m === 0) fail.push('Q5 の2点');
        if (!(s.m3 < s.n3 && s.m3 + s.n3 !== 0)) fail.push('Q3 の区間');
        if (!(s.m4 < s.n4) || (s.m4 < 0 && s.n4 > 0 && -s.m4 === s.n4)) fail.push('Q4 の区間');
      } else {
        const a = Mo.parsePlain(s.a), t2 = s.u + s.v - s.t1;
        if (!(s.u < 0 && s.v > 0 && s.u + s.v !== 0 && s.v - s.u >= 4)) fail.push('u・v の条件');
        const c = neg(mul(a, s.u * s.v));
        if (!isInt(c) || num(c) < 2 || num(c) > 12) fail.push('切片の範囲');
        if (!(s.u < s.t1 && s.t1 < t2 && t2 < s.v && s.t1 !== 0 && t2 !== 0)) fail.push('Q10 の t');
        if (s.v9 === 'b' && 2 * num(c) > Y_MAX) fail.push('Q9b の範囲');
      }
    } catch (e) { fail.push('例外: ' + e.message); }
    return fail;
  }
  function genScene(track, scene, v, seed) {
    const key = sceneKey(track, scene);
    for (let retry = 0; retry < MAX_RETRY; retry++) {
      const qSeed = fnv(seed, key, retry);
      const s = GEN[key](mulberry32(qSeed), v);
      if (s && !sceneFailures(key, s).length) return { key, params: s, seed: qSeed, retry };
    }
    return { key, params: safeParams(key, v), seed: 0, retry: MAX_RETRY };
  }

  /* ============================================================
   * 問題データ（共通仕様 §6）
   * ============================================================ */
  function makeQ(track, n, variant, scene, extra) {
    const slot = SLOTS[track].find(x => x.n === n);
    const b = BUILD[scene.key](n, scene.params);
    const templateId = templateIdOf(track, n, variant);
    const tag = (slot.tagByVariant && slot.tagByVariant[variant]) || slot.tag;
    const ans = b.ans;
    // 正答と同じ値になる見立ては外す
    const matchers = (b.matchers || []).filter(m => !sameAnswer(ans, m.value));
    const fingerprint = templateId + ':' + canonical(scene.params);
    const answerSpec = Object.assign({ formPolicy: { requireReducedFraction: true, simplestRadical: true, exactValue: true, orderInsensitive: ans.kind === 'unorderedSet', linearForm: ans.kind === 'linearExpression' ? 'y=ax+b' : null }, canonicalValue: ans.model }, ans);
    delete answerSpec.html;
    return {
      templateId, courseId: COURSE_ID, trackId: track, slot: n - 1, n, variant, scene: slot.scene, sceneLabel: SCENE_LABEL[slot.scene],
      subskillTag: tag, coverageGroup: [TAG_GROUP[tag]], responseMode: 'chain', difficulty: slot.diff[variant],
      templateSeed: extra.templateSeed, questionSeed: scene.seed, retry: scene.retry, fingerprint,
      generatedParams: scene.params, promptParts: [{ type: 'html', value: b.prompt }], prompt: b.prompt,
      diagramModel: { sceneKey: scene.key, params: scene.params }, diagram: b.diagram,
      answerSpec, answerKind: ans.kind, answer: ans.html, unit: ans.unit || null,
      misconceptionCodes: Array.from(new Set(matchers.map(m => m.code).filter(Boolean))), diagnosticMatchers: matchers,
      hints: [b.hints[0], b.hints[1], b.solution], hintHighlights: b.hintHl || [[], [], []],
      hintScope: { hint3: 'GIVE_UP', scope: 'question' }, workedSolution: b.solution, solution: b.solution, generalPoint: b.point,
      generatorConstraints: [], eligibleBlueprintYears: track === 'inverse' ? ['R02'] : ['R03', 'R04', 'R05', 'R06', 'R07', 'R08'],
      provenance: { rngVersion: RNG_VERSION, origin: 'original', note: '沖縄県入試の出題構造だけを参考にした独自生成' }
    };
  }
  // 見立ての値が正答と同じか（同じなら見立てに使わない）
  function sameAnswer(ans, v) {
    const s = x => String(x);
    if (ans.kind === 'rational' || ans.kind === 'radicalTerm') return s(v) === ans.latex;
    if (ans.kind === 'coordinate') return v && v.x === ans.x && v.y === ans.y;
    if (ans.kind === 'linearExpression') return s(v) === ans.latex;
    if (ans.kind === 'range') return v && v.lo === ans.lo && v.hi === ans.hi;
    if (ans.kind === 'unorderedSet') { const key = a => a.map(p => p.x + ',' + p.y).sort().join('|'); return Array.isArray(v) && key(v) === key(ans.points); }
    return false;
  }

  /* ---------- 1セットの配列と変種 ---------- */
  // recent: { Q2: ['a', …] } 直前のセットから順に。変種が2つなら直前と違うもの、3つなら直前2セットで出たものを避ける
  function chooseVariants(seed, track, recent) {
    const out = {};
    for (const slot of SLOTS[track]) {
      const key = 'Q' + slot.n;
      if (slot.variants.length === 1) { out[key] = slot.variants[0]; continue; }
      const avoid = ((recent && recent[key]) || []).slice(0, slot.variants.length - 1);
      const cands = slot.variants.filter(x => !avoid.includes(x));
      const r = mulberry32(fnv(seed, 'variant', track, key, COURSE_ID));
      out[key] = pick(r, cands.length ? cands : slot.variants);
    }
    return out;
  }
  function planSession(seed, track, recent) {
    const v = chooseVariants(seed, track, recent);
    return SLOTS[track].map(slot => templateIdOf(track, slot.n, v['Q' + slot.n]));
  }
  // 通常セット：2場面×5問
  function makeSession(seed, track, recent) {
    const ids = planSession(seed, track, recent);
    const out = [];
    for (const scene of [1, 2]) {
      const sSeed = fnv(seed, 'normal', 'scene' + scene, track, COURSE_ID);
      const sc = genScene(track, scene, variantsFor(track, scene, ids), sSeed);
      for (const id of ids) {
        const t = parseTemplateId(id);
        if (t.slot.scene !== scene) continue;
        const q = makeQ(track, t.n, t.variant, sc, { templateSeed: sSeed });
        q.replayId = fnv(q.fingerprint).toString(36);
        out.push(q);
      }
    }
    out.sort((a, b) => a.n - b.n);
    return out;
  }
  // 復習：まちがえた問題と同じ構造（同じ templateId）を、別の数値の新しい場面で1問ずつ
  // 答えの値の比べ用（復習で、もとの問題と同じ答えを出さないため）
  function answerKey(q) { return JSON.stringify(q && q.answerSpec ? q.answerSpec.canonicalValue : null); }
  // avoidAnswers[i]: i 番目の問題で避ける答え（answerKey）。もとの問題と同じ答えの値にならないようにする
  function makeReview(seed, templateIds, excludedFingerprints, avoidAnswers) {
    const excluded = new Set(excludedFingerprints || []);
    return templateIds.map((id, i) => {
      const t = parseTemplateId(id);
      if (!t) throw new Error('知らない templateId: ' + id);
      const v = variantsFor(t.track, t.slot.scene, [id]);
      const avoid = avoidAnswers && avoidAnswers[i];
      let q = null, fallback = null;
      for (let k = 0; k < 24; k++) {
        const sSeed = fnv(seed, 'review', i, id, k, COURSE_ID);
        const sc = genScene(t.track, t.slot.scene, v, sSeed);
        q = makeQ(t.track, t.n, t.variant, sc, { templateSeed: sSeed });
        if (excluded.has(q.fingerprint)) continue;
        if (!fallback) fallback = q;
        if (!avoid || answerKey(q) !== avoid) break;
      }
      if (excluded.has(q.fingerprint) || (avoid && answerKey(q) === avoid)) q = fallback || q;
      excluded.add(q.fingerprint);
      q.replayId = fnv(q.fingerprint).toString(36);
      return q;
    });
  }
  function makeQuestion(templateId, seed) { return makeReview(seed, [templateId], [])[0]; }
  function toSvg(diagram, hl, idBase) { return R.toSvg(diagram, hl, idBase); }

  root.FcoordQuestions = {
    COURSE_ID, RNG_VERSION, SCHEMA_VERSION, TRACKS, SCENE_LABEL, SLOTS, TAG_GROUP, COVERAGE_GROUP_MAP, COVERAGE_REQUIRED_GROUPS_BY_TRACK,
    X_MAX, Y_MAX, DEN_MAX, MAX_RETRY, SAFE,
    templateIdOf, parseTemplateId, chooseVariants, makeQFromScene: (track, n, variant, scene) => makeQ(track, n, variant, scene, { templateSeed: 0 }), planSession, makeSession, makeReview, makeQuestion, answerKey, genScene, sceneFailures, safeParams, variantsFor, toSvg, sameAnswer
  };
})(typeof window !== 'undefined' ? window : globalThis);
