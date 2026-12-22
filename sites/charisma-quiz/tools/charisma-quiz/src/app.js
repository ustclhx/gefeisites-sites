/* Charisma quiz: one question per screen, result in place, shareable #r= link, result card drawn in the browser.
   Answers stay in this page. Links and the saved last result hold only the result code (ranking + percentages), and the
   code sits in the # part of the address, which browsers leave out of page requests. */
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
  const hero = root.closest('.hero');
  const $ = (s) => root.querySelector(s);
  const screens = { start: $('[data-start]'), quiz: $('[data-quiz]'), result: $('[data-result]') };
  const msg = $('[data-msg]');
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
    if (hero) hero.classList.toggle('is-result', name === 'result');
    if (msg) {
      if (name !== 'start') msg.textContent = '';
      // messages show next to the buttons they answer: under the result actions, or at the end of the card
      const spot = name === 'result' ? screens.result.querySelector('.cq-actions') : null;
      if (spot) spot.after(msg);
      else if (msg.parentNode !== root) root.appendChild(msg);
    }
    if (name === 'quiz') reserve();
    const f = focusSel && root.querySelector(focusSel);
    if (f) f.focus({ preventScroll: true });
    // questions: the whole card, Back and Next included, fits on screen; result: the top of the card is near the top
    const box = root.getBoundingClientRect();
    const off = name === 'quiz' ? box.top < 0 || box.bottom > window.innerHeight : box.top < 0 || box.top > window.innerHeight * 0.4;
    if (off) root.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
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

  /** The result code goes in the # part (#r=…). On a style page, a result for another style moves to that style's address so a reload shows it. */
  function setUrl(c, primary) {
    const u = new URL(window.location.href);
    if (c && primary && page !== 'home' && page !== primary) u.pathname = '/types/' + primary;
    u.hash = c ? 'r=' + c : '';
    window.history.replaceState(null, '', u.pathname + u.search + (c ? u.hash : ''));
  }
  const codeInUrl = () => (/^#r=([0-9a-z]{1,12})$/i.exec(window.location.hash) || [])[1] || '';

  // ---------- start screen ----------
  function renderStart() {
    const last = readStore();
    const box = $('[data-last]');
    if (!box) return;
    if (!last) {
      box.hidden = true;
      return;
    }
    const r = core.decode(quiz, last);
    box.innerHTML = 'Welcome back. Your last result was <strong>' + esc(quiz.results[r.primary].title) + '</strong>. <button type="button" class="cq-linkbtn" data-see-last>See it again</button>';
    box.hidden = false;
    box.querySelector('[data-see-last]').addEventListener('click', () => showResult(last, true));
  }

  // ---------- questions ----------
  const flow = core.flow(N, {
    render: (at) => {
      renderQuestion(at);
      const t = screens.quiz.querySelector('[data-q-title]');
      if (t) t.focus({ preventScroll: true });
    },
    finish: finish,
    later: (fn) => window.setTimeout(fn, reduced() ? 0 : 160),
    cancel: (id) => window.clearTimeout(id),
  });

  function begin() {
    code = '';
    setUrl('');
    flow.begin();
    show('quiz', '[data-q-title]');
  }

  function renderQuestion(at) {
    const q = quiz.questions[at];
    const chosen = flow.answer(at);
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
      '<p class="cq-hint">Shortcut: press 1–' + q.options.length + ' to pick an answer.</p>' +
      '<div class="cq-nav">' +
      '<button type="button" class="btn btn-ghost" data-back' + (at === 0 ? ' disabled' : '') + '>Back</button>' +
      // Next stays hidden (its space kept) until this question has an answer: a tap moves on by itself
      '<button type="button" class="btn btn-main" data-next' + (chosen === undefined ? ' hidden' : '') + '>' + (at === N - 1 ? 'See my result' : 'Next') + '</button>' +
      '</div>';
  }

  /** Room for the longest question at the current width, so the card and its Back / Next buttons don't jump between questions. */
  function reserve() {
    if (screens.quiz.hidden) return;
    const at = flow.at();
    const active = document.activeElement;
    const keep = active && screens.quiz.contains(active) ? (active.hasAttribute('data-opt') ? '[data-opt="' + active.getAttribute('data-opt') + '"]' : '[data-q-title]') : '';
    screens.quiz.style.minHeight = '';
    let max = 0;
    for (let i = 0; i < N; i++) {
      renderQuestion(i);
      max = Math.max(max, screens.quiz.offsetHeight);
    }
    renderQuestion(at);
    screens.quiz.style.minHeight = max + 'px';
    const f = keep && screens.quiz.querySelector(keep);
    if (f) f.focus({ preventScroll: true });
  }
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    reserve();
  });

  function select(i, advance) {
    const opts = screens.quiz.querySelectorAll('[data-opt]');
    if (!opts[i]) return;
    flow.choose(i, advance);
    opts.forEach((o, j) => {
      o.setAttribute('aria-checked', String(j === i));
      o.tabIndex = j === i ? 0 : -1;
    });
    opts[i].focus({ preventScroll: true });
    screens.quiz.querySelector('[data-next]').hidden = false;
  }

  screens.quiz.addEventListener('click', (e) => {
    const o = e.target.closest('[data-opt]');
    if (o) return select(Number(o.getAttribute('data-opt')), true);
    if (e.target.closest('[data-next]')) return flow.next();
    if (e.target.closest('[data-back]')) return flow.back();
  });
  screens.quiz.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const count = quiz.questions[flow.at()].options.length;
    const cur = flow.answer();
    const inGroup = !!e.target.closest('[role=radiogroup]');
    if (/^[1-9]$/.test(e.key) && Number(e.key) <= count) {
      e.preventDefault();
      return select(Number(e.key) - 1, true);
    }
    if (inGroup && ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      const from = cur === undefined ? Number(e.target.getAttribute('data-opt') || 0) - step : cur;
      return select((from + step + count) % count, false);
    }
    if (inGroup && e.key === ' ') {
      e.preventDefault();
      return select(Number(e.target.getAttribute('data-opt')), false);
    }
    if (inGroup && e.key === 'Enter') {
      e.preventDefault();
      if (cur === undefined) select(Number(e.target.getAttribute('data-opt')), true);
      else flow.next();
    }
  });

  function finish(answers) {
    const c = core.encode(quiz, core.score(quiz, answers));
    writeStore(c);
    showResult(c, true);
  }

  // ---------- result ----------
  function shareUrl(c, primary) {
    return window.location.origin + '/types/' + primary + '#r=' + encodeURIComponent(c);
  }

  /** own: the visitor's own result (just finished, or their saved one); otherwise someone else's shared link. */
  function showResult(c, own) {
    const r = core.decode(quiz, c);
    if (!r) return false;
    flow.stop();
    code = c;
    cardBlob = null;
    setUrl(c, r.primary);
    const main = quiz.results[r.primary];
    const second = quiz.results[r.secondary];
    const bars = r.order
      .map(
        (s) =>
          '<li class="cq-row' + (s === r.primary ? ' is-main' : '') + '"><span class="cq-row-name">' + esc(quiz.results[s].name) + '</span>' +
          '<span class="cq-track" aria-hidden="true"><span class="cq-fill" style="width:' + r.shares[s] + '%"></span></span>' +
          '<span class="cq-row-val">' + r.shares[s] + '%</span></li>'
      )
      .join('');
    const label = (long, short) => '<span class="cq-long">' + long + '</span><span class="cq-short">' + short + '</span>';
    const actions = own
      ? '<button type="button" class="btn btn-main" data-share>' + label('Share my result', 'Share') + '</button>' +
        '<button type="button" class="btn btn-ghost" data-download>' + label('Download result card', 'Save image') + '</button>'
      : '<button type="button" class="btn btn-main" data-retake>' + label('Take the quiz yourself', 'Take the quiz') + '</button>';
    const more = page === r.primary ? '' : '<p class="cq-more"><a href="/types/' + r.primary + '">More on ' + esc(main.title) + '</a></p>';
    screens.result.innerHTML =
      '<div class="cq-res-top">' +
      '<p class="cq-eyebrow">' + (own ? 'Your charisma style' : 'A shared result') + '</p>' +
      '<h2 class="cq-type" tabindex="-1" data-r-title><span class="glyph g-' + r.primary + '" aria-hidden="true"></span>' + esc(main.title) + '</h2>' +
      '<p class="cq-tagline">' + esc(main.tagline) + ' ' + esc(second.blend) + '</p>' +
      '<ul class="cq-bars" aria-label="Charisma mix">' + bars + '</ul>' +
      '<div class="cq-actions">' + actions + '</div>' +
      '</div>' +
      '<div class="cq-res-read">' +
      '<p class="cq-summary">' + esc(main.summary) + '</p>' +
      '<div class="cq-cols"><div><h3>Where you shine</h3><ul class="cq-list">' + main.strengths.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>' +
      '<div><h3>Try this next</h3><ul class="cq-list">' + main.tips.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div></div>' +
      more +
      (own ? '<p class="cq-again"><button type="button" class="cq-linkbtn" data-retake>Retake the quiz</button></p>' : '') +
      '<p class="cq-note">Just for fun and self-reflection: this quiz isn’t a psychological assessment or a clinical diagnosis, and it isn’t medical or mental health advice.</p>' +
      '</div>';
    show('result', '[data-r-title]');
    return true;
  }

  screens.result.addEventListener('click', (e) => {
    if (e.target.closest('[data-retake]')) return begin();
    if (e.target.closest('[data-download]')) return download();
    if (e.target.closest('[data-share]')) return share();
  });

  // ---------- result card ----------
  async function card() {
    if (cardBlob) return cardBlob;
    const canvas = document.createElement('canvas');
    await CharismaCard.draw(canvas, { quiz: quiz, result: core.decode(quiz, code), host: siteHost, doc: document });
    cardBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    return cardBlob;
  }
  const fileName = () => slug(siteName) + '-' + core.decode(quiz, code).primary + '.png';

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
      say('Downloading your result card.');
    } catch (e) {
      say('Sorry, the card could not be created in this browser. You can still share the link.');
    }
  }

  async function share() {
    const r = core.decode(quiz, code);
    const url = shareUrl(code, r.primary);
    const text = 'I got ' + quiz.results[r.primary].name + ' (with ' + an(quiz.results[r.secondary].name) + ' streak) on this 2-minute charisma quiz. What’s yours?';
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
  /**
   * A #r= result code in the address, checked the same way on load and when only the # part changes (a shared link
   * opened in a tab already on this page). Other # links, such as jumps to a section, are left alone.
   */
  function fromAddress() {
    if (window.location.hash.indexOf('#r=') !== 0) return;
    const c = codeInUrl().toLowerCase();
    if (c && c === code && !screens.result.hidden) return;
    const r = c && core.decode(quiz, c);
    if (r && (page === 'home' || page === r.primary)) {
      showResult(c, readStore() === c);
      return;
    }
    setUrl('');
    if (r) return; // a result for another style on this style's page: show the page as it is
    if (!screens.result.hidden) {
      code = '';
      renderStart();
      show('start');
    }
    say('That result link isn’t valid, but you can take the quiz yourself in two minutes.');
  }
  fromAddress();
  window.addEventListener('hashchange', fromAddress);
})();
