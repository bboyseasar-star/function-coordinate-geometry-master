/* 関数と座標図形：座標平面の SVG。座標（数学）→ 画面（px）の変換は makeTransform の1か所だけで行う。
 * 図は描画のためだけに使い、正答の計算には使わない（正答は questions.js の数学モデルから求める）。
 * 区別は色だけに頼らず、線の種類（実線・破線・点線）と点の名前で行う。 */
(function (root) {
  'use strict';
  const W = 600, H = 400, PAD = 26;
  const RATIO_MAX = 3;            // 縦と横の1目もりの比の上限（円がある図は 1:1）
  const DOT_R = 4;
  const FS = 19;                  // 点の名前の文字の大きさ
  const LABEL_GAP = 3;            // 文字どうし・文字と点の間（px）
  const LABEL_R = [15, 21, 28, 36, 46];   // 点から文字の中心までの距離の候補（px）

  /* ---------- 座標変換（ここだけ） ---------- */
  function makeTransform(view) {
    const xspan = view.x1 - view.x0, yspan = view.y1 - view.y0;
    let sx = (W - 2 * PAD) / xspan, sy = (H - 2 * PAD) / yspan;
    if (view.equal) { const s = Math.min(sx, sy); sx = s; sy = s; }
    else if (sx / sy > RATIO_MAX) sx = sy * RATIO_MAX;
    else if (sy / sx > RATIO_MAX) sy = sx * RATIO_MAX;
    const ox = PAD + ((W - 2 * PAD) - sx * xspan) / 2;
    const oy = PAD + ((H - 2 * PAD) - sy * yspan) / 2;
    const toPx = (x, y) => ({ X: ox + (x - view.x0) * sx, Y: oy + (view.y1 - y) * sy });
    return { sx, sy, toPx, box: { X0: ox, Y0: oy, X1: ox + sx * xspan, Y1: oy + sy * yspan } };
  }

  /* ---------- 幾何の小物（px） ---------- */
  const f1 = v => Math.round(v * 10) / 10;
  function rectOf(cx, cy, w, h) { return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 }; }
  const rectsOverlap = (A, B, gap) => !(A.x1 + gap <= B.x0 || B.x1 + gap <= A.x0 || A.y1 + gap <= B.y0 || B.y1 + gap <= A.y0);
  function segRectHit(a, b, R) {
    // 線分 ab が長方形 R と交わるか（端点が中、または辺と交差）
    const inside = p => p.X >= R.x0 && p.X <= R.x1 && p.Y >= R.y0 && p.Y <= R.y1;
    if (inside(a) || inside(b)) return true;
    const cross = (p1, p2, p3, p4) => {
      const d = (p, q, r) => (q.X - p.X) * (r.Y - p.Y) - (q.Y - p.Y) * (r.X - p.X);
      const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
      return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
    };
    const c = [{ X: R.x0, Y: R.y0 }, { X: R.x1, Y: R.y0 }, { X: R.x1, Y: R.y1 }, { X: R.x0, Y: R.y1 }];
    for (let i = 0; i < 4; i++) if (cross(a, b, c[i], c[(i + 1) % 4])) return true;
    return false;
  }
  function textSize(text) { return { w: Math.max(14, String(text).length * 12 + 2), h: FS + 2 }; }

  /* ---------- 図を描く部品の列（px）に直す ---------- */
  // 曲線は区間ごとの折れ線。表示範囲の外では切る
  function curvePolylines(cv, view, T) {
    const f = cv.type === 'inverse' ? x => cv.k / x : x => cv.a * x * x;
    const out = []; let cur = [];
    const N = 900, yLo = view.y0, yHi = view.y1;
    for (let i = 0; i <= N; i++) {
      const x = view.x0 + (view.x1 - view.x0) * i / N;
      if (cv.type === 'inverse' && Math.abs(x) < 1e-9) { if (cur.length > 1) out.push(cur); cur = []; continue; }
      const y = f(x);
      const prevX = i ? view.x0 + (view.x1 - view.x0) * (i - 1) / N : null;
      if (cv.type === 'inverse' && prevX !== null && prevX < 0 && x > 0) { if (cur.length > 1) out.push(cur); cur = []; }
      if (y < yLo || y > yHi) { if (cur.length > 1) out.push(cur); cur = []; continue; }
      cur.push(T.toPx(x, y));
    }
    if (cur.length > 1) out.push(cur);
    return out;
  }
  // 直線 y=mx+c を表示範囲で切った線分
  function clipLine(L, view) {
    const pts = [];
    const add = (x, y) => { if (x >= view.x0 - 1e-9 && x <= view.x1 + 1e-9 && y >= view.y0 - 1e-9 && y <= view.y1 + 1e-9) pts.push({ x, y }); };
    add(view.x0, L.m * view.x0 + L.c); add(view.x1, L.m * view.x1 + L.c);
    if (L.m !== 0) { add((view.y0 - L.c) / L.m, view.y0); add((view.y1 - L.c) / L.m, view.y1); }
    if (pts.length < 2) return null;
    pts.sort((a, b) => a.x - b.x);
    return [pts[0], pts[pts.length - 1]];
  }
  function gridStep(s) { for (const k of [1, 2, 5, 10]) if (k * s >= 13) return k; return 10; }

  // 描画用の配置をすべて計算する（検査でも使う）。hl は強調・補助を出す key の集合
  function layout(diagram, hl) {
    const H_ = new Set(hl || []);
    const show = it => !it.aux || H_.has(it.aux);
    const view = diagram.view, T = makeTransform(view);
    const strokes = [];            // 文字を避ける線（px の線分）
    const shapes = { grid: [], axes: [], polys: [], circles: [], curves: [], lines: [], segs: [], dots: [], labels: [] };
    // 方眼（うすく）
    const gx = gridStep(T.sx), gy = gridStep(T.sy);
    for (let x = Math.ceil(view.x0 / gx) * gx; x <= view.x1 + 1e-9; x += gx) if (x !== 0) shapes.grid.push([T.toPx(x, view.y0), T.toPx(x, view.y1)]);
    for (let y = Math.ceil(view.y0 / gy) * gy; y <= view.y1 + 1e-9; y += gy) if (y !== 0) shapes.grid.push([T.toPx(view.x0, y), T.toPx(view.x1, y)]);
    // 軸
    const xa = [T.toPx(view.x0, 0), T.toPx(view.x1, 0)], ya = [T.toPx(0, view.y0), T.toPx(0, view.y1)];
    shapes.axes.push(xa, ya); strokes.push(xa, ya);
    for (const pg of diagram.polygons || []) if (show(pg)) {
      const pts = pg.pts.map(p => T.toPx(p.x, p.y));
      shapes.polys.push({ key: pg.key, pts, hl: H_.has(pg.key) });
      for (let i = 0; i < pts.length; i++) strokes.push([pts[i], pts[(i + 1) % pts.length]]);
    }
    for (const c of diagram.circles || []) if (show(c)) {
      const C = T.toPx(c.c.x, c.c.y);
      shapes.circles.push({ key: c.key, C, r: c.r * T.sx, cls: c.cls || '' });
      for (let i = 0; i < 48; i++) {
        const a1 = i / 48 * 2 * Math.PI, a2 = (i + 1) / 48 * 2 * Math.PI;
        const seg = [{ X: C.X + c.r * T.sx * Math.cos(a1), Y: C.Y + c.r * T.sy * Math.sin(a1) }, { X: C.X + c.r * T.sx * Math.cos(a2), Y: C.Y + c.r * T.sy * Math.sin(a2) }];
        seg.w = 4; // 円の線に文字がかかると読みにくいので、ほかの線より強く避ける
        strokes.push(seg);
      }
    }
    for (const cv of diagram.curves || []) {
      const polys = curvePolylines(cv, view, T);
      shapes.curves.push({ key: cv.key, polys });
      for (const pl of polys) for (let i = 0; i + 1 < pl.length; i += 6) strokes.push([pl[i], pl[Math.min(i + 6, pl.length - 1)]]);
    }
    for (const L of diagram.lines || []) if (show(L)) {
      const seg = clipLine(L, view);
      if (!seg) continue;
      const a = T.toPx(seg[0].x, seg[0].y), b = T.toPx(seg[1].x, seg[1].y);
      shapes.lines.push({ key: L.key, a, b, cls: L.cls || '', hl: H_.has(L.key) });
      strokes.push([a, b]);
    }
    for (const s of diagram.segments || []) if (show(s)) {
      const a = T.toPx(s.a.x, s.a.y), b = T.toPx(s.b.x, s.b.y);
      shapes.segs.push({ key: s.key, a, b, cls: s.cls || '', hl: H_.has(s.key) });
      strokes.push([a, b]);
    }
    // 点と名前
    const pts = (diagram.points || []).filter(show).map(p => ({ ...p, px: T.toPx(p.x, p.y) }));
    const O = T.toPx(0, 0);
    const blocks = pts.map(p => rectOf(p.px.X, p.px.Y, DOT_R * 2, DOT_R * 2));
    blocks.push(rectOf(O.X, O.Y, 4, 4));
    const placed = [];
    const inBox = R => R.x0 >= 2 && R.y0 >= 2 && R.x1 <= W - 2 && R.y1 <= H - 2;
    function place(key, text, anchor, prefer, italic) {
      const sz = textSize(text);
      let best = null;
      for (const r of LABEL_R) {
        for (let k = 0; k < 8; k++) {
          const ang = (prefer + [0, 45, -45, 90, -90, 135, -135, 180][k]) * Math.PI / 180;
          const cx = anchor.X + Math.cos(ang) * (r + sz.w / 4), cy = anchor.Y - Math.sin(ang) * r;
          const R = rectOf(cx, cy, sz.w, sz.h);
          if (!inBox(R)) continue;
          if (placed.some(L => rectsOverlap(L.rect, R, LABEL_GAP))) continue;
          if (blocks.some(B => rectsOverlap(B, R, LABEL_GAP))) continue;
          const hits = strokes.reduce((n, s) => n + (segRectHit(s[0], s[1], R) ? (s.w || 1) : 0), 0);
          if (!best || hits < best.hits) best = { cx, cy, R, hits };
          if (hits === 0) break;
        }
        if (best && best.hits === 0) break;
      }
      if (!best) { const R = rectOf(anchor.X, anchor.Y - 18, sz.w, sz.h); best = { cx: anchor.X, cy: anchor.Y - 18, R, hits: 99, failed: true }; }
      const L = { key, text, x: best.cx, y: best.cy, rect: best.R, italic: !!italic, failed: !!best.failed };
      placed.push(L);
      return L;
    }
    // 軸の名前を先に置く（x は右端の下、y は上端の右、O は原点の左下）
    shapes.labels.push(place('ax:x', 'x', { X: xa[1].X - 8, Y: xa[1].Y }, -60, true));
    shapes.labels.push(place('ax:y', 'y', { X: ya[1].X, Y: ya[1].Y + 6 }, 0, true));
    shapes.labels.push(place('ax:O', 'O', O, -135, false));
    for (const p of pts) {
      shapes.dots.push({ name: p.name, px: p.px, open: !!p.open });
      shapes.labels.push(place('pt:' + p.name, p.name, p.px, p.prefer == null ? 45 : p.prefer, false));
    }
    return { T, shapes, strokes, labels: placed, pts };
  }

  const escXml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const poly = pl => pl.map(p => `${f1(p.X)},${f1(p.Y)}`).join(' ');
  function toSvg(diagram, hl, idBase) {
    const id = idBase || 'fig';
    const { shapes } = layout(diagram, hl);
    const o = [];
    o.push(`<defs><pattern id="${id}-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" class="hatch"/></pattern><marker id="${id}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrowhead"/></marker></defs>`);
    for (const g of shapes.grid) o.push(`<line class="grid" x1="${f1(g[0].X)}" y1="${f1(g[0].Y)}" x2="${f1(g[1].X)}" y2="${f1(g[1].Y)}"/>`);
    for (const pg of shapes.polys) o.push(`<polygon class="area${pg.hl ? ' hl' : ''}" data-k="${escXml(pg.key)}" points="${poly(pg.pts)}" fill="url(#${id}-hatch)"/>`);
    for (const a of shapes.axes) o.push(`<line class="axis" x1="${f1(a[0].X)}" y1="${f1(a[0].Y)}" x2="${f1(a[1].X)}" y2="${f1(a[1].Y)}" marker-end="url(#${id}-arrow)"/>`);
    for (const c of shapes.circles) o.push(`<circle class="circ ${c.cls}" data-k="${escXml(c.key)}" cx="${f1(c.C.X)}" cy="${f1(c.C.Y)}" r="${f1(c.r)}"/>`);
    for (const cv of shapes.curves) for (const pl of cv.polys) o.push(`<polyline class="curve" data-k="${escXml(cv.key)}" points="${poly(pl)}"/>`);
    for (const L of shapes.lines) o.push(`<line class="ln ${L.cls}${L.hl ? ' hl' : ''}" data-k="${escXml(L.key)}" x1="${f1(L.a.X)}" y1="${f1(L.a.Y)}" x2="${f1(L.b.X)}" y2="${f1(L.b.Y)}"/>`);
    for (const s of shapes.segs) o.push(`<line class="ln ${s.cls}${s.hl ? ' hl' : ''}" data-k="${escXml(s.key)}" x1="${f1(s.a.X)}" y1="${f1(s.a.Y)}" x2="${f1(s.b.X)}" y2="${f1(s.b.Y)}"/>`);
    for (const d of shapes.dots) o.push(`<circle class="dot${d.open ? ' open' : ''}" cx="${f1(d.px.X)}" cy="${f1(d.px.Y)}" r="${DOT_R}"/>`);
    for (const l of shapes.labels) {
      const body = l.italic ? `<tspan font-style="italic">${escXml(l.text)}</tspan>` : escXml(l.text);
      o.push(`<text class="lb" x="${f1(l.x)}" y="${f1(l.y)}" font-size="${FS}" text-anchor="middle" dominant-baseline="central">${body}</text>`);
    }
    return `<svg class="fig" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${escXml(diagram.title)}</title><desc id="${id}-d">${escXml(diagram.desc)}</desc>${o.join('')}</svg>`;
  }

  root.FcoordRenderer = { W, H, PAD, DOT_R, LABEL_GAP, makeTransform, layout, toSvg, rectsOverlap, segRectHit };
})(typeof window !== 'undefined' ? window : globalThis);
