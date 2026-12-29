/* Pure game logic: filtering, no-repeat drawing, turn and score state, saving. No DOM here, so tests can run it in Node. */
var CharadesCore = (function () {
  var AUD = { kids: 1, teens: 2, adults: 4, family: 8 };
  var THEME = { movies: 1, animals: 2, actions: 4, disney: 8, christmas: 16, halloween: 32, sports: 64, jobs: 128 };
  var LEVEL = { easy: 1, medium: 2, hard: 4, funny: 8 };
  var LENGTHS = [30, 60, 90];
  var NAMES = ['Team 1', 'Team 2'];

  var has = function (map, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(map, k); };

  /* words: [text, emoji or '', level bits, audience bits, theme bits, 1 if the emoji alone tells you the word] */
  function matches(w, f) {
    if (f.aud && !(w[3] & AUD[f.aud])) return false;
    if (f.level && !(w[2] & LEVEL[f.level])) return false;
    if (f.theme && !(w[4] & THEME[f.theme])) return false;
    /* Picture mode is for children who can't read yet: only kid-friendly words whose emoji says it all. */
    if (f.pic && !(w[5] && w[3] & AUD.kids)) return false;
    return true;
  }
  function pool(words, f) {
    var out = [];
    for (var i = 0; i < words.length; i++) if (matches(words[i], f)) out.push(i);
    return out;
  }
  function left(words, s) {
    var used = {};
    s.used.forEach(function (i) { used[i] = 1; });
    return pool(words, s.f).filter(function (i) { return !used[i]; });
  }
  /* Takes a word nobody has seen in this game and marks it as seen. Returns its index, or -1 when the mix is used up. Heads Up uses this too. */
  function take(words, s, rand) {
    var l = left(words, s);
    if (!l.length) return -1;
    var i = l[Math.floor((rand || Math.random)() * l.length)];
    s.used.push(i);
    return i;
  }
  /* The same, as the word on the board */
  function draw(words, s, rand) { return (s.word = take(words, s, rand)); }
  /* Puts the words of the current mix back; words from other mixes stay used, and so does the one on the board (unless it's the only one there is). */
  function reshuffle(words, s) {
    var p = {}, mix = pool(words, s.f);
    mix.forEach(function (i) { if (i !== s.word || mix.length === 1) p[i] = 1; });
    s.used = s.used.filter(function (i) { return !p[i]; });
  }
  function sample(words, f, n, rand) {
    var p = pool(words, f);
    for (var i = p.length - 1; i > 0; i--) {
      var j = Math.floor((rand || Math.random)() * (i + 1));
      var t = p[i]; p[i] = p[j]; p[j] = t;
    }
    return p.slice(0, n);
  }
  function fresh() {
    /* Opens on the family list, so the first word is safe with children in the room. before: the players to go back to when picture mode is turned off */
    return { f: { aud: 'family', level: '', theme: '', pic: false }, len: 60, teams: [{ n: NAMES[0], s: 0 }, { n: NAMES[1], s: 0 }], turn: 0, before: null, used: [], word: -1, phase: 'free', left: 60, got: [], passed: [] };
  }
  /* Phases: free (just drawing words), ready (next team is up), run, pause, time (round over), over (game over). */
  function start(s) { s.phase = 'run'; s.left = s.len; s.got = []; s.passed = []; }
  function got(s) { if (s.word < 0) return; s.got.push(s.word); s.teams[s.turn].s++; }
  function pass(s) { if (s.word < 0) return; s.passed.push(s.word); }
  function adjust(s, team, by) { s.teams[team].s = Math.max(0, Math.min(999, s.teams[team].s + by)); }
  /* Restart gives the round a clean slate, so the points it earned come off again. */
  function restart(s) { adjust(s, s.turn, -s.got.length); start(s); }
  function nextTurn(s) { s.turn = 1 - s.turn; s.phase = 'ready'; s.left = s.len; s.word = -1; s.got = []; s.passed = []; }
  function newGame(s) {
    var n = fresh();
    n.f = s.f; n.before = s.before; n.len = s.len; n.left = s.len;
    n.teams[0].n = s.teams[0].n; n.teams[1].n = s.teams[1].n;
    return n;
  }
  function winner(s) { return s.teams[0].s === s.teams[1].s ? -1 : s.teams[0].s > s.teams[1].s ? 0 : 1; }

  function save(s, bank) { return JSON.stringify({ bank: bank, s: s }); }
  /* Reads a saved game back. Anything missing or out of range falls back to a fresh value; a round that was running comes back paused. */
  function load(text, bank, words) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    if (!d || !d.s || typeof d.s !== 'object') return null;
    var o = d.s, s = fresh();
    var same = d.bank === bank; /* word numbers only make sense for the same word list */
    var ids = function (a) { return same && Array.isArray(a) ? a.filter(function (i) { return Number.isInteger(i) && i >= 0 && i < words.length; }) : []; };
    var f = o.f || {}, teams = Array.isArray(o.teams) ? o.teams : [];
    if (has(AUD, f.aud) || f.aud === '') s.f.aud = f.aud;
    if (has(LEVEL, f.level)) s.f.level = f.level;
    if (has(THEME, f.theme)) s.f.theme = f.theme;
    s.f.pic = f.pic === true && s.f.aud === 'kids';
    if (!pool(words, s.f).length) s.f = fresh().f;
    if (s.f.pic && (has(AUD, o.before) || o.before === '')) s.before = o.before;
    if (LENGTHS.indexOf(o.len) >= 0) s.len = s.left = o.len;
    [0, 1].forEach(function (i) {
      var t = teams[i] || {};
      if (typeof t.n === 'string' && t.n.trim()) s.teams[i].n = t.n.trim().slice(0, 16);
      if (Number.isInteger(t.s)) s.teams[i].s = Math.max(0, Math.min(999, t.s));
    });
    s.turn = o.turn === 1 ? 1 : 0;
    s.used = ids(o.used);
    s.got = ids(o.got);
    s.passed = ids(o.passed);
    if (['free', 'ready', 'pause', 'time', 'over'].indexOf(o.phase) >= 0) s.phase = o.phase;
    if (o.phase === 'run') s.phase = 'pause';
    if (!same && s.phase !== 'over') s.phase = 'free';
    if (s.phase === 'pause' || s.phase === 'time' || s.phase === 'over') s.left = typeof o.left === 'number' && o.left >= 0 && o.left <= s.len ? o.left : s.len;
    /* The clock ran out while the page was closing: the round is over, not paused */
    if (s.phase === 'pause' && !s.left) s.phase = 'time';
    if (s.phase === 'time') s.left = 0;
    /* The word on the board must be one that was really drawn, and fit the filters if play can go on with it */
    if (ids([o.word]).length && s.used.indexOf(o.word) >= 0 && (s.phase === 'time' || pool(words, s.f).indexOf(o.word) >= 0)) s.word = o.word;
    if (s.phase === 'ready' || s.phase === 'over') s.word = -1;
    return s;
  }
  return { AUD: AUD, THEME: THEME, LEVEL: LEVEL, LENGTHS: LENGTHS, pool: pool, left: left, take: take, draw: draw, reshuffle: reshuffle, sample: sample, fresh: fresh, start: start, got: got, pass: pass, adjust: adjust, restart: restart, nextTurn: nextTurn, newGame: newGame, winner: winner, save: save, load: load };
})();
