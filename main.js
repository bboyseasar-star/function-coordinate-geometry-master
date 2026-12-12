(() => {
  'use strict';
  const Q = window.FcoordQuestions;
  const KEYS = { course: `nyushi-series:v2:course:${Q.COURSE_ID}`, history: `nyushi-series:v2:history:${Q.COURSE_ID}` };
  const CLEAR_SCORE = 9;          // 10問中9問以上でクリア
  const NEXT_GUARD_MS = 500;
  const SUBMIT_GUARD_MS = 400;
  const HISTORY_MAX = 20;
  const app = document.querySelector('#app');
  const handwriting = window.SquareRootsHandwriting; // 兄弟アプリと同じ手書き部品
  const memory = new Map();
  let state = { screen: 'HOME' };

  const BUTTONS = {
    frac: { latex: '\\frac{#0}{#?}', label: '分数', aria: '分数を入れる', mode: 'placeholder' },
    sqrt: { latex: '\\sqrt{#0}', label: '√', aria: '根号（ルート）を入れる', mode: 'placeholder' }
  };
  const CLEAR_MESSAGES = ['クリア！ 関数と図形をつなげて考えられたね。', 'クリア！ 座標から長さ・面積を求める力がついてきたね。', 'クリア！ この調子で入試本番も落ち着いていこう。'];

  /* ---------- 保存（すべて try-catch。使えない端末ではメモリに置く） ---------- */
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v === null && memory.has(k) ? memory.get(k) : v; } catch { return memory.has(k) ? memory.get(k) : null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { memory.set(k, v); } },
    del(k) { try { localStorage.removeItem(k); } catch { /* 使えない環境 */ } memory.delete(k); }
  };
  function readJSON(key, fallback) {
    try {
      const v = JSON.parse(store.get(key));
      return v && typeof v === 'object' && v.schemaVersion === Q.SCHEMA_VERSION ? v : fallback;
    } catch { return fallback; }
  }
  const emptyCourse = () => ({ schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION, highest: 0, highestByTrack: {}, failed: [], recentVariants: {} });
  function courseData() {
    const c = readJSON(KEYS.course, null);
    if (!c) return emptyCourse();
    return { ...emptyCourse(), ...c, highestByTrack: c.highestByTrack && typeof c.highestByTrack === 'object' ? c.highestByTrack : {}, recentVariants: c.recentVariants && typeof c.recentVariants === 'object' ? c.recentVariants : {}, failed: Array.isArray(c.failed) ? c.failed : [] };
  }
  const historyItems = () => { const h = readJSON(KEYS.history, null); return h && Array.isArray(h.items) ? h.items.filter(x => x && typeof x === 'object') : []; };
  function saveCourse(patch) { store.set(KEYS.course, JSON.stringify({ ...courseData(), ...patch, schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION })); }
  function addHistory(score, total, status, track) {
    const items = [{ when: new Date().toLocaleString('ja-JP'), track, score, total, status }, ...historyItems()].slice(0, HISTORY_MAX);
    store.set(KEYS.history, JSON.stringify({ schemaVersion: Q.SCHEMA_VERSION, items }));
  }

  /* ---------- 表示の小物 ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  let mathJaxWarned = false;
  function typeset(root) {
    const mj = window.MathJax;
    // 数式は Tab で1つずつ止まらないようにする（読み上げの部品が付ける tabindex を外す）
    if (mj && mj.typesetPromise) return mj.typesetPromise([root || app]).then(() => { (root || app).querySelectorAll('mjx-container[tabindex]').forEach(e => e.removeAttribute('tabindex')); }).catch(() => {});
    return Promise.resolve();
  }
  // MathJax が読めないとき（CDN の失敗・遅れ）は、生の LaTeX を見せずにお知らせを出す
  function watchMathJax() {
    setTimeout(() => {
      if (window.MathJax && window.MathJax.typesetPromise) { typeset(); return; }
      if (mathJaxWarned) return;
      mathJaxWarned = true;
      document.documentElement.classList.add('no-mathjax');
      const bar = document.createElement('div');
      bar.className = 'mj-warning'; bar.setAttribute('role', 'alert');
      bar.innerHTML = '数式を表示する部品を読みこめませんでした。インターネットにつながっているか確かめて、<button type="button" class="ghost" id="mj-reload">ページを読みこみ直す</button>';
      document.body.append(bar);
      bar.querySelector('#mj-reload').onclick = () => location.reload();
    }, 10000);
  }
  const dfrac = html => String(html).replace(/\\frac(?![A-Za-z])/g, '\\dfrac');
  // 生徒の答えの表示。生の入力は MathJax に渡さず、部品が描き直した studentLatex だけを数式にする
  function answerView(a) {
    if (a.input === 'GIVE_UP') return '（ヒント3を使用）';
    if (a.studentLatex) return `\\(${esc(dfrac(a.studentLatex))}\\)`;
    const raw = Array.isArray(a.input) ? a.input.filter(Boolean).join(' , ') : String(a.input || '');
    return `<span class="tex2jax_ignore mathjax_ignore">${esc(plainOf(raw))}</span>`;
  }
  // 描き直せなかった答えは、LaTeX の命令を外した読みやすい文字にする（生の LaTeX を見せない。長すぎる答えは省く）
  function plainOf(raw) {
    let t = String(raw);
    for (let i = 0; i < 4; i++) t = t.replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)').replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)');
    t = t.replace(/\\(cdot|times)/g, '×').replace(/\\div/g, '÷').replace(/\\(left|right)/g, '').replace(/\\(leqq|le)/g, '≦').replace(/\\(geqq|ge)/g, '≧')
      .replace(/\\[a-zA-Z]+/g, '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
    return t.length > 40 ? t.slice(0, 40) + '…' : t;
  }
  function confetti(big) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'confetti'; layer.setAttribute('aria-hidden', 'true');
    const palettes = [['#3730a3', '#f59e0b', '#0891b2', '#db2777'], ['#16a34a', '#facc15', '#6366f1', '#f97316'], ['#7c3aed', '#14b8a6', '#f43f5e', '#eab308']];
    const colors = palettes[Date.now() % palettes.length];
    const n = big ? 90 : 26;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.left = `${(i * 37) % 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${(i % 10) * 60}ms`;
      p.style.setProperty('--drift', `${((i * 53) % 120) - 60}px`);
      layer.append(p);
    }
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2600);
  }
  // 確認のモーダル（modal-dialog.js）が開いている間は、決定・ヒント・ホーム・次へを受け付けない
  const modalOpen = () => !!window.AppModal?.isOpen?.();
  const trackLabel = t => (Q.TRACKS[t] ? Q.TRACKS[t].label : '');

  /* ---------- HOME ---------- */
  function home() {
    state = { screen: 'HOME' };
    handwriting?.reset(false);
    const h = historyItems();
    const statusText = x => (x.status === 'clear' ? 'クリア' : x.status === 'interrupted' ? '中断' : '挑戦中');
    app.innerHTML = `<section class="home"><div class="start"><div class="start-in"><h1 class="title"><span class="emoji-icon">👹</span>高校入試対策シリーズ<br>〜関数と座標図形〜</h1>`
      + `<div class="start-buttons"><button class="primary start-button" id="start-inverse">▶ 反比例でスタート！</button><button class="primary start-button" id="start-quadratic">▶ 二次関数でスタート！</button></div>`
      + `<a class="about" href="legal.html">このアプリについて</a></div></div>`
      + `<aside class="history-card"><h2>学習の履歴</h2><div class="history-list">${h.length ? h.map(x => `<div class="history-item"><strong>${Number(x.score) || 0} / ${Number(x.total) || 10}</strong>　${esc(trackLabel(x.track))}　${statusText(x)}<br><small>${esc(x.when || '')}</small></div>`).join('') : '<p class="notice">まだ記録はありません。</p>'}</div><hr><button class="ghost danger" id="reset">この端末の記録を消す</button></aside></section>`;
    document.querySelector('#start-inverse').onclick = () => begin('normal', 'inverse');
    document.querySelector('#start-quadratic').onclick = () => begin('normal', 'quadratic');
    document.querySelector('#reset').onclick = async () => {
      if (modalOpen()) return;
      const ok = await AppModal.confirm('このアプリの記録だけを消します。\nよろしいですか？', { title: '記録を消す？', okLabel: '消す', cancelLabel: 'やめる', tone: 'danger' });
      if (!ok || state.screen !== 'HOME') return;
      store.del(KEYS.course); store.del(KEYS.history); home();
    };
  }

  /* ---------- QUESTION ---------- */
  function begin(mode, track, ids, excluded, avoidAnswers) {
    const seed = Date.now() >>> 0;
    let qs;
    if (mode === 'normal') {
      const course = courseData();
      const recent = course.recentVariants[track] || {};
      qs = Q.makeSession(seed, track, recent);
      // 変種の出題履歴（レーンごと）。次のセットで同じ変種を続けないために、直前2セット分を残す
      const next = { ...recent };
      for (const q of qs) { const k = 'Q' + q.n; next[k] = [q.variant].concat(Array.isArray(recent[k]) ? recent[k] : []).slice(0, 2); }
      saveCourse({ recentVariants: { ...course.recentVariants, [track]: next } });
    } else qs = Q.makeReview(seed, ids, excluded, avoidAnswers);
    const round = mode === 'review' ? (state.round || 0) + 1 : 0;
    state = { screen: 'QUESTION', mode, track, seed, qs, i: 0, answers: [], hints: 0, locked: false, round };
    renderQuestion();
  }

  const fields = () => Array.from(document.querySelectorAll('.answer-row math-field'));
  function insert(btn) {
    if (state.locked) return;
    const list = fields();
    const mf = (state.lastMf && document.body.contains(state.lastMf)) ? state.lastMf : list[0];
    if (!mf) return;
    const opts = { selectionMode: btn.mode, focus: true };
    try {
      if (typeof mf.insert === 'function') mf.insert(btn.latex, opts);
      else mf.executeCommand(['insert', btn.latex, opts]);
    } catch {
      try { mf.executeCommand(['insert', btn.latex, opts]); } catch { /* 入れられなかった */ }
    }
    mf.focus?.();
  }

  // 入力欄の「決定」を、実キーの Enter と、仮想キーボードの ↵（MathLive の change）の両方で受ける（兄弟アプリと同じ）。
  // 欄が2つ以上あるので、二重採点を防ぐ時間はアプリ全体で1つにする
  let lastFire = 0;
  function bindMathFieldSubmit(mf, onSubmit) {
    if (!mf || mf.dataset.submitBound) return;
    mf.dataset.submitBound = '1';
    const fire = () => { const now = Date.now(); if (now - lastFire < SUBMIT_GUARD_MS) return; lastFire = now; onSubmit(); };
    GraderCore.setupMathField(mf, { onEnter: event => { if (!event.repeat) fire(); } });
    mf.addEventListener('change', () => {
      const focused = typeof mf.hasFocus === 'function' ? mf.hasFocus() : document.activeElement === mf;
      if (focused) fire();
    });
    mf.addEventListener('input', e => { if (e && e.inputType === 'insertLineBreak') fire(); });
  }
  // 仮想キーボードが出ている間は <html> に vk-open を付けて高さ固定をゆるめ、入力欄・判定・決定をキーボードの上へ（兄弟アプリと同じ）
  function followVirtualKeyboard(getTargets) {
    const vk = window.mathVirtualKeyboard;
    followVirtualKeyboard.getTargets = getTargets;
    if (!vk || followVirtualKeyboard.bound) return;
    followVirtualKeyboard.bound = true;
    const update = () => {
      const h = Math.round(vk.boundingRect?.height || 0), open = vk.visible !== false && h > 0, root = document.documentElement;
      const was = root.classList.contains('vk-open');
      root.classList.toggle('vk-open', open);
      root.style.setProperty('--vk-height', `${open ? h : 0}px`);
      if (!open) { if (was) window.scrollTo(0, 0); return; }
      measure(h);
      if (!was) setTimeout(() => { if (document.documentElement.classList.contains('vk-open')) measure(Math.round(vk.boundingRect?.height || 0)); }, 300);
    };
    const measure = h => {
      requestAnimationFrame(() => {
        const rects = (followVirtualKeyboard.getTargets() || []).filter(Boolean).map(e => e.getBoundingClientRect())
          .filter(r => r.width > 0 || r.height > 0 || r.top !== 0 || r.left !== 0);
        if (!rects.length) return;
        const top = Math.min(...rects.map(r => r.top)), bottom = Math.max(...rects.map(r => r.bottom));
        const visibleBottom = window.innerHeight - h - 8;
        let dy = 0;
        if (bottom > visibleBottom) dy = bottom - visibleBottom;
        if (top - dy < 8) dy = top - 8;
        if (dy) window.scrollBy(0, dy);
      });
    };
    vk.addEventListener('geometrychange', update);
    vk.addEventListener('virtual-keyboard-toggle', update);
    window.addEventListener('resize', update);
    followVirtualKeyboard.update = update;
  }

  function figureHtml(q, hl) { return Q.toSvg(q.diagram, hl, `fig${state.i}`); }
  function setHighlight(keys) {
    const wrap = document.querySelector('.figure-wrap');
    const q = state.qs && state.qs[state.i];
    if (wrap && q) wrap.innerHTML = figureHtml(q, keys);
  }

  // 答えの種類ごとの入力欄（座標は ( x , y )、2点は組を2つ、変域は □ ≦ y ≦ □、それ以外は1つ）
  const mfHtml = (k, aria) => `<div class="input-wrap"><math-field id="f${k}" class="ans-field" inputmode="latin" aria-label="${aria}"></math-field></div>`;
  function inputHtml(q) {
    const kind = q.answerKind;
    if (kind === 'coordinate') return `<div class="coord"><span class="paren" aria-hidden="true">(</span>${mfHtml(0, 'x 座標')}<span class="comma" aria-hidden="true">,</span>${mfHtml(1, 'y 座標')}<span class="paren" aria-hidden="true">)</span></div>`;
    if (kind === 'unorderedSet') return `<div class="coord-set">${q.answerSpec.points.map((p, i) => `<div class="coord"><span class="paren" aria-hidden="true">(</span>${mfHtml(2 * i, `${i + 1}つ目の点の x 座標`)}<span class="comma" aria-hidden="true">,</span>${mfHtml(2 * i + 1, `${i + 1}つ目の点の y 座標`)}<span class="paren" aria-hidden="true">)</span></div>`).join('<span class="and">と</span>')}</div>`;
    if (kind === 'range') return `<div class="coord range">${mfHtml(0, '変域の小さいほうの値')}<span class="rel">≦ <i>y</i> ≦</span>${mfHtml(1, '変域の大きいほうの値')}</div>`;
    if (kind === 'linearExpression') return `<div class="single">${mfHtml(0, '直線の式（y= から書く）')}</div>`;
    return `<div class="single">${mfHtml(0, '答え')}</div>`;
  }
  function helpText(q) {
    const kind = q.answerKind;
    if (kind === 'coordinate') return '※ 半角で。x 座標と y 座標を、それぞれの欄に書こう。分数はボタンで入れられます。';
    if (kind === 'unorderedSet') return '※ 半角で。点の座標を2つ書こう（順番はどちらでもよい）。分数はボタンで入れられます。';
    if (kind === 'range') return '※ 半角で。左に小さいほうの値、右に大きいほうの値を書こう。';
    if (kind === 'linearExpression') return '※ 半角で。式は「y=」から書こう（例：y=2x+1）。分数はボタンで入れられます。';
    if (kind === 'radicalTerm') return '※ 半角で。√ はボタンで入れられます。';
    if (q.unit) return '※ 半角の数字で入力。単位は書かなくてよい。';
    return '※ 半角で入力。分数はボタンで入れられます。';
  }
  function buttonsFor(q) {
    if (q.answerKind === 'radicalTerm') return ['sqrt'];
    if (q.unit) return [];
    return ['frac'];
  }

  function renderQuestion() {
    const s0 = state, i0 = state.i;
    const q = state.qs[state.i], total = state.qs.length;
    const score = state.answers.filter(a => a.ok).length;
    const btns = buttonsFor(q).map(k => `<button class="ghost" type="button" data-insert="${k}" aria-label="${BUTTONS[k].aria}">${BUTTONS[k].label}</button>`).join('');
    const where = `${trackLabel(q.trackId)}｜${q.sceneLabel}`;
    app.innerHTML = `<section class="screen"><header class="top"><button class="ghost" id="quit">ホームへ</button><div class="top-mid"><span class="lane-chip">${esc(where)}</span><b>${state.mode === 'review' ? '復習 ' : ''}Q ${state.i + 1} / ${total}</b></div><b class="now-score">得点 ${score}</b></header><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${state.i}"><i style="width:${state.i / total * 100}%"></i></div>`
      + `<div class="problem work-layout"><article class="question-card"><div class="prompt">${q.prompt}</div><div class="figure-wrap">${figureHtml(q, [])}</div>`
      + `<div class="answer-row kind-${q.answerKind}">${inputHtml(q)}${q.unit ? `<span class="unit" aria-label="単位">${esc(q.unit)}</span>` : ''}<span class="answer-tools">${btns}<button class="primary" id="submit">決定</button></span></div>`
      + `<div class="msg-row"><div class="input-msg" id="inputmsg" role="status" aria-live="polite"></div><span class="help">${helpText(q)}</span></div></article>`
      + `<aside class="support-card"><h3>ヒント・解説</h3><button class="secondary hint-button" id="hint">ヒント</button><div class="support-scroll" id="supportscroll"><div id="hintbox"></div></div></aside></div></section>`;
    document.querySelectorAll('[data-insert]').forEach(b => {
      b.addEventListener('mousedown', e => e.preventDefault()); // 欄のカーソル位置を失わない
      b.onclick = () => insert(BUTTONS[b.dataset.insert]);
    });
    state.lastMf = null;
    state.msgValue = null;
    for (const mf of fields()) {
      bindMathFieldSubmit(mf, () => { if (modalOpen()) return; if (state.locked) document.querySelector('#next')?.click(); else submit(); });
      try { mf.mathModeSpace = '\\:'; } catch { /* 古い版では設定できない */ }
      mf.addEventListener('focus', () => { state.lastMf = mf; });
      mf.addEventListener('focusin', () => { state.lastMf = mf; });
      // 一言は、答えを書きかえたときだけ消す（分数ボタン直後の遅れた input では消さない）
      mf.addEventListener('input', e => { if (e && e.inputType === 'insertLineBreak') return; if (valuesKey() === state.msgValue) return; showInputMessage(''); });
    }
    followVirtualKeyboard(() => [document.querySelector('.answer-row'), document.querySelector('#inputmsg'), document.querySelector('#submit'), document.querySelector('.feedback'), document.querySelector('#next')]);
    document.querySelector('#quit').onclick = quit;
    document.querySelector('#hint').onclick = showHint;
    document.querySelector('#submit').onclick = submit;
    let mount = document.querySelector('#handwriting-fixed-mount');
    if (!mount) { mount = document.createElement('div'); mount.id = 'handwriting-fixed-mount'; document.body.append(mount); handwriting?.mount(mount); }
    handwriting?.reset(true);
    typeset();
    window.scrollTo(0, 0);
    followVirtualKeyboard.update?.();
    // 次の問題に移ったら最初の入力欄へ（マウス・トラックパッドの端末だけ。タッチだけの端末では仮想キーボードが勝手に出ないよう、しない）
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) setTimeout(() => { if (state === s0 && state.i === i0 && !state.locked) fields()[0]?.focus?.({ preventScroll: true }); }, 60);
  }
  const valuesKey = () => fields().map(m => String(m.value || '')).join('\u0001');

  function updateMore() {
    const el = document.querySelector('#supportscroll');
    if (!el) return;
    if (!el.dataset.moreBound) { el.dataset.moreBound = '1'; el.addEventListener('scroll', updateMore, { passive: true }); }
    el.classList.toggle('has-more', el.scrollHeight - el.scrollTop - el.clientHeight > 6);
    el.classList.toggle('has-above', el.scrollTop > 6);
  }
  window.addEventListener('resize', () => updateMore());
  function showInputMessage(text) {
    const box = document.querySelector('#inputmsg');
    if (!box) return;
    box.textContent = text;
    state.msgValue = text ? valuesKey() : null;
    box.classList.remove('flash');
    if (text) { void box.offsetWidth; box.classList.add('flash'); }
  }

  function addHint(html, n) {
    const box = document.querySelector('#hintbox');
    box.insertAdjacentHTML('beforeend', `<div class="hint hint-step"><span class="hint-step-badge">${n}</span>${html}</div>`);
    typeset(box).then(() => { box.lastElementChild?.scrollIntoView?.({ block: 'nearest' }); updateMore(); });
    updateMore();
  }
  async function showHint() {
    if (modalOpen()) return;
    const q = state.qs[state.i];
    if (state.locked || state.screen !== 'QUESTION') return;
    if (state.hints < 2) {
      state.hints++;
      addHint(q.hints[state.hints - 1], state.hints);
      setHighlight(q.hintHighlights[state.hints - 1]);
      if (state.hints === 2) document.querySelector('#hint').textContent = 'ヒント（答え）';
      return;
    }
    const at = state.i, s = state;
    const ok = await AppModal.confirm('答えを見ると、この問題は不正解で確定します。', { title: '⚠️ 次のヒントは答えだよ！', okLabel: '答えを見る', cancelLabel: 'やめる', tone: 'warn' });
    // 待っている間に画面や問題が変わっていたら何もしない（ギブアップは1回だけ）
    if (ok && state === s && state.screen === 'QUESTION' && state.i === at && state.qs[at] === q && !state.locked && state.hints === 2) {
      state.hints = 3;
      addHint(q.hints[2], 3);
      setHighlight(q.hintHighlights[2]);
      lock({ status: 'wrong', kind: 'wrong', reason: 'giveUp', message: '' }, 'GIVE_UP');
    }
  }

  function submit() {
    if (modalOpen() || state.locked || state.screen !== 'QUESTION') return;
    const q = state.qs[state.i];
    const raws = fields().map(m => String(m.value || ''));
    let r;
    try { r = gradeAnswer(q, raws); }
    catch { r = { status: 'unreadable', kind: 'incomplete', reason: 'error', message: '読み取れませんでした。答えを確かめて、もう一度決定しよう。' }; }
    // 空欄・書きかけは採点しない・消費しない・記録しない
    if (!NyushiCore.consumes(r)) {
      showInputMessage(r.message || '答えを入力してから決定しよう。');
      followVirtualKeyboard.update?.();
      return;
    }
    lock(r, raws);
  }

  function verdictOf(r) {
    if (r.status === 'correct') return { cls: 'good', title: '○ 正解' };
    if (r.status === 'negDenominator') return { cls: 'neg', title: '△ 書き直そう', note: '値は合っているけど、分母にマイナスがあるので正解には数えないよ。マイナスは分子か分数の前に書こう。' };
    if (r.status === 'notReduced' && r.kind === 'notation') return { cls: 'notation', title: '× 不正解（書き方）' };
    if (r.status === 'notReduced') return { cls: 'unfinished', title: '× 不正解（あと一歩）' };
    return { cls: 'bad', title: '× 不正解' };
  }

  function lock(r, input) {
    if (state.locked) return;
    state.locked = true;
    state.lockedAt = Date.now();
    const q = state.qs[state.i];
    const ok = NyushiCore.isCorrect(r);
    const entry = { q, ok, status: r.status, kind: r.kind, input, studentLatex: r.studentLatex || '', hints: state.hints, code: r.code || '' };
    state.answers.push(entry);
    showInputMessage('');
    for (const mf of fields()) { mf.setAttribute('readonly', ''); mf.readOnly = true; }
    document.querySelector('#hint').disabled = true;
    document.querySelector('#submit').disabled = true;
    document.querySelectorAll('[data-insert]').forEach(b => { b.disabled = true; });
    const v = verdictOf(r);
    let detail = '';
    if (!ok) {
      const note = v.note || String(r.message || '');
      const cause = r.diagnosis || (input === 'GIVE_UP' ? '' : q.generalPoint);
      detail = (note ? `<p class="feedback-msg">${esc(note)}</p>` : '')
        + (input === 'GIVE_UP' ? '' : `<p>あなたの答え：${answerView(entry)}</p>`)
        + `<p>正しい答え：${q.answer}</p>`
        + (cause ? `<p class="cause"><b>確かめよう：</b>${esc(cause)}</p>` : '')
        + (input === 'GIVE_UP' ? '' : `<div class="solution">${q.solution}</div>`)
        + (cause === q.generalPoint ? '' : `<p class="next-point"><b>次に気をつけること：</b>${esc(q.generalPoint)}</p>`);
      if (r.hl && r.hl.length) setHighlight(r.hl);
      else setHighlight(q.hintHighlights[2]);
    }
    const support = document.querySelector('.support-card');
    const scroller = document.querySelector('#supportscroll');
    scroller.insertAdjacentHTML('beforeend', `<div class="feedback ${v.cls === 'good' || v.cls === 'bad' ? v.cls : 'bad ' + v.cls}"><b>${v.title}</b>${detail}</div>`);
    support.insertAdjacentHTML('beforeend', `<button class="primary" id="next">${state.i + 1 === state.qs.length ? '結果を見る' : '次へ'}</button>`);
    if (ok) confetti(false);
    const top = document.querySelector('.now-score');
    if (top) top.textContent = `得点 ${state.answers.filter(a => a.ok).length}`;
    const s = state;
    document.querySelector('#next').onclick = () => {
      if (modalOpen() || state !== s || !state.locked) return;
      if (Date.now() - (state.lockedAt || 0) < NEXT_GUARD_MS) return; // 採点直後の Enter・↵ で読み飛ばさない
      state.i++;
      state.locked = false;
      state.hints = 0;
      state.i === state.qs.length ? result() : renderQuestion();
    };
    const showFeedback = () => { const fb = scroller.querySelector('.feedback'); if (fb && !document.documentElement.classList.contains('vk-open')) scroller.scrollTop = Math.max(0, fb.offsetTop - 4); updateMore(); };
    showFeedback();
    typeset(support).then(showFeedback);
    followVirtualKeyboard.update?.();
    setTimeout(() => { if (state === s && !document.documentElement.classList.contains('vk-open')) document.querySelector('#next')?.focus({ preventScroll: false }); }, NEXT_GUARD_MS);
  }

  async function quit() {
    if (modalOpen()) return;
    const s = state;
    if (s.mode === 'normal') {
      const ok = await AppModal.confirm('ここまでの記録は「中断」として残ります。', { title: 'ホームへ戻る？', okLabel: 'ホームへ戻る', cancelLabel: '続ける' });
      if (!ok || state !== s || s.screen !== 'QUESTION') return;
      addHistory(s.answers.filter(a => a.ok).length, s.qs.length, 'interrupted', s.track);
    } else {
      const ok = await AppModal.confirm('復習をやめて、ホームへ戻ります。', { title: 'ホームへ戻る？', okLabel: 'ホームへ戻る', cancelLabel: '続ける' });
      if (!ok || state !== s || s.screen !== 'QUESTION') return;
    }
    home();
  }

  /* ---------- RESULT ---------- */
  function markOf(a) {
    if (a.status === 'correct') return '○';
    if (a.status === 'negDenominator') return '△（書き直そう）';
    if (a.status === 'notReduced') return a.kind === 'notation' ? '×（書き方）' : '×（あと一歩）';
    return '×';
  }
  function result() {
    state.screen = 'RESULT';
    handwriting?.reset(false);
    const score = state.answers.filter(a => a.ok).length, normal = state.mode === 'normal';
    const failures = state.answers.filter(a => !a.ok);
    let message;
    if (normal) {
      const c = courseData();
      const failed = failures.map(a => ({ templateId: a.q.templateId, subskillTag: a.q.subskillTag, seed: a.q.questionSeed }));
      saveCourse({ highest: Math.max(c.highest || 0, score), highestByTrack: { ...c.highestByTrack, [state.track]: Math.max(c.highestByTrack[state.track] || 0, score) }, failed });
      const clear = score >= CLEAR_SCORE;
      addHistory(score, state.qs.length, clear ? 'clear' : 'challenging', state.track);
      message = clear ? CLEAR_MESSAGES[state.seed % CLEAR_MESSAGES.length] : `あと少し！ ${CLEAR_SCORE}問以上でクリアです。まちがえた問題を復習しよう。`;
      if (clear) confetti(true);
    } else message = failures.length ? 'もう一度、まちがえた問題を直そう。' : '復習できました！ 全問正解です。';
    app.innerHTML = `<section class="screen result-screen"><div class="top"><button class="ghost" id="home">ホームへ</button><b>${normal ? '結果' : '復習の結果'}（${esc(trackLabel(state.track))}）</b><span></span></div><p class="result-msg">${esc(message)}</p><div class="score">${score} / ${state.qs.length}</div><div class="result-list">${state.answers.map((a, i) => `<div class="review" title="問題の再現ID：${esc(a.q.replayId)}"><b>Q${i + 1} ${markOf(a)}</b>　あなたの答え：${answerView(a)}　／　正答：${a.q.answer}</div>`).join('')}</div><div class="actions result-actions">${failures.length ? '<button class="primary" id="review">まちがいだけ復習</button>' : ''}<button class="secondary" id="again">もう一度</button><button class="secondary" id="home2">ホームへ</button></div></section>`;
    document.querySelector('#home').onclick = home;
    document.querySelector('#home2').onclick = home;
    const track = state.track;
    document.querySelector('#again').onclick = () => begin('normal', track);
    const rv = document.querySelector('#review');
    if (rv) rv.onclick = () => begin('review', track, failures.map(a => a.q.templateId), state.answers.map(a => a.q.fingerprint), failures.map(a => Q.answerKey(a.q)));
    typeset();
  }

  home();
  watchMathJax();
})();
