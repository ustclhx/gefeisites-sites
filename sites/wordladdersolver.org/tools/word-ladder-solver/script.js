// ---- ladder core (same block in both tools) ----
var MAX_ROUTES = 12;
var lists = {};
function loadList(name) {
  if (lists[name]) return Promise.resolve(lists[name]);
  return fetch('/_d/words/' + name)
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (arr) { lists[name] = new Set(arr); return lists[name]; });
}
var indexes = new WeakMap();
function wordId(w) {
  var id = 0;
  for (var i = 0; i < w.length; i++) id = id * 26 + w.charCodeAt(i) - 97;
  return id;
}
// every shortest ladder from start to target (up to MAX_ROUTES); words in `skip` are never used as steps
function shortestRoutes(start, target, set, skip) {
  if (start === target) return [[start]];
  if (!set.has(target)) return [];

  // Words in each list have equal length. Changing one base-26 digit avoids
  // constructing a string for every possible spelling at every step.
  var index = indexes.get(set);
  if (!index) {
    index = new Map();
    for (var word of set) index.set(wordId(word), word);
    indexes.set(set, index);
  }
  function neighbors(w) {
    var words = [], id = wordId(w), place = 26 ** (w.length - 1);
    for (var i = 0; i < w.length; i++, place /= 26) {
      var base = id - (w.charCodeAt(i) - 97) * place;
      for (var c = 0; c < 26; c++) {
        var n = index.get(base + c * place);
        if (n && n !== w && (n === target || !skip.has(n))) words.push(n);
      }
    }
    return words;
  }

  var front = [start], back = [target];
  var df = new Map([[start, 0]]), db = new Map([[target, 0]]);
  var preds = new Map();
  function advance(layer, dist, forward, remaining) {
    var next = [];
    var depth = dist.get(layer[0]) + 1;
    for (var w of layer) {
      for (var n of neighbors(w)) {
        if (remaining != null && db.get(n) !== remaining) continue;
        if (!dist.has(n)) {
          dist.set(n, depth);
          next.push(n);
          if (forward) preds.set(n, []);
        }
        if (forward && dist.get(n) === depth) preds.get(n).push(w);
      }
    }
    return next;
  }

  // Grow complete layers, starting forward so even an unlisted start is valid.
  // At first contact every shortest route crosses the two current layers.
  while (front.length && back.length) {
    if (front.length <= back.length) front = advance(front, df, true);
    else back = advance(back, db, false);
    var meeting = front.filter(function (w) { return db.has(w); });
    if (meeting.length) break;
  }
  if (!front.length || !back.length) return [];

  // Keep forward discovery order at the cut, then follow only edges that
  // shorten the distance to target. This preserves ties even at the 12-route cap.
  front = meeting;
  for (var d = db.get(front[0]); d > 0; d--) front = advance(front, df, true, d - 1);
  var routes = [];
  (function walk(w, tail) {
    if (routes.length >= MAX_ROUTES) return;
    if (w === start) { routes.push([start].concat(tail)); return; }
    var ps = preds.get(w);
    for (var k = 0; k < ps.length && routes.length < MAX_ROUTES; k++) walk(ps[k], [w].concat(tail));
  })(target, []);
  return routes;
}
// try common words first (if asked), fall back to the full list
function solveWith(start, target, preferCommon, skip) {
  var n = start.length;
  // Paint the search status before running either search, even with cached lists.
  var painted = new Promise(function (resolve) {
    requestAnimationFrame(function () { setTimeout(resolve, 0); });
  });
  return Promise.all([loadList('len' + n), preferCommon ? loadList('common' + n) : null, painted]).then(function (sets) {
    var full = sets[0];
    var common = sets[1];
    if (!full.has(target)) return { routes: [], targetUnknown: true };
    if (common && common.has(target)) {
      var r = shortestRoutes(start, target, common, skip);
      if (r.length) {
        // tell the visitor when rarer words would make a shorter ladder
        var any = shortestRoutes(start, target, full, skip);
        var fullSteps = any.length ? any[0].length - 1 : r[0].length - 1;
        return { routes: r, list: 'common', startKnown: full.has(start), fullSteps: fullSteps };
      }
    }
    var r2 = shortestRoutes(start, target, full, skip);
    return { routes: r2, list: 'full', fellBack: !!common, startKnown: full.has(start) };
  });
}
function tilesFor(word, prevWord, hidden, len) {
  var span = document.createElement('span');
  span.className = 'tiles len' + len;
  for (var i = 0; i < word.length; i++) {
    var t = document.createElement('span');
    t.className = 'tile';
    // hidden steps never reveal which square changes
    if (prevWord && prevWord[i] !== word[i] && !hidden) t.classList.add('is-changed');
    if (hidden) t.classList.add('is-hidden');
    t.textContent = hidden ? '?' : word[i];
    span.appendChild(t);
  }
  return span;
}
// ---- end ladder core ----
var TAP_HINT = 'Game rejected a word? Tap it to skip.';
var form = root.querySelector('[data-form]');
var fromEl = root.querySelector('#wl-from');
var toEl = root.querySelector('#wl-to');
var commonEl = root.querySelector('[data-common]');
var btn = root.querySelector('[data-solve]');
var msg = root.querySelector('[data-msg]');
var result = root.querySelector('[data-result]');
var summary = root.querySelector('[data-summary]');
var ladderEl = root.querySelector('[data-ladder]');
var note = root.querySelector('[data-note]');
var skippedEl = root.querySelector('[data-skipped]');
var anotherBtn = root.querySelector('[data-another]');
var unskipBtn = root.querySelector('[data-unskip]');
var skip = new Set();
var routes = [];
var pick = 0;
var last = null;
var shorterWithRare = null;

function say(text, isError, el) {
  msg.textContent = text;
  msg.classList.toggle('is-error', !!isError);
  fromEl.setAttribute('aria-invalid', isError && el !== toEl ? 'true' : 'false');
  toEl.setAttribute('aria-invalid', isError && el !== fromEl ? 'true' : 'false');
}

function render() {
  var p = routes[pick];
  ladderEl.innerHTML = '';
  p.forEach(function (word, i) {
    var li = document.createElement('li');
    var rung = document.createElement('span');
    rung.className = 'rung';
    rung.textContent = i === 0 ? 'Start' : 'Step ' + i;
    li.appendChild(rung);
    var tiles = tilesFor(word, i ? p[i - 1] : null, false, word.length);
    if (i > 0 && i < p.length - 1) {
      // tap a middle word to skip it if a game rejects it
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rung-word';
      b.setAttribute('aria-label', word.toUpperCase() + ': tap to skip this word and find another ladder');
      b.appendChild(tiles);
      b.addEventListener('click', function () { skip.add(word); solve(true); });
      li.appendChild(b);
    } else {
      tiles.setAttribute('aria-label', word.toUpperCase());
      li.appendChild(tiles);
    }
    ladderEl.appendChild(li);
  });
  var steps = p.length - 1;
  var more = routes.length > 1 ? ' ' + (routes.length >= MAX_ROUTES ? MAX_ROUTES + '+' : routes.length) + ' ladders this short; showing ' + (pick + 1) + '.' : '';
  var label = shorterWithRare != null && shorterWithRare < steps ? 'Shortest ladder using common words: ' : 'Shortest ladder: ';
  summary.textContent = label + steps + (steps === 1 ? ' step.' : ' steps.') + more;
  anotherBtn.hidden = routes.length < 2;
  unskipBtn.hidden = skip.size === 0;
}

function solve(keepSkip) {
  result.hidden = true;
  var a = fromEl.value.trim().toLowerCase();
  var b = toEl.value.trim().toLowerCase();
  if (!a) return say('Enter a start word.', true, fromEl);
  if (!b) return say('Enter an end word.', true, toEl);
  if (!/^[a-z]+$/.test(a + b)) return say('Letters only.', true);
  if (a.length !== b.length) return say('Words must be the same length: ' + a.toUpperCase() + ' has ' + a.length + ' letters, ' + b.toUpperCase() + ' has ' + b.length + '.', true);
  if (a.length < 3 || a.length > 7) return say('Use 3 to 7 letters.', true);
  if (!keepSkip || !last || last !== a + '>' + b) skip = new Set();
  last = a + '>' + b;
  btn.disabled = true;
  say('Searching…', false);
  solveWith(a, b, commonEl.checked, skip).then(function (r) {
    btn.disabled = false;
    if (r.targetUnknown) return say(b.toUpperCase() + ' is not in our word list, so no ladder can end there.', true, toEl);
    if (!r.routes.length) {
      say(skip.size ? 'No ladder left. Reset skipped words or try another pair.' : 'No ladder connects ' + a.toUpperCase() + ' and ' + b.toUpperCase() + ' with real words. Try a different pair.', true);
      if (skip.size) { result.hidden = false; ladderEl.innerHTML = ''; summary.textContent = ''; note.textContent = ''; skippedEl.hidden = false; skippedEl.textContent = 'Skipping: ' + Array.from(skip).map(function (w) { return w.toUpperCase(); }).join(', '); anotherBtn.hidden = true; unskipBtn.hidden = false; }
      return;
    }
    say(r.startKnown ? '' : a.toUpperCase() + ' is not in our list, but every step after it is a real word.', false);
    routes = r.routes;
    pick = 0;
    shorterWithRare = r.list === 'common' ? r.fullSteps : null;
    var lines = [];
    if (r.list === 'common' && r.fullSteps < r.routes[0].length - 1) lines.push('With rarer words it takes ' + r.fullSteps + ' steps. Untick Prefer common words to see it.');
    if (r.fellBack) lines.push('No common-word ladder. Using the full word list.');
    lines.push(TAP_HINT);
    note.innerHTML = '';
    lines.forEach(function (t) { var span = document.createElement('span'); span.textContent = t; note.appendChild(span); });
    skippedEl.hidden = skip.size === 0;
    skippedEl.textContent = skip.size ? 'Skipping: ' + Array.from(skip).map(function (w) { return w.toUpperCase(); }).join(', ') : '';
    render();
    result.hidden = false;
    try { history.replaceState(null, '', '?from=' + a + '&to=' + b); } catch (e) {}
  }).catch(function () {
    btn.disabled = false;
    say('Couldn\'t load the word list. Try again.', true);
  });
}

anotherBtn.addEventListener('click', function () { pick = (pick + 1) % routes.length; render(); });
unskipBtn.addEventListener('click', function () { skip = new Set(); solve(true); });
commonEl.addEventListener('change', function () { if (!result.hidden) solve(true); });
form.addEventListener('submit', function (e) { e.preventDefault(); solve(false); });

var qs = new URLSearchParams(location.search);
if (qs.get('from') && qs.get('to')) {
  fromEl.value = qs.get('from').slice(0, 7);
  toEl.value = qs.get('to').slice(0, 7);
  solve(false);
}
