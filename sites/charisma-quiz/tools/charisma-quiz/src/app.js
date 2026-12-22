/* Charisma quiz: one question per screen, result in place, shareable ?r= link, result card drawn in the browser. Nothing is sent to a server. */
(function () {
  'use strict';
  const quiz = QUIZ;
  const core = CharismaCore;
  const N = quiz.questions.length;
  const STORE = 'cq-last';
  const page = root.getAttribute('data-page') || 'home';
  const siteName = root.getAttribute('data-site') || document.title;
  const canonical = document.querySelector('link[rel=canonical]');
  const siteHost = canonical ? new URL(canonical.href).host : window.location.host;
  const $ = (s) => root.querySelector(s);
  const screens = { start: $('[data-start]'), quiz: $('[data-quiz]'), result: $('[data-result]') };
  const msg = $('[data-msg]');
  let answers = [];
  let at = 0;
  let code = '';
  let cardBlob = null;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const an = (w) => (/^[AEIOU]/i.test(w) ? 'an ' : 'a ') + w;
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  function say(text) {
    if (!msg) return;
    msg.textContent = '';
    // a fresh text node so screen readers announce repeated messages too
    window.setTimeout(() => { msg.textContent = text; }, 30);
  }

  function show(name, focusSel) {
    Object.keys(screens).forEach((k) => { if (screens[k]) screens[k].hidden = k !== name; });
    root.setAttribute('data-screen', name);
    const f = focusSel && root.querySelector(focusSel);
    if (f) f.focus({ preventScroll: true });
    const box = root.getBoundingClientRect();
    if (box.top < 0 || box.top > window.innerHeight * 0.6) root.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  }

  function readStore() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || 'null');
      return v && core.decode(quiz, v.code) ? v.code : '';
    } catch (e) {
      return '';
    }
  }
  function writeStore(c) {
    try {
      localStorage.setItem(STORE, JSON.stringify({ code: c }));
    } catch (e) {
      /* private mode: the result simply isn't remembered */
    }
  }

  function setUrl(c) {
    const u = new URL(window.location.href);
    if (c) u.searchParams.set('r', c);
    else u.searchParams.delete('r');
    window.history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  // ---------- start screen ----------
  function renderStart() {
    const last = readStore();
    const box = $('[data-last]');
    if (box) {
      if (last) {
        const r = core.score(quiz, core.decode(quiz, last));
        box.innerHTML = 'Welcome back. Your last result was <strong>' + esc(quiz.results[r.primary].title) + '</strong>. <button type="button" class="cq-linkbtn" data-see-last>See it again</button>';
        box.hidden = false;
        box.querySelector('[data-see-last]').addEventListener('click', () => showResult(last, true));
      } else box.hidden = true;
    }
  }

  // ---------- questions ----------
  function begin() {
    answers = [];
    at = 0;
    code = '';
    setUrl('');
    renderQuestion();
    show('quiz', '[data-q-title]');
  }

  function renderQuestion() {
    const q = quiz.questions[at];
    const chosen = answers[at];
    const pct = Math.round((at / N) * 100);
    screens.quiz.innerHTML =
      '<div class="cq-progress"><p class="cq-step" id="cq-step">Question ' + (at + 1) + ' of ' + N + '</p>' +
      '<div class="cq-bar" role="progressbar" aria-labelledby="cq-step" aria-valuemin="0" aria-valuemax="' + N + '" aria-valuenow="' + at + '"><span style="width:' + pct + '%"></span></div></div>' +
      '<h2 class="cq-question" id="cq-q" tabindex="-1" data-q-title>' + esc(q.q) + '</h2>' +
      '<div class="cq-options" role="radiogroup" aria-labelledby="cq-q">' +
      q.options
        .map(
          (o, i) =>
            '<div class="cq-option" role="radio" data-opt="' + i + '" aria-checked="' + (chosen === i) + '" tabindex="' + ((chosen === undefined ? i === 0 : chosen === i) ? 0 : -1) + '">' +
            '<span class="cq-key" aria-hidden="true">' + (i + 1) + '</span><span class="cq-text">' + esc(o.t) + '</span></div>'
        )
        .join('') +
      '</div>' +
      '<p class="cq-hint">Tip: press 1–' + q.options.length + ' to answer, or use the arrow keys and Enter.</p>' +
      '<div class="cq-nav">' +
      '<button type="button" class="btn btn-ghost" data-back' + (at === 0 ? ' disabled' : '') + '>Back</button>' +
      '<button type="button" class="btn btn-main" data-next' + (chosen === undefined ? ' disabled' : '') + '>' + (at === N - 1 ? 'See my result' : 'Next') + '</button>' +
      '</div>';
  }

  function select(i, advance) {
    const opts = screens.quiz.querySelectorAll('[data-opt]');
    if (!opts[i]) return;
    answers[at] = i;
    opts.forEach((o, j) => {
      o.setAttribute('aria-checked', String(j === i));
      o.tabIndex = j === i ? 0 : -1;
    });
    opts[i].focus({ preventScroll: true });
    screens.quiz.querySelector('[data-next]').disabled = false;
    if (advance) window.setTimeout(next, reduced() ? 0 : 160);
  }

  function next() {
    if (answers[at] === undefined) return;
    if (at < N - 1) {
      at++;
      renderQuestion();
      screens.quiz.querySelector('[data-q-title]').focus({ preventScroll: true });
    } else finish();
  }
  function back() {
    if (at === 0) return;
    at--;
    renderQuestion();
    screens.quiz.querySelector('[data-q-title]').focus({ preventScroll: true });
  }

  screens.quiz.addEventListener('click', (e) => {
    const o = e.target.closest('[data-opt]');
    if (o) return select(Number(o.getAttribute('data-opt')), true);
    if (e.target.closest('[data-next]')) return next();
    if (e.target.closest('[data-back]')) return back();
  });
  screens.quiz.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const count = quiz.questions[at].options.length;
    const cur = answers[at];
    const inGroup = !!e.target.closest('[role=radiogroup]');
    if (/^[1-9]$/.test(e.key) && Number(e.key) <= count) {
      e.preventDefault();
      return select(Number(e.key) - 1, true);
    }
    if (inGroup && ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const from = cur === undefined ? Number(e.target.getAttribute('data-opt') || 0) - (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) : cur;
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      return select((from + step + count) % count, false);
    }
    if (inGroup && e.key === ' ') {
      e.preventDefault();
      return select(Number(e.target.getAttribute('data-opt')), false);
    }
    if (inGroup && e.key === 'Enter') {
      e.preventDefault();
      if (cur === undefined) select(Number(e.target.getAttribute('data-opt')), true);
      else next();
    }
  });

  function finish() {
    code = core.encode(quiz, answers);
    writeStore(code);
    showResult(code, false);
  }

  // ---------- result ----------
  function shareUrl(c, primary) {
    return window.location.origin + '/types/' + primary + '?r=' + encodeURIComponent(c);
  }

  function showResult(c, fromLink) {
    const a = core.decode(quiz, c);
    if (!a) return;
    code = c;
    cardBlob = null;
    setUrl(c);
    const r = core.score(quiz, a);
    const main = quiz.results[r.primary];
    const second = quiz.results[r.secondary];
    const top = r.shares[r.order[0]] || 1;
    const bars = r.order
      .map(
        (s) =>
          '<li class="cq-row' + (s === r.primary ? ' is-main' : '') + '"><span class="cq-row-name">' + esc(quiz.results[s].name) + '</span>' +
          '<span class="cq-track" aria-hidden="true"><span class="cq-fill" style="width:' + Math.round((r.shares[s] / top) * 100) + '%"></span></span>' +
          '<span class="cq-row-val">' + r.shares[s] + '%</span></li>'
      )
      .join('');
    const more = page === r.primary ? '' : '<p class="cq-more"><a href="/types/' + r.primary + '">Read the full guide to ' + esc(main.title) + '</a></p>';
    screens.result.innerHTML =
      '<p class="cq-eyebrow">' + (fromLink && !readOwn(c) ? 'A shared result' : 'Your charisma style') + '</p>' +
      '<h2 class="cq-type" tabindex="-1" data-r-title><span class="glyph g-' + r.primary + '" aria-hidden="true"></span>' + esc(main.title) + '</h2>' +
      '<p class="cq-tagline">' + esc(main.tagline) + ' With ' + esc(second.blend) + '.</p>' +
      '<ul class="cq-bars" aria-label="Your charisma mix">' + bars + '</ul>' +
      '<p class="cq-summary">' + esc(main.summary) + '</p>' +
      '<div class="cq-cols"><div><h3>Where you shine</h3><ul class="cq-list">' + main.strengths.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>' +
      '<div><h3>How to grow</h3><ul class="cq-list">' + main.tips.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div></div>' +
      '<div class="cq-actions">' +
      '<button type="button" class="btn btn-main" data-download>Download result card</button>' +
      '<button type="button" class="btn btn-ghost" data-share>Share my result</button>' +
      '<button type="button" class="btn btn-ghost" data-retake>' + (fromLink && !readOwn(c) ? 'Take the quiz' : 'Retake the quiz') + '</button>' +
      '</div>' +
      more +
      '<p class="cq-note">Just for fun: this quiz is a light self-reflection exercise, not a psychological assessment or a clinical diagnosis, and it doesn’t offer medical or mental health advice.</p>';
    show('result', '[data-r-title]');
  }
  const readOwn = (c) => readStore() === c;

  screens.result.addEventListener('click', (e) => {
    if (e.target.closest('[data-retake]')) return begin();
    if (e.target.closest('[data-download]')) return download();
    if (e.target.closest('[data-share]')) return share();
  });

  // ---------- result card (canvas, 1200×630) ----------
  async function card() {
    if (cardBlob) return cardBlob;
    const r = core.score(quiz, core.decode(quiz, code));
    const W = 1200;
    const H = 630;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const font = (w, px) => w + ' ' + px + 'px Nunito, "Segoe UI", system-ui, sans-serif';
    try {
      await Promise.all([document.fonts.load(font(900, 100)), document.fonts.load(font(700, 30))]);
    } catch (e) {
      /* fall back to system fonts */
    }
    const fit = (text, w, px, max) => {
      let s = px;
      g.font = font(w, s);
      while (g.measureText(text).width > max && s > 12) g.font = font(w, --s);
      return s;
    };
    g.fillStyle = '#211a3a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2d2450';
    g.beginPath();
    g.arc(1080, 90, 260, 0, Math.PI * 2);
    g.fill();
    // left: who and what
    g.fillStyle = '#ff7a66';
    fit('MY CHARISMA STYLE', 700, 28, 520);
    g.fillText('MY CHARISMA STYLE', 72, 128);
    g.fillStyle = '#ffffff';
    const title = quiz.results[r.primary].title;
    fit(title, 900, 96, 560);
    g.fillText(title, 72, 236);
    g.fillStyle = '#d9d2f2';
    const tag = quiz.results[r.primary].tagline;
    fit(tag, 600, 34, 560);
    g.fillText(tag, 72, 296);
    const sec = 'with ' + an(quiz.results[r.secondary].name) + ' streak';
    fit(sec, 600, 30, 560);
    g.fillText(sec, 72, 344);
    // right: bars
    const x = 690;
    const bw = 360;
    r.order.forEach((s, i) => {
      const y = 140 + i * 92;
      g.fillStyle = '#ffffff';
      fit(quiz.results[s].name, 700, 30, 240);
      g.fillText(quiz.results[s].name, x, y);
      const v = r.shares[s] + '%';
      g.font = font(800, 30);
      g.fillText(v, x + bw + 70 - g.measureText(v).width, y);
      g.fillStyle = '#3b3163';
      roundRect(g, x, y + 16, bw + 70, 22, 11);
      g.fillStyle = s === r.primary ? '#ff7a66' : '#a993ff';
      roundRect(g, x, y + 16, Math.max(22, ((bw + 70) * r.shares[s]) / (r.shares[r.order[0]] || 1)), 22, 11);
    });
    // footer: site name
    g.fillStyle = '#ffffff';
    fit(siteName, 800, 32, 520);
    g.fillText(siteName, 72, 560);
    g.fillStyle = '#b7acd9';
    fit('Take the 2-minute quiz at ' + siteHost, 600, 26, 1050);
    g.fillText('Take the 2-minute quiz at ' + siteHost, 72, 596);
    cardBlob = await new Promise((res) => c.toBlob(res, 'image/png'));
    return cardBlob;
  }
  function roundRect(g, x, y, w, h, rad) {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
    g.fill();
  }
  const fileName = () => slug(siteName) + '-' + core.score(quiz, core.decode(quiz, code)).primary + '.png';

  async function download() {
    try {
      const blob = await card();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      say('Your result card is downloading (1200 × 630 PNG).');
    } catch (e) {
      say('Sorry, the card could not be created in this browser. You can still share the link.');
    }
  }

  async function share() {
    const r = core.score(quiz, core.decode(quiz, code));
    const url = shareUrl(code, r.primary);
    const text = 'My charisma style is ' + quiz.results[r.primary].title + ', with ' + an(quiz.results[r.secondary].name) + ' streak. What’s yours?';
    if (navigator.share) {
      try {
        const data = { title: siteName, text: text, url: url };
        try {
          const blob = await card();
          const file = new File([blob], fileName(), { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
        } catch (e) {
          /* share without the image */
        }
        await navigator.share(data);
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      say('Link copied. Anyone who opens it will see this result.');
    } catch (e) {
      say('Copy this link to share your result: ' + url);
    }
  }

  // ---------- start ----------
  $('[data-begin]').addEventListener('click', begin);
  renderStart();
  const fromUrl = new URLSearchParams(window.location.search).get('r');
  if (fromUrl && core.decode(quiz, fromUrl)) showResult(fromUrl.toLowerCase(), true);
  else if (fromUrl) {
    setUrl('');
    say('That result link is not valid any more, but you can take the quiz in two minutes.');
  }
})();
