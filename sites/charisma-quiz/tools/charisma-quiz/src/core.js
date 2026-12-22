/* Charisma quiz scoring, result codes and the question flow. Pure functions, no page access: the tool script and the unit tests load the same file. */
var CharismaCore = (function () {
  'use strict';

  /** Points per style for a full set of answers (answers[i] = chosen option index for question i). */
  function points(quiz, answers) {
    var p = {};
    quiz.styles.forEach(function (s) { p[s] = 0; });
    answers.forEach(function (a, i) {
      var w = quiz.questions[i].options[a].w;
      Object.keys(w).forEach(function (s) { p[s] += w[s]; });
    });
    return p;
  }

  /** Styles from strongest to weakest; equal points keep the order of quiz.tie_order. */
  function ranking(quiz, p) {
    return quiz.tie_order.slice().sort(function (a, b) {
      return p[b] - p[a] || quiz.tie_order.indexOf(a) - quiz.tie_order.indexOf(b);
    });
  }

  /** Whole-number shares that add up to 100 (largest remainder; equal remainders follow the ranking). */
  function shares(quiz, p, order) {
    var total = 0;
    quiz.styles.forEach(function (s) { total += p[s]; });
    var out = {};
    var used = 0;
    var rest = order.map(function (s) {
      var exact = total ? (p[s] * 100) / total : 100 / quiz.styles.length;
      out[s] = Math.floor(exact);
      used += out[s];
      return { s: s, r: exact - out[s] };
    });
    rest.sort(function (a, b) { return b.r - a.r || order.indexOf(a.s) - order.indexOf(b.s); });
    for (var i = 0; used < 100; i++, used++) out[rest[i].s]++;
    return out;
  }

  function score(quiz, answers) {
    var p = points(quiz, answers);
    var order = ranking(quiz, p);
    return { points: p, order: order, primary: order[0], secondary: order[1], shares: shares(quiz, p, order) };
  }

  function complete(quiz, answers) {
    if (!Array.isArray(answers) || answers.length !== quiz.questions.length) return false;
    for (var i = 0; i < answers.length; i++) {
      var a = answers[i];
      if (typeof a !== 'number' || a % 1 !== 0 || a < 0 || a >= quiz.questions[i].options.length) return false;
    }
    return true;
  }

  /** Every ordering of the styles, always listed in the same order, so an ordering can be written as one small number. */
  function orderings(styles) {
    if (styles.length <= 1) return [styles.slice()];
    var out = [];
    styles.forEach(function (s, i) {
      orderings(styles.slice(0, i).concat(styles.slice(i + 1))).forEach(function (rest) { out.push([s].concat(rest)); });
    });
    return out;
  }

  /**
   * Result code for the #r= link and for the saved last result: quiz version + one base-36 number holding only what the result
   * screen shows, the ranking of the styles and their percentages. It takes a score, not answers: the answers never
   * leave the page, and many different answer sets give the same code.
   */
  var rankIndex = { styles: '', index: null };
  function encode(quiz, result) {
    var styles = quiz.styles.join(',');
    if (rankIndex.styles !== styles) {
      var index = {};
      orderings(quiz.styles).forEach(function (o, i) { index[o.join(',')] = i; });
      rankIndex = { styles: styles, index: index };
    }
    var n = rankIndex.index[result.order.join(',')];
    if (n === undefined) throw new Error('encode needs a score that ranks every style');
    for (var j = 1; j < result.order.length; j++) n = n * 101 + result.shares[result.order[j]];
    return quiz.version + n.toString(36);
  }

  /** What the result screen shows ({ order, primary, secondary, shares }) from a result code, or null when the code is not valid for this version of the quiz or shows a result no set of answers can give. */
  function decode(quiz, code) {
    var v = String(quiz.version);
    code = String(code || '').trim().toLowerCase();
    if (code.indexOf(v) !== 0) return null;
    var body = code.slice(v.length);
    if (!/^[0-9a-z]{1,8}$/.test(body)) return null;
    var n = parseInt(body, 36);
    var all = orderings(quiz.styles);
    var rest = [];
    for (var i = 1; i < quiz.styles.length; i++) {
      rest.unshift(n % 101);
      n = Math.floor(n / 101);
    }
    if (n >= all.length) return null;
    var vals = [100 - rest.reduce(function (a, b) { return a + b; }, 0)].concat(rest);
    for (var j = 0; j < vals.length; j++) if (vals[j] < 0 || (j > 0 && vals[j] > vals[j - 1])) return null;
    var order = all[n];
    var out = {};
    order.forEach(function (s, k) { out[s] = vals[k]; });
    if (!possible(quiz)[encode(quiz, { order: order, shares: out })]) return null;
    return { order: order, primary: order[0], secondary: order[1], shares: out };
  }

  /**
   * Every point total the questions can produce, with how many answer sets give it. Built question by question
   * (merging equal totals), so it never walks all the answer sets one by one. Totals are packed 7 bits per style.
   */
  function reachable(quiz) {
    var k = quiz.styles.length;
    var pack = function (w) {
      var n = 0;
      for (var i = 0; i < k; i++) n = n * 128 + (w[quiz.styles[i]] || 0);
      return n;
    };
    var st = new Map([[0, 1]]);
    quiz.questions.forEach(function (q) {
      var add = q.options.map(function (o) { return pack(o.w); });
      var next = new Map();
      st.forEach(function (n, key) {
        for (var j = 0; j < add.length; j++) next.set(key + add[j], (next.get(key + add[j]) || 0) + n);
      });
      st = next;
    });
    var out = [];
    st.forEach(function (count, key) {
      var points = {};
      for (var i = k - 1; i >= 0; i--) {
        points[quiz.styles[i]] = key % 128;
        key = Math.floor(key / 128);
      }
      out.push({ points: points, count: count });
    });
    return out;
  }

  /** The result codes some set of answers really gives (worked out once per quiz, the first time a code is checked). */
  var known = { quiz: null, codes: null };
  function possible(quiz) {
    if (known.quiz !== quiz) {
      var codes = {};
      reachable(quiz).forEach(function (r) {
        var order = ranking(quiz, r.points);
        codes[encode(quiz, { order: order, shares: shares(quiz, r.points, order) })] = true;
      });
      known = { quiz: quiz, codes: codes };
    }
    return known.codes;
  }

  /**
   * Question flow: which question is showing, the answers so far, and the short pause before moving on after a tap.
   * A pending move only applies to the question that scheduled it; Back, Next, another answer and starting over cancel it.
   * opts.render(at) shows question `at`; opts.finish(answers) runs after the last one; opts.later(fn) / opts.cancel(id) are the timer.
   */
  function flow(n, opts) {
    var answers = [];
    var at = 0;
    var timer = null;
    function stop() {
      if (timer !== null) {
        opts.cancel(timer);
        timer = null;
      }
    }
    function go() {
      if (answers[at] === undefined) return;
      if (at < n - 1) {
        at++;
        opts.render(at);
      } else opts.finish(answers.slice());
    }
    return {
      at: function () { return at; },
      answer: function (q) { return answers[q === undefined ? at : q]; },
      begin: function () {
        stop();
        answers = [];
        at = 0;
        opts.render(at);
      },
      choose: function (i, advance) {
        stop();
        answers[at] = i;
        if (!advance) return;
        var q = at;
        timer = opts.later(function () {
          timer = null;
          if (at === q) go();
        });
      },
      next: function () {
        stop();
        go();
      },
      back: function () {
        stop();
        if (at === 0) return;
        at--;
        opts.render(at);
      },
      stop: stop,
    };
  }

  return { points: points, ranking: ranking, shares: shares, score: score, complete: complete, encode: encode, decode: decode, reachable: reachable, possible: possible, flow: flow };
})();
