/* Charisma quiz scoring and result links. Pure functions, no page access: the tool script and the unit tests load the same file. */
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

  /** Result code for ?r=: quiz version + the answers as one base-36 number (each answer is one base-4 digit). */
  function encode(quiz, answers) {
    if (!complete(quiz, answers)) throw new Error('encode needs one answer per question');
    var n = 0;
    for (var i = 0; i < answers.length; i++) n = n * 4 + answers[i];
    return quiz.version + n.toString(36);
  }

  /** Answers from a result code, or null when the code is not a valid result for this version of the quiz. */
  function decode(quiz, code) {
    var v = String(quiz.version);
    code = String(code || '').trim().toLowerCase();
    if (code.indexOf(v) !== 0) return null;
    var body = code.slice(v.length);
    if (!/^[0-9a-z]{1,8}$/.test(body)) return null;
    var n = parseInt(body, 36);
    var len = quiz.questions.length;
    if (!(n < Math.pow(4, len))) return null;
    var answers = [];
    for (var i = len - 1; i >= 0; i--) {
      answers[i] = n % 4;
      n = Math.floor(n / 4);
    }
    return complete(quiz, answers) ? answers : null;
  }

  return { points: points, ranking: ranking, shares: shares, score: score, complete: complete, encode: encode, decode: decode };
})();
