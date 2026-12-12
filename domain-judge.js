// ===== 採点（DOM に触らない。tests からも呼ぶ） =====
// gradeAnswer(question, raws) → { status, kind, reason, message, studentLatex, code, diagnosis, hl }
//   raws は入力欄の値の配列（座標は [x, y]、2点の集合は [x1, y1, x2, y2]、変域は [下端, 上端]、それ以外は [式]）
//   status: correct / notReduced / negDenominator / wrong / unreadable / empty（empty・unreadable は採点しない＝消費しない）
//   kind:   correct / unfinished / notation / negDenominator / wrong / incomplete
// 数・根号は NyushiCore.gradeValue、直線の式は GraderCore.gradeEquation で採点する（どちらも共通部品。中身は直さない）。
// eval・Function は使わない。
var FCOORD_MESSAGES = {
  empty: '答えを入力してから決定しよう。',
  coordHalf: 'x 座標と y 座標の両方を入力してから決定しよう。',
  coordSep: 'x 座標と y 座標は、それぞれの欄に1つずつ書こう（かっこやコンマはいらないよ）。',
  setHalf: '書きかけの点があるよ。x 座標と y 座標の両方を入力しよう。',
  rangeHalf: '左と右の両方の欄を入力してから決定しよう。',
  rangeSep: '左の欄と右の欄に、数を1つずつ書こう。',
  noY: '式は「y=」から書こう。',
  lineUnreadable: '式として読み取れませんでした。y=ax+b の形で書こう。',
  radical: 'あと一歩：√の中をできるだけ小さくしよう',
  lineNotSimplified: '式は合っています。y=ax+b の形に整理しよう',
  lineUnreduced: 'あと一歩：約分しよう',
  lineDouble: '書き方：符号は1つにまとめよう',
  oneOfTwo: '1つは合っています。答えはもう1つあります。',
  missingOne: '答えはもう1つあります。',
  duplicate: '同じ点を2回書いているよ。答えはもう1つあります。',
  rangeSwap: '変域は、小さいほうの値を左に書こう（小さい値 ≦ y ≦ 大きい値）。',
  duplicateWrong: '同じ点を2回書いているよ。',
  bigExponent: '指数が大きすぎて読み取れません。式を書き直そう。',
  fracInteger: 'あと一歩：約分しよう'
};
// 「◯=」の注意。lhs は書いてよい文字（空なら何も書かない）
function fcoordLhsMessage(letter, lhs) {
  if (lhs && lhs.length) return 'この欄に「' + letter + '=」は書かないよ。「' + lhs[0] + '=」を付けるか、値だけを書こう。';
  return 'この欄に「' + letter + '=」は書かないよ。値だけを書こう。';
}
// 大きすぎる指数（^ の後ろが3けた以上の数）は読まない
function fcoordBigExponent(s) { return /\^\s*\{?\s*-?\s*\d{3,}/.test(fcoordStr(s)); }
// LaTeX の命令（\frac・\sqrt など）と \text{…} を除いた残りに文字があるか
function fcoordHasLetter(s) {
  var t = fcoordStr(s).replace(/\\text\s*\{[^{}]*\}/g, '').replace(/\\[a-zA-Z]+/g, '');
  return /[a-zA-Zａ-ｚＡ-Ｚ]/.test(t);
}
function fcoordHasRoot(s) { return /\\sqrt|√/.test(fcoordStr(s)); }
// 分子が0の分数（\frac{0}{5}・-\frac{0}{5}）
function fcoordZeroFrac(s) { return /\\d?frac\s*\{\s*-?\s*0+\s*\}/.test(fcoordStr(s)) || /(^|[^\d.])0+\s*\/\s*\d/.test(fcoordStr(s)); }
function fcoordStr(v) { return v == null ? '' : String(v); }
function fcoordResult(r, extra) {
  var o = { status: r.status, kind: r.kind || fcoordKind(r.status), reason: r.reason || '', message: r.message || '', studentLatex: r.studentLatex || '', code: '', diagnosis: '', hl: [] };
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k];
  return o;
}
function fcoordKind(status) {
  if (status === 'empty' || status === 'unreadable') return 'incomplete';
  return status;
}
// 値として合っている（正解・あと一歩・書き方・分母のマイナス）か
function fcoordValueOk(r) { return r && (r.status === 'correct' || r.status === 'notReduced' || r.status === 'negDenominator'); }
function fcoordConsumes(r) { return !(r.status === 'empty' || r.status === 'unreadable'); }

// 1つの数（座標・変域の欄も）。opts.units は書いてもよい単位
// opts.lhs: 前に書いてよい「◯=」の文字（x 座標の欄は ['x']、比例定数は ['a']。無ければ書かない）
function fcoordGradeNumber(raw, answerLatex, opts) {
  var lhs = opts && Array.isArray(opts.lhs) ? opts.lhs : [];
  var o = { lhs: lhs };
  if (opts && opts.units) o.units = opts.units;
  var s = fcoordStr(raw);
  if (fcoordBigExponent(s)) return { status: 'unreadable', kind: 'incomplete', reason: 'BIG_EXPONENT', message: FCOORD_MESSAGES.bigExponent };
  // 指定外の文字の「◯=」（x 座標の欄に y=、比例定数に x=・k= など）は採点しない
  var m = /^\s*(?:\\mathrm\{)?([a-zA-Z])\}?\s*=/.exec(s) || /=\s*(?:\\mathrm\{)?([a-zA-Z])\}?\s*$/.exec(s);
  if (m && lhs.indexOf(m[1]) < 0) return { status: 'unreadable', kind: 'incomplete', reason: 'LHS', message: fcoordLhsMessage(m[1], lhs) };
  var r;
  try { r = NyushiCore.gradeValue(s, answerLatex, o); }
  catch (e) { r = { status: 'unreadable', kind: 'incomplete', reason: 'error', message: '読み取れませんでした。答えを確かめて、もう一度決定しよう。' }; }
  if (r.status === 'notReduced' && r.reason === 'RADICAL_NOT_SIMPLE') r.message = FCOORD_MESSAGES.radical;
  if (fcoordValueOk(r)) {
    // 数の欄に文字が残る（0x・0a）・答えに無い √ が残る（0\sqrt{2}）は×
    var body = s;
    if (m) body = s.replace(/^\s*(?:\\mathrm\{)?[a-zA-Z]\}?\s*=/, '').replace(/=\s*(?:\\mathrm\{)?[a-zA-Z]\}?\s*$/, '');
    if (opts && opts.units) for (var u = 0; u < opts.units.length; u++) body = body.split(opts.units[u]).join('');
    // √ が残る答え：値が合っていても「√の中を小さく」のあと一歩（√144）は部品の判定をそのまま使う
    if (fcoordHasLetter(body) || (r.status === 'correct' && fcoordHasRoot(body) && !fcoordHasRoot(answerLatex))) return { status: 'wrong', kind: 'wrong', reason: 'leftover', message: '', studentLatex: r.studentLatex || '' };
    // 分子が0の分数は、整数になる分数と同じく約分の×（\frac{0}{1} と同じ扱い）
    if (r.status === 'correct' && fcoordZeroFrac(body)) return { status: 'notReduced', kind: 'unfinished', reason: 'FRACTION_NOT_REDUCED', message: FCOORD_MESSAGES.fracInteger, studentLatex: r.studentLatex || '' };
  }
  return r;
}
// 座標の1つの欄：かっこ・コンマを書いたら採点しない
function fcoordField(raw, answerLatex, axis) {
  var s = fcoordStr(raw);
  if (/[,，、]|\\left\s*\(|^\s*\(|\)\s*$/.test(s)) return { status: 'unreadable', kind: 'incomplete', reason: 'COORD_SEP', message: FCOORD_MESSAGES.coordSep };
  return fcoordGradeNumber(s, answerLatex, { lhs: [axis] });
}
// 欄ごとの結果をまとめる（1つでも値が違えば×、次にあと一歩・書き方、次に分母のマイナス）
function fcoordCombine(rs) {
  var i;
  for (i = 0; i < rs.length; i++) if (rs[i].status === 'wrong') return { status: 'wrong', kind: 'wrong', reason: 'value', message: '' };
  for (i = 0; i < rs.length; i++) if (rs[i].status === 'notReduced') return { status: 'notReduced', kind: rs[i].kind || 'unfinished', reason: rs[i].reason, message: rs[i].message || '' };
  for (i = 0; i < rs.length; i++) if (rs[i].status === 'negDenominator') return { status: 'negDenominator', kind: 'negDenominator', reason: rs[i].reason, message: rs[i].message || '' };
  return { status: 'correct', kind: 'correct', reason: '', message: '' };
}
function fcoordLatexOf(r, raw) { return r && r.studentLatex ? r.studentLatex : null; }
function fcoordPairLatex(rx, ry) {
  var x = fcoordLatexOf(rx), y = fcoordLatexOf(ry);
  if (x == null || y == null) return '';
  return '\\left({' + x + '},\\ {' + y + '}\\right)';
}
function fcoordIsBlank(raw) { return NyushiCore.isBlank(fcoordStr(raw)); }

/* ---------- 座標 ---------- */
function fcoordGradeCoord(raws, ans) {
  var bx = fcoordIsBlank(raws[0]), by = fcoordIsBlank(raws[1]);
  if (bx && by) return { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
  if (bx || by) return { status: 'empty', kind: 'incomplete', reason: 'half', message: FCOORD_MESSAGES.coordHalf };
  var rx = fcoordField(raws[0], ans.x, 'x'), ry = fcoordField(raws[1], ans.y, 'y');
  if (!fcoordConsumes(rx)) return rx;
  if (!fcoordConsumes(ry)) return ry;
  var c = fcoordCombine([rx, ry]);
  c.studentLatex = fcoordPairLatex(rx, ry);
  return c;
}

/* ---------- 2点の集合（順序を問わない） ---------- */
function fcoordGradeSet(raws, ans) {
  var n = ans.points.length, groups = [], i, j;
  for (i = 0; i < n; i++) groups.push([raws[2 * i], raws[2 * i + 1]]);
  var filled = [];
  for (i = 0; i < n; i++) {
    var b0 = fcoordIsBlank(groups[i][0]), b1 = fcoordIsBlank(groups[i][1]);
    if (b0 && b1) continue;
    if (b0 || b1) return { status: 'empty', kind: 'incomplete', reason: 'half', message: FCOORD_MESSAGES.setHalf };
    filled.push(groups[i]);
  }
  if (!filled.length) return { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
  // 読めるかを先に確かめる（読めない欄があれば採点しない）
  for (i = 0; i < filled.length; i++) for (j = 0; j < 2; j++) {
    var chk = fcoordField(filled[i][j], '0', j ? 'y' : 'x');
    if (!fcoordConsumes(chk)) return chk;
  }
  // 生徒の点 i と正答の点 j の組み合わせを全部採点し、合う数が最も多い対応を選ぶ（n=2）
  var grid = [];
  for (i = 0; i < filled.length; i++) {
    grid.push([]);
    for (j = 0; j < n; j++) {
      var rx = fcoordField(filled[i][0], ans.points[j].x, 'x'), ry = fcoordField(filled[i][1], ans.points[j].y, 'y');
      grid[i].push({ rx: rx, ry: ry, c: fcoordCombine([rx, ry]) });
    }
  }
  var perms = n === 2 ? [[0, 1], [1, 0]] : [[0]];
  var best = null;
  for (var p = 0; p < perms.length; p++) {
    var cs = [], ok = 0, right = 0;
    for (i = 0; i < filled.length; i++) { var g = grid[i][perms[p][i]]; cs.push(g); if (fcoordValueOk(g.c)) ok++; if (g.c.status === 'correct') right++; }
    if (!best || ok > best.ok || (ok === best.ok && right > best.right)) best = { cs: cs, ok: ok, right: right };
  }
  var latex = best.cs.map(function (g) { return fcoordPairLatex(g.rx, g.ry); });
  var studentLatex = latex.every(function (x) { return x; }) ? latex.join(',\\ ') : '';
  // 同じ点を2回
  if (filled.length === 2) {
    var same = fcoordValueOk(fcoordField(filled[1][0], fcoordLatexOf(grid[0][0].rx) || '0', 'x')) && fcoordValueOk(fcoordField(filled[1][1], fcoordLatexOf(grid[0][0].ry) || '0', 'y'));
    // 「答えはもう1つあります」は、重ねた点が正しいときだけ
    var dupOk = fcoordValueOk(grid[0][0].c) || (n === 2 && fcoordValueOk(grid[0][1].c));
    if (same && grid[0][0].rx.studentLatex && grid[0][0].ry.studentLatex) return { status: 'wrong', kind: 'wrong', reason: 'duplicate', message: dupOk ? FCOORD_MESSAGES.duplicate : FCOORD_MESSAGES.duplicateWrong, studentLatex: studentLatex };
  }
  if (filled.length < n) {
    return { status: 'wrong', kind: 'wrong', reason: 'missing', message: best.ok === filled.length ? FCOORD_MESSAGES.missingOne : '', studentLatex: studentLatex };
  }
  if (best.ok < n) return { status: 'wrong', kind: 'wrong', reason: 'value', message: best.ok ? FCOORD_MESSAGES.oneOfTwo : '', studentLatex: studentLatex };
  var c = fcoordCombine(best.cs.map(function (g) { return g.c; }));
  c.studentLatex = studentLatex;
  return c;
}

/* ---------- 変域 ---------- */
function fcoordGradeRange(raws, ans) {
  var b0 = fcoordIsBlank(raws[0]), b1 = fcoordIsBlank(raws[1]);
  if (b0 && b1) return { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
  if (b0 || b1) return { status: 'empty', kind: 'incomplete', reason: 'half', message: FCOORD_MESSAGES.rangeHalf };
  var sep = /[,，、]|\\le|\\ge|≦|≧|<|>|=/;
  if (sep.test(fcoordStr(raws[0])) || sep.test(fcoordStr(raws[1]))) return { status: 'unreadable', kind: 'incomplete', reason: 'RANGE_SEP', message: FCOORD_MESSAGES.rangeSep };
  var rl = fcoordGradeNumber(raws[0], ans.lo), rh = fcoordGradeNumber(raws[1], ans.hi);
  if (!fcoordConsumes(rl)) return rl;
  if (!fcoordConsumes(rh)) return rh;
  var c = fcoordCombine([rl, rh]);
  var ll = fcoordLatexOf(rl), hl = fcoordLatexOf(rh);
  c.studentLatex = ll != null && hl != null ? ll + '\\leqq y\\leqq ' + hl : '';
  if (c.status === 'wrong') {
    var sl = fcoordGradeNumber(raws[0], ans.hi), sh = fcoordGradeNumber(raws[1], ans.lo);
    if (fcoordValueOk(sl) && fcoordValueOk(sh) && ans.lo !== ans.hi) { c.reason = 'swap'; c.message = FCOORD_MESSAGES.rangeSwap; }
  }
  return c;
}

/* ---------- 直線の式（y= から書く） ---------- */
function fcoordSideLatex(side) {
  try {
    var r = NyushiCore.gradeValue(side, '0', { vars: ['x', 'y'], lhs: [], expand: false, reduce: false, radical: false });
    return r && r.studentLatex ? r.studentLatex : null;
  } catch (e) { return null; }
}
function fcoordGradeLine(raw, ans) {
  var s = fcoordStr(raw);
  if (NyushiCore.isBlank(s)) return { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
  if (fcoordBigExponent(s)) return { status: 'unreadable', kind: 'incomplete', reason: 'BIG_EXPONENT', message: FCOORD_MESSAGES.bigExponent };
  var r;
  try { r = GraderCore.gradeEquation(s, ans.latex, { mode: 'solved', allowSwap: true }); }
  catch (e) { return { status: 'unreadable', kind: 'incomplete', reason: 'error', message: FCOORD_MESSAGES.lineUnreadable }; }
  if (r.status === 'empty') return { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
  if (r.status === 'unreadable') {
    if (r.reason === 'noEquals') return { status: 'unreadable', kind: 'incomplete', reason: 'NO_Y', message: FCOORD_MESSAGES.noY };
    var g = '';
    try { g = GraderCore.message(r); } catch (e) { g = ''; }
    return { status: 'unreadable', kind: 'incomplete', reason: r.reason || 'unreadable', message: r.reason === 'emptySide' ? FCOORD_MESSAGES.noY : FCOORD_MESSAGES.lineUnreadable };
  }
  if (r.status === 'wrong' && r.reason === 'badExponent') return { status: 'unreadable', kind: 'incomplete', reason: 'BIG_EXPONENT', message: FCOORD_MESSAGES.bigExponent };
  var out = { status: r.status, kind: r.status, reason: r.reason || '', message: '' };
  // y について解いていない式（2y=-4x+20・3x+2y=18 など）：同じ直線なら×のまま「整理しよう」
  if (r.status === 'wrong' && r.reason === 'notSolved') {
    try {
      var eq = GraderCore.gradeEquation(s, ans.latex, { mode: 'equivalent' });
      if (eq.status === 'correct') out.message = FCOORD_MESSAGES.lineNotSimplified;
    } catch (e) { /* 同じ直線か確かめられないときは普通の× */ }
  }
  if (r.status === 'notReduced') {
    if (r.reason === 'doubleNegative') { out.kind = 'notation'; out.message = FCOORD_MESSAGES.lineDouble; }
    else if (r.reason === 'unreduced') { out.kind = 'unfinished'; out.message = FCOORD_MESSAGES.lineUnreduced; }
    else { out.kind = 'unfinished'; out.message = FCOORD_MESSAGES.lineNotSimplified; }
  }
  if (r.status === 'negDenominator') { out.kind = 'negDenominator'; try { out.message = GraderCore.message(r); } catch (e) { out.message = ''; } }
  var parts = s.split('=');
  // 入試ドリルの書き方の決まり（1x・x·3・0 の項 など）：GraderCore が○にした式の右辺を NyushiCore でも点検し、
  // 書き方の決まり違反なら ×（書き方）にする（採点の数学の判断.md）
  if (out.status === 'correct' && parts.length === 2) {
    var isY = function (t) { return /^\s*[yYｙＹ]\s*$/.test(t); };
    var rhs = isY(parts[0]) ? parts[1] : (isY(parts[1]) ? parts[0] : null);
    if (rhs != null) {
      try {
        var nr = NyushiCore.gradeValue(rhs, ans.latex.replace(/^y=/, ''), { vars: ['x'], lhs: [] });
        // 書き方（1x など）も、計算の残り（5·2・10^1・2·1x）も採り入れる
        if (nr.status === 'notReduced') { out.status = 'notReduced'; out.kind = nr.kind || 'unfinished'; out.reason = nr.reason; out.message = nr.message || FCOORD_MESSAGES.lineNotSimplified; }
      } catch (e) { /* 点検できないときは GraderCore の判定のまま */ }
    }
  }
  // 表示用：左辺・右辺を部品で描き直す（生の入力を MathJax に渡さない）
  if (parts.length === 2) {
    var L = fcoordSideLatex(parts[0]), Rr = fcoordSideLatex(parts[1]);
    if (L != null && Rr != null) out.studentLatex = L + '=' + Rr;
  }
  return out;
}

/* ---------- 誤答の見立て（値が一致したものだけ） ---------- */
function fcoordMatches(question, raws, value) {
  var spec = question.answerSpec, k = spec.kind;
  try {
    if (k === 'rational' || k === 'radicalTerm') return fcoordValueOk(fcoordGradeNumber(raws[0], value, spec));
    if (k === 'coordinate') return fcoordValueOk(fcoordGradeCoord(raws, value));
    if (k === 'range') return fcoordValueOk(fcoordGradeRange(raws, value));
    if (k === 'linearExpression') return fcoordValueOk(fcoordGradeLine(raws[0], { latex: value }));
    if (k === 'unorderedSet') return fcoordValueOk(fcoordGradeSet(raws, { points: value }));
  } catch (e) { return false; }
  return false;
}

function gradeAnswer(question, raws) {
  if (!question || !question.answerSpec) throw new Error('gradeAnswer: 問題に answerSpec がありません');
  var spec = question.answerSpec, k = spec.kind;
  var list = Array.isArray(raws) ? raws.map(fcoordStr) : [fcoordStr(raws)];
  var r;
  if (k === 'rational' || k === 'radicalTerm') {
    if (fcoordIsBlank(list[0])) r = { status: 'empty', kind: 'incomplete', reason: 'empty', message: FCOORD_MESSAGES.empty };
    else r = fcoordGradeNumber(list[0], spec.latex, spec);
    if (r.status === 'unreadable' && !r.message) r.message = FCOORD_MESSAGES.empty;
  } else if (k === 'coordinate') r = fcoordGradeCoord(list, spec);
  else if (k === 'unorderedSet') r = fcoordGradeSet(list, spec);
  else if (k === 'range') r = fcoordGradeRange(list, spec);
  else if (k === 'linearExpression') r = fcoordGradeLine(list[0], spec);
  else throw new Error('gradeAnswer: 知らない答えの種類 ' + k);
  var extra = {};
  if (r.status === 'empty' && !r.message) extra.message = FCOORD_MESSAGES.empty;
  if (r.status === 'wrong' && question.diagnosticMatchers) {
    for (var i = 0; i < question.diagnosticMatchers.length; i++) {
      var m = question.diagnosticMatchers[i];
      if (fcoordMatches(question, list, m.value)) { extra.code = m.code || ''; extra.diagnosis = m.message || ''; extra.hl = m.hl || []; break; }
    }
  }
  return fcoordResult(r, extra);
}
// 画面と同じ判定（○△×）。consumes が false のときは採点しない
function fcoordConsumesResult(r) { return NyushiCore.consumes(r); }
