/* The page: wires the board, the timer, sounds, Heads Up mode and the printable cards to CharadesCore / CharadesPdf. */
var C = CharadesCore;
var MUTE = 'charades.muted';
var $ = function (sel, el) { return (el || root).querySelector(sel); };
var $$ = function (sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); };
/* Browsers that block storage still get a working game, it just isn't remembered. */
var store = {
  get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not remembered */ } }
};
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

/* Every page with the game keeps its own: a theme page opens ready to play in its own mix, and the game you left on another page waits there. */
var box = root.closest('[data-page]') || root;
var KEY = 'charades.game.' + (box.getAttribute('data-page') || 'home');
var S = C.load(store.get(KEY), BANK, WORDS);
if (!S) {
  S = C.fresh();
  var aud = box.getAttribute('data-aud'), theme = box.getAttribute('data-theme');
  if (aud || theme) S.f = { aud: aud || '', level: '', theme: theme || '', pic: false };
}
function save() { store.set(KEY, C.save(S, BANK)); }

/* ---------- Sound: made on the spot with Web Audio, created only after the first tap or key press ---------- */
var muted = store.get(MUTE) === '1', ac = null;
function wake() {
  var A = window.AudioContext || window.webkitAudioContext;
  if (!ac && A) ac = new A();
  if (ac && ac.state === 'suspended') ac.resume();
}
document.addEventListener('pointerup', wake, true);
document.addEventListener('keydown', wake, true);
function tone(freq, at, len, type, vol, to) {
  var t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(ac.destination);
  o.start(t); o.stop(t + len + 0.02);
}
var SOUND = {
  got: function () { tone(660, 0, 0.12, 'triangle', 0.35); tone(990, 0.1, 0.22, 'triangle', 0.35); },
  pass: function () { tone(330, 0, 0.18, 'sine', 0.35, 190); },
  tick: function () { tone(1050, 0, 0.09, 'square', 0.12); },
  go: function () { tone(880, 0, 0.3, 'triangle', 0.3); },
  end: function () { [523, 415, 330].forEach(function (f, i) { tone(f, i * 0.2, 0.32, 'sawtooth', 0.2); }); tone(196, 0.6, 0.9, 'sawtooth', 0.25); }
};
function play(name) { if (!muted && ac) SOUND[name](); }

/* ---------- Keep the screen on while a clock is running (skipped where the browser can't) ---------- */
var lock = null, wantLock = false;
function awake(on) {
  wantLock = on;
  if (!on) { if (lock) { lock.release().catch(function () {}); lock = null; } return; }
  if (lock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  navigator.wakeLock.request('screen').then(function (l) {
    if (!wantLock || lock) { l.release().catch(function () {}); return; }
    lock = l;
    l.addEventListener('release', function () { if (lock === l) lock = null; });
  }).catch(function () { /* low battery or not allowed: play on without it */ });
}
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && wantLock) awake(true); });

/* ---------- Countdown shared by the board and Heads Up ---------- */
function Countdown(onSecond, onEnd) {
  var id = 0, end = 0, shown = 0;
  function tick() {
    var ms = end - Date.now(), sec = Math.max(0, Math.ceil(ms / 1000));
    if (sec !== shown) { shown = sec; if (sec > 0) { if (sec <= 5) play('tick'); onSecond(sec); } }
    if (ms <= 0) { stop(); play('end'); onEnd(); }
  }
  function stop() { clearInterval(id); id = 0; }
  return {
    /* True (after ending the round) if time was already up when something else happened, for example after the browser slept */
    over: function () { if (!id || end > Date.now()) return false; tick(); return true; },
    go: function (sec) { stop(); end = Date.now() + sec * 1000; shown = 0; id = setInterval(tick, 100); tick(); },
    stop: stop,
    left: function () { return Math.max(0, (end - Date.now()) / 1000); },
    on: function () { return !!id; }
  };
}

/* ---------- The acting figure: a new pose with every word ---------- */
var POSES = [
  [[72, 72, 46, 28], [128, 72, 154, 28], [84, 176, 66, 226], [116, 176, 134, 226]],
  [[60, 92, 84, 122], [146, 60, 124, 34], [88, 176, 80, 226], [112, 176, 124, 226]],
  [[62, 98, 34, 76], [140, 88, 168, 112], [66, 158, 40, 190], [138, 164, 126, 214]],
  [[54, 70, 18, 74], [146, 70, 182, 66], [92, 182, 88, 226], [140, 158, 172, 176]],
  [[58, 88, 86, 104], [142, 84, 112, 56], [80, 174, 74, 226], [122, 174, 132, 226]],
  [[58, 56, 36, 20], [142, 96, 118, 124], [96, 180, 96, 226], [140, 160, 104, 178]],
  [[56, 60, 84, 16], [144, 60, 116, 16], [62, 164, 78, 214], [138, 164, 122, 214]],
  [[64, 100, 92, 108], [136, 100, 108, 108], [58, 160, 62, 214], [142, 160, 138, 214]]
];
var poseAt = 0;
function limb(x, y, p) { return 'M' + x + ' ' + y + 'L' + p[0] + ' ' + p[1] + 'L' + p[2] + ' ' + p[3]; }
function nextPose() { poseAt = (poseAt + 1 + Math.floor(Math.random() * (POSES.length - 1))) % POSES.length; }
function figure(host) {
  var p = POSES[poseAt], d = [limb(100, 72, p[0]), limb(100, 72, p[1]), limb(100, 138, p[2]), limb(100, 138, p[3])];
  var svg = $('svg', host);
  if (!svg) {
    host.innerHTML = '<svg viewBox="0 0 200 240"><circle cx="100" cy="34" r="22"/><path d="M100 66V138"/><path/><path/><path/><path/></svg>';
    svg = $('svg', host);
  }
  $$('path', svg).slice(1).forEach(function (n, i) { n.setAttribute('d', d[i]); });
}
/* Emoji in picture mode, the figure otherwise */
function art(host, i, always) {
  if (S.f.pic && i >= 0) host.textContent = WORDS[i][1];
  else if (always === false) host.textContent = '';
  else figure(host);
  host.classList.toggle('is-emoji', S.f.pic && i >= 0);
}

/* Biggest type size that keeps every word whole and inside its box */
function fit(text, area, max) {
  var lo = 16, hi = max;
  while (lo < hi) {
    var mid = Math.ceil((lo + hi) / 2);
    text.style.fontSize = mid + 'px';
    if (text.scrollWidth <= area.clientWidth && text.scrollHeight <= area.clientHeight) lo = mid; else hi = mid - 1;
  }
  text.style.fontSize = lo + 'px';
}

/* ---------- The board ---------- */
var stage = $('[data-stage]'), clockEl = $('[data-clock]'), wordEl = $('[data-word]'), wordBox = $('[data-wordbox]'), meta = $('[data-meta]'), acts = $('[data-acts]'), recap = $('[data-recap]'), fig = $('[data-figure]');
var LABEL = {};
$$('[data-f]').forEach(function (sel) { $$('option', sel).forEach(function (o) { if (o.value) LABEL[o.value] = o.textContent; }); });
function themeOf(i) {
  if (S.f.theme) return LABEL[S.f.theme];
  for (var k in C.THEME) if (WORDS[i][4] & C.THEME[k]) return LABEL[k];
}
function levelOf(i) { if (S.f.level) return LABEL[S.f.level]; for (var k in C.LEVEL) if (WORDS[i][2] & C.LEVEL[k]) return LABEL[k]; }

var timer = Countdown(function (sec) { S.left = sec; paintClock(); save(); }, function () {
  S.phase = 'time'; S.left = 0; awake(false); render(true);
});
function usedUp(n) { return n === 1 ? "You've used the only word in this mix. Shuffle it back in, or change your filters." : "You've used all " + n + ' words in this mix. Shuffle them back in, or change your filters.'; }
function paintClock() {
  clockEl.textContent = S.left ? Math.ceil(S.left) : 0;
  stage.classList.toggle('is-hot', S.phase === 'run' && S.left <= 5);
}
function draw() { C.draw(WORDS, S); covered = false; nextPose(); }
/* The word that was still being acted when time ran out, so the other team can try to steal it */
function lastWord(i) { return i >= 0 ? ' Last word: ' + WORDS[i][0] + '.' : ''; }
function button(text, cls, act) { var b = el('button', 'btn ' + cls, text); b.type = 'button'; b.setAttribute('data-act', act); return b; }
function list(title, ids) {
  var d = el('div');
  d.appendChild(el('h3', '', title));
  var ul = el('ul');
  ids.forEach(function (i) { ul.appendChild(el('li', '', WORDS[i][0])); });
  if (!ids.length) ul.appendChild(el('li', 'none', 'None'));
  d.appendChild(ul);
  return d;
}
var ACT = {
  word: function () { S.phase = 'free'; draw(); },
  start: function () { C.start(S); draw(); if (S.word >= 0) run(); else S.phase = 'free'; },
  got: function () { C.got(S); play('got'); step(); },
  pass: function () { C.pass(S); play('pass'); step(); },
  resume: function () { S.phase = 'run'; if (S.word < 0) draw(); if (S.word >= 0) run(); else S.phase = 'pause'; },
  restart: function () { C.restart(S); draw(); if (S.word >= 0) run(); else S.phase = 'pause'; },
  next: function () { C.nextTurn(S); nextPose(); },
  shuffle: function () { C.reshuffle(WORDS, S); if (S.phase === 'pause') ACT.resume(); else ACT.word(); },
  keep: function () { S.phase = 'ready'; S.word = -1; S.left = S.len; S.got = []; S.passed = []; },
  fresh: function () { S = C.newGame(S); draw(); }
};
function run() { timer.go(S.left); awake(true); }
function halt() { if (timer.over()) return; S.left = timer.left(); timer.stop(); awake(false); S.phase = 'pause'; }
function step() { draw(); if (S.word < 0) halt(); }
/* For a TV everybody can see: the actor reads the word, then covers it. It belongs to this one draw: whatever is drawn next shows again,
   even if a shuffle brings the same word back. */
var covered = false, coverBtn = $('[data-cover]');
coverBtn.addEventListener('click', function () { covered = !covered; render(); });

acts.addEventListener('click', function (e) {
  var b = e.target.closest('[data-act]');
  if (!b) return;
  var act = b.getAttribute('data-act');
  if (timer.over()) return;
  ACT[act]();
  render(true);
  /* Buttons are rebuilt when the phase changes: keep keyboard users on the main one */
  if (!acts.contains(document.activeElement)) { var f = $('[data-act="' + act + '"]', acts) || $('.btn-main', acts); if (f) f.focus({ preventScroll: true }); }
});

function render(redraw) {
  var ph = S.phase, busy = ph === 'run', me = S.teams[S.turn], out = !C.left(WORDS, S).length;
  $$('[data-team]').forEach(function (t, i) {
    var up = ph !== 'over' && S.turn === i, name = $('[data-name]', t);
    t.classList.toggle('is-up', up || (ph === 'over' && C.winner(S) === i));
    $('[data-tag]', t).textContent = ph === 'over' ? (C.winner(S) === i ? 'Winner' : '') : up ? (busy ? 'Acting now' : ph === 'pause' ? 'Paused' : 'Up now') : 'Up next';
    if (document.activeElement !== name) name.value = S.teams[i].n;
    $('[data-score]', t).textContent = S.teams[i].s;
  });
  stage.setAttribute('data-phase', ph);
  stage.setAttribute('data-turn', S.turn);
  $$('[data-len]').forEach(function (b) { var on = Number(b.getAttribute('data-len')) === S.len; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  $('[data-lens]').hidden = busy || ph === 'pause';
  $('[data-pause]').hidden = !busy;
  $$('[data-f]').forEach(function (s) { s.value = S.f[s.getAttribute('data-f')]; s.disabled = busy; });
  $('[data-pic]').checked = S.f.pic; $('[data-pic]').disabled = busy;
  $('[data-end]').hidden = busy || ph === 'over';
  paintClock();

  /* The word, or what to do next */
  var text = '', note = '', isWord = false, mix = C.pool(WORDS, S.f).length;
  recap.hidden = true;
  if (ph === 'over') {
    var w = C.winner(S);
    text = w < 0 ? "It's a tie!" : S.teams[w].n + ' wins!';
    note = S.teams[0].n + ': ' + S.teams[0].s + ' \u00b7 ' + S.teams[1].n + ': ' + S.teams[1].s;
  } else if (ph === 'time') {
    text = "Time's up!";
    note = me.n + ' got ' + plural(S.got.length, 'word') + '.' + lastWord(S.word);
    recap.hidden = false; recap.textContent = '';
    recap.appendChild(el('h2', 'recap-title', 'This round'));
    recap.appendChild(list('Got it', S.got)); recap.appendChild(list('Passed', S.passed));
  } else if (ph === 'ready') {
    text = me.n + ", you're up";
    note = 'Hand the phone to the next actor.';
  } else if (S.word < 0 && out) {
    text = "That's every word!";
    note = usedUp(mix);
  } else if (ph === 'pause') {
    text = 'Paused';
    note = 'The word is hidden until you resume.' + (S.got.length ? " Restarting takes back this round's points." : '');
  } else if (S.word >= 0) {
    isWord = true;
    text = WORDS[S.word][0];
    note = themeOf(S.word) + ', ' + levelOf(S.word).toLowerCase() + '. ' + plural(C.left(WORDS, S).length, 'word') + ' left.';
  }
  var hide = isWord && covered;
  wordEl.textContent = hide ? 'Word hidden' : text;
  meta.textContent = note;
  coverBtn.textContent = hide ? 'Show word' : 'Hide word';
  coverBtn.disabled = !isWord;
  art(fig, isWord && !hide ? S.word : -1);
  fit(wordEl, wordBox, 132);

  /* Buttons for this moment */
  var set = [], roundText = 'Start ' + S.len + 's round';
  if (S.word < 0 && out && (ph === 'free' || ph === 'pause')) set = [['Shuffle and keep going', 'btn-main', 'shuffle']];
  else if (ph === 'free') set = [['New word', 'btn-main', 'word'], [roundText, 'btn-team', 'start']];
  else if (ph === 'ready') set = [[roundText, 'btn-main', 'start']];
  else if (ph === 'run') set = [['Pass', '', 'pass'], ['Got it +1', 'btn-team', 'got']];
  else if (ph === 'pause') set = [['Restart round', '', 'restart'], ['Resume', 'btn-main', 'resume']];
  else if (ph === 'time') set = [['Next: ' + S.teams[1 - S.turn].n, 'btn-main', 'next']];
  else if (ph === 'over') set = [['Keep playing', '', 'keep'], ['New game', 'btn-main', 'fresh']];
  var key = JSON.stringify(set);
  if (acts.getAttribute('data-set') !== key) {
    acts.setAttribute('data-set', key);
    acts.textContent = '';
    set.forEach(function (b) { acts.appendChild(button(b[0], b[1], b[2])); });
  }
  if (redraw) save();
}

$$('[data-f]').forEach(function (sel) {
  sel.addEventListener('change', function () {
    S.f[sel.getAttribute('data-f')] = sel.value;
    /* Picture mode has kids' words only, and none for movies or Disney: a choice it can't serve turns it off */
    if (S.f.aud !== 'kids' || !C.pool(WORDS, S.f).length) S.f.pic = false;
    refilter();
  });
});
$('[data-pic]').addEventListener('change', function (e) {
  S.f.pic = e.target.checked;
  if (S.f.pic) {
    S.before = S.f.aud;
    S.f.aud = 'kids';
    if (!C.pool(WORDS, S.f).length) S.f.level = S.f.theme = '';
  } else if (S.before !== null) S.f.aud = S.before; /* back to whoever was playing */
  refilter();
});
/* A new mix means a new word. In a paused round it is drawn on resume, so nobody gets a preview. */
function refilter() { if (S.phase === 'free') draw(); else if (S.phase === 'pause') S.word = -1; render(true); }

$$('[data-team]').forEach(function (t, i) {
  t.addEventListener('click', function (e) {
    var b = e.target.closest('[data-adj]');
    if (b) { C.adjust(S, i, Number(b.getAttribute('data-adj'))); render(true); }
  });
  var name = $('[data-name]', t);
  name.addEventListener('focus', function () { name.select(); });
  name.addEventListener('change', function () { S.teams[i].n = name.value.trim() || 'Team ' + (i + 1); name.value = S.teams[i].n; render(true); });
  name.addEventListener('keydown', function (e) { if (e.key === 'Enter') name.blur(); });
});
function radios(host, pick, now) {
  host.addEventListener('click', function (e) { var b = e.target.closest('[role="radio"]'); if (b) pick(Number(b.getAttribute('data-len'))); });
  host.addEventListener('keydown', function (e) {
    var by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    var i = (C.LENGTHS.indexOf(now ? now() : S.len) + by + 3) % 3;
    pick(C.LENGTHS[i]);
    $('[data-len="' + C.LENGTHS[i] + '"]', host).focus();
  });
}
function setLen(n) { S.len = n; if (S.phase !== 'time') S.left = n; render(true); }
radios($('[data-lens]'), setLen);
$('[data-pause]').addEventListener('click', function () { halt(); render(true); var r = $('[data-act="resume"]', acts) || $('.btn-main', acts); if (r) r.focus({ preventScroll: true }); });
var muteBtn = $('[data-mute]');
function paintMute() { muteBtn.textContent = muted ? 'Sound off' : 'Sound on'; }
muteBtn.addEventListener('click', function () { muted = !muted; store.set(MUTE, muted ? '1' : '0'); paintMute(); play('got'); });
$('[data-end]').addEventListener('click', function () { S.phase = 'over'; S.word = -1; render(true); var f = $('.btn-main', acts); if (f) f.focus({ preventScroll: true }); });
window.addEventListener('pagehide', function () { if (S.phase === 'run') S.left = timer.left(); save(); });

/* ---------- Heads Up mode ---------- */
var hu = $('[data-hu]'), mid = $('[data-hu-mid]'), flash = $('[data-hu-flash]');
/* While open: { phase: ready | count | play | done | empty, word, len, got, passed, worn }. It keeps its own word and clock, so a paused round
   on the board is exactly as it was afterwards; the two only share the list of words already seen. */
var H = null;
var LOCK_MS = 600, HOLD_MS = 500;
document.body.appendChild(hu); /* above everything, outside the page flow */
var upright = window.matchMedia('(orientation: portrait)');
/* On a phone the screen faces the friends, so its left half sits under the guesser's right hand. "Got it" goes there: right hand for right.
   With a mouse and a keyboard somebody is looking at the screen, so it stays on the right, like the arrow keys. */
/* Read once when Heads Up opens and kept in H.worn, so the instructions, the side strips and the taps always agree. */
var worn = window.matchMedia('(pointer: coarse)');
function gotSide(x) { return H.worn ? x < window.innerWidth / 2 : x >= window.innerWidth / 2; }

var huTimer = Countdown(function (sec) {
  var c = $('.hu-clock', mid);
  if (c) c.textContent = sec;
  hu.classList.toggle('is-hot', sec <= 5);
}, function () { finish('done'); });

function openHu() {
  if (S.phase === 'run') { halt(); render(true); }
  H = { phase: 'ready', worn: worn.matches, word: -1, len: S.len, got: [], passed: [], until: 0, held: null };
  hu.classList.toggle('is-worn', H.worn);
  hu.hidden = false;
  $$('body > *', document).forEach(function (n) { if (n !== hu && !n.inert) { n.inert = true; n.setAttribute('data-hu-inert', ''); } });
  document.documentElement.classList.add('hu-open');
  history.pushState({ hu: 1 }, '');
  /* Phones without the full-screen API (iPhone) get the same view filling the window */
  if (hu.requestFullscreen) hu.requestFullscreen().then(function () {
    if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
  }).catch(function () { /* full screen or rotation lock refused: the view still covers the window */ });
  paintHu();
}
function closeHu() {
  if (!H) return;
  huTimer.stop(); clearTimeout(H.count);
  H = null;
  awake(false);
  hu.hidden = true;
  $$('[data-hu-inert]', document).forEach(function (n) { n.inert = false; n.removeAttribute('data-hu-inert'); });
  document.documentElement.classList.remove('hu-open');
  if (document.fullscreenElement === hu) document.exitFullscreen().catch(function () {});
  render(true);
  $('[data-open-hu]').focus({ preventScroll: true });
}
/* The button, Esc and the phone's back gesture all leave through the same history step */
function leaveHu() {
  if (!H || H.leaving) return;
  H.leaving = true;
  if (history.state && history.state.hu) history.back(); else closeHu();
}
window.addEventListener('popstate', closeHu);
document.addEventListener('fullscreenchange', function () { if (H && !document.fullscreenElement) leaveHu(); });
if (history.state && history.state.hu) history.replaceState(null, '');

function finish(phase) {
  huTimer.stop(); awake(false);
  H.phase = phase; H.until = Date.now() + LOCK_MS;
  save(); paintHu();
}
function nextHu() {
  H.word = C.take(WORDS, S);
  if (H.word < 0) { finish('empty'); return; }
  save(); paintHu();
}
function countIn(n) {
  H.phase = 'count'; H.n = n;
  if (!n) { H.phase = 'play'; H.until = Date.now() + LOCK_MS; play('go'); huTimer.go(H.len); nextHu(); return; }
  play('tick'); paintHu();
  H.count = setTimeout(function () { if (H) countIn(n - 1); }, 800);
}
/* Nothing starts while the phone is upright: the count waits, and begins again once it is sideways */
function getSet() { H.phase = 'count'; H.n = 3; if (upright.matches) paintHu(); else { awake(true); countIn(3); } }
function beginHu() { H.got = []; H.passed = []; H.word = -1; getSet(); }
function answer(ok) {
  var now = Date.now();
  if (!H || H.phase !== 'play' || now < H.until || upright.matches || huTimer.over()) return;
  H.until = now + LOCK_MS;
  (ok ? H.got : H.passed).push(H.word);
  play(ok ? 'got' : 'pass');
  flash.textContent = ok ? 'Got it!' : 'Pass';
  flash.className = 'hu-flash ' + (ok ? 'is-got' : 'is-pass');
  setTimeout(function () { flash.className = 'hu-flash'; }, 450);
  nextHu();
}
function paintHu() {
  mid.textContent = '';
  hu.setAttribute('data-phase', H.phase);
  hu.classList.remove('is-hot');
  if (H.phase === 'ready') {
    var none = !C.left(WORDS, S).length;
    mid.appendChild(el('h2', 'hu-title', none ? "That's every word!" : H.worn ? 'Tap Start, then lift to your forehead' : 'Your friends act, you guess'));
    if (none) mid.appendChild(el('p', 'hu-help', usedUp(C.pool(WORDS, S.f).length)));
    else {
      mid.appendChild(el('p', 'hu-help', H.worn ? 'You get three seconds. Your friends read the word and act it out.' : 'Sit with your back to the screen. A friend works the keys, or clicks the sides.'));
      var keys = el('p', 'hu-keys');
      [['is-pass', H.worn ? 'Left hand' : 'Left arrow', 'Pass'], ['is-got', H.worn ? 'Right hand' : 'Right arrow', 'Got it']].forEach(function (k) { var x = el('span', k[0]); x.appendChild(el('b', '', k[1])); x.appendChild(document.createTextNode(' ' + k[2])); keys.appendChild(x); });
      mid.appendChild(keys);
    }
    var lens = $('[data-lens]').cloneNode(true);
    lens.hidden = false; lens.removeAttribute('data-lens');
    radios(lens, function (n) { H.len = n; syncLens(lens, n); }, function () { return H.len; });
    syncLens(lens, H.len);
    mid.appendChild(lens);
    var go = button(none ? 'Shuffle and start' : 'Start', 'btn-main btn-big', 'hu-start');
    go.addEventListener('click', function () { if (none) C.reshuffle(WORDS, S); beginHu(); });
    mid.appendChild(go);
    if (!upright.matches) go.focus({ preventScroll: true });
  } else if (H.phase === 'count') {
    if (H.worn) mid.appendChild(el('p', 'hu-lift', 'Hold it to your forehead, screen facing out.'));
    mid.appendChild(el('p', 'hu-count', H.n));
  } else if (H.phase === 'play') {
    var c = el('p', 'hu-clock', huTimer.on() ? Math.ceil(huTimer.left()) : Math.ceil(H.held === null ? H.len : H.held));
    if (huTimer.on() && huTimer.left() <= 5) hu.classList.add('is-hot');
    mid.appendChild(c);
    if (S.f.pic) { var a = el('div', 'hu-art'); mid.appendChild(a); art(a, H.word, false); }
    var area = el('div', 'hu-area'), w = el('p', 'hu-word', WORDS[H.word][0]);
    area.appendChild(w); mid.appendChild(area);
    fit(w, area, 220);
  } else {
    mid.appendChild(el('h2', 'hu-title', 'You got ' + plural(H.got.length, 'word') + '!'));
    var more = H.phase === 'empty' ? "That's every word in this mix." : lastWord(H.word).trim();
    if (more) mid.appendChild(el('p', 'hu-help', more));
    var lists = el('div', 'recap');
    lists.appendChild(list('Got it', H.got)); lists.appendChild(list('Passed', H.passed));
    mid.appendChild(lists);
    var again = button(H.phase === 'empty' ? 'Shuffle and play again' : 'Play again', 'btn-main', 'hu-again');
    if (H.phase !== 'empty' && !C.left(WORDS, S).length) again.textContent = 'Shuffle and play again';
    again.addEventListener('click', function () { if (Date.now() < H.until) return; if (!C.left(WORDS, S).length) C.reshuffle(WORDS, S); beginHu(); });
    mid.appendChild(again);
    again.focus({ preventScroll: true });
  }
}
function syncLens(host, len) { $$('[data-len]', host).forEach(function (b) { var on = Number(b.getAttribute('data-len')) === len; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }); }
/* Turning the phone upright mid-round stops the clock; turning it back carries on. */
upright.addEventListener('change', function () {
  if (!H) return;
  if (H.phase === 'count') { clearTimeout(H.count); awake(false); getSet(); return; }
  if (H.phase !== 'play') return;
  if (upright.matches) { if (huTimer.over()) return; H.held = huTimer.left(); huTimer.stop(); awake(false); }
  else if (H.held !== null) { var left = H.held; H.held = null; huTimer.go(left); awake(true); paintHu(); }
});
window.addEventListener('resize', function () { if (H && H.phase === 'play') { var w = $('.hu-word', mid); if (w) fit(w, w.parentNode, 220); } else if (!H) fit(wordEl, wordBox, 132); });

/* A tap is one finger, short and still. Long presses, drags and second fingers are ignored. */
var down = null;
hu.addEventListener('pointerdown', function (e) {
  if (!H || H.phase !== 'play' || e.target.closest('button')) return;
  down = e.isPrimary && !e.button ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() } : null;
});
hu.addEventListener('pointerup', function (e) {
  var d = down; down = null;
  if (!d || d.id !== e.pointerId || Date.now() - d.t > HOLD_MS || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 40) return;
  answer(gotSide(e.clientX));
});
hu.addEventListener('pointercancel', function () { down = null; });
hu.addEventListener('contextmenu', function (e) { e.preventDefault(); });
document.addEventListener('keydown', function (e) {
  if (!H) return;
  if (e.key === 'Escape') { e.preventDefault(); leaveHu(); return; }
  if (e.repeat || H.phase !== 'play') return;
  if (e.key === 'ArrowRight') answer(true);
  if (e.key === 'ArrowLeft') answer(false);
});
$('[data-hu-exit]', hu).addEventListener('click', leaveHu);
$('[data-open-hu]').addEventListener('click', openHu);

/* ---------- Printable cards ---------- */
var dlg = $('[data-print]'), msg = $('[data-print-msg]');
function mixName() {
  return [S.f.aud ? LABEL[S.f.aud] : 'All players', S.f.pic && 'Picture mode', S.f.level && LABEL[S.f.level], S.f.theme ? LABEL[S.f.theme] : 'All themes'].filter(Boolean).join(' \u00b7 ');
}
function wanted() { return Number($('[name="cg-n"]:checked', dlg).value); }
function paintPrint() {
  var n = C.pool(WORDS, S.f).length;
  $('[data-print-info]').textContent = 'Your current mix: ' + mixName() + ' (' + plural(n, 'word') + ').';
  msg.textContent = n < wanted() ? 'This mix has ' + plural(n, 'word') + ', so you get ' + plural(n, 'card') + '. Widen the mix for more.' : '';
}
$('[data-open-print]').addEventListener('click', function () { if (S.phase === 'run') { halt(); render(true); } paintPrint(); dlg.showModal(); });
$('[data-print-close]').addEventListener('click', function () { dlg.close(); });
dlg.addEventListener('change', paintPrint);
dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });

$('[data-pdf]').addEventListener('click', function (e) {
  var b = e.currentTarget, site = box.getAttribute('data-site'), paper = $('[name="cg-paper"]:checked', dlg).value;
  var ids = C.sample(WORDS, S.f, wanted()), images = {};
  b.disabled = true; msg.textContent = 'Making your cards...';
  var emoji = ids.map(function (i) { return WORDS[i][1]; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  Promise.all(emoji.map(function (x) { return CharadesPdf.picture(x).then(function (im) { images[x] = im; }); })).then(function () {
    var bytes = CharadesPdf.make({ paper: paper, site: site, title: 'Charades cards: ' + mixName(), images: images, cards: ids.map(function (i) { return { word: WORDS[i][0], label: themeOf(i), image: WORDS[i][1] || undefined }; }) });
    var a = el('a'), url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    a.href = url; a.download = 'charades-cards-' + (S.f.theme || 'mixed') + '-' + paper + '.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    msg.textContent = 'PDF downloaded: ' + plural(ids.length, 'card') + ' on ' + plural(Math.ceil(ids.length / CharadesPdf.PER_PAGE), 'page') + '. Cut along the dashed lines.';
  }).catch(function (err) {
    msg.textContent = "The PDF didn't work this time. Please try again.";
    setTimeout(function () { throw err; });
  }).then(function () { b.disabled = false; });
});

/* ---------- Go ---------- */
if (S.phase === 'free' && S.word < 0) draw();
paintMute();
render(true);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fit(wordEl, wordBox, 132); });
