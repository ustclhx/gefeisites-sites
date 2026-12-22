/* Result card (1200×630 PNG) drawn on a canvas. The quiz page and dev/og.ts (the sample card on the home page) both use this file.
   The style marks (sun, target, crown, sparkle) come from the .g-<style> rules in the site stylesheet, so the card and the page always match. */
var CharismaCard = (function () {
  'use strict';
  var W = 1200;
  var H = 630;
  var FONT = 'Nunito, "Segoe UI", system-ui, sans-serif';
  var C = { bg: '#211a3a', coral: '#ff7a66', ink: '#ffffff', soft: '#d9d2f2', muted: '#b7acd9', pill: '#3b3163', other: '#a993ff' };
  var font = function (w, px) { return w + ' ' + px + 'px ' + FONT; };

  /** The style's mark as an image, read from the page's stylesheet (.glyph.g-<style> sets --m to an SVG mask). */
  function mark(doc, key, color) {
    var el = doc.createElement('span');
    el.className = 'glyph g-' + key;
    el.hidden = true;
    doc.body.appendChild(el);
    var m = /url\("(data:image\/svg\+xml,[^"]+)"\)/.exec(doc.defaultView.getComputedStyle(el).getPropertyValue('--m'));
    el.remove();
    if (!m) return Promise.resolve(null);
    var img = new Image();
    img.src = m[1].replace(/'black'/g, "'" + encodeURIComponent(color) + "'");
    return img.decode().then(function () { return img; }, function () { return null; });
  }

  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fill();
  }

  /** Largest font size (from px down to min) at which text fits in max pixels. */
  function fit(g, text, weight, px, min, max) {
    var s = px;
    g.font = font(weight, s);
    while (g.measureText(text).width > max && s > min) g.font = font(weight, --s);
    return s;
  }

  /** Text broken into at most two lines that fit in max pixels at the current font. */
  function lines(g, text, max) {
    if (g.measureText(text).width <= max) return [text];
    var words = text.split(' ');
    for (var i = words.length - 1; i > 0; i--) {
      var a = words.slice(0, i).join(' ');
      if (g.measureText(a).width <= max) return [a, words.slice(i).join(' ')];
    }
    return [text];
  }

  /**
   * Draw the card. opts: quiz, result ({ order, primary, secondary, shares }), host (shown at the bottom), doc (for fonts and marks).
   * Returns a promise for the canvas.
   */
  function draw(canvas, opts) {
    var quiz = opts.quiz;
    var r = opts.result;
    var doc = opts.doc || document;
    var main = quiz.results[r.primary];
    var second = quiz.results[r.secondary];
    canvas.width = W;
    canvas.height = H;
    var g = canvas.getContext('2d');
    var fonts = doc.fonts ? Promise.all([doc.fonts.load(font(900, 100)), doc.fonts.load(font(800, 30)), doc.fonts.load(font(700, 30))]).catch(function () {}) : Promise.resolve();
    return Promise.all([fonts, mark(doc, r.primary, C.coral)]).then(function (got) {
      var img = got[1];
      g.fillStyle = C.bg;
      g.fillRect(0, 0, W, H);
      var x = 72;
      var colW = 540;

      // top left: the style's mark and the label
      if (img) g.drawImage(img, x, 60, 76, 76);
      g.fillStyle = C.coral;
      g.font = font(800, 28);
      g.fillText('MY CHARISMA STYLE', img ? x + 100 : x, 110);

      // the style name, big; one line that sums it up; the second style as a small tag
      g.fillStyle = C.ink;
      fit(g, main.name, 900, 128, 72, colW);
      g.fillText(main.name, x, 266);
      g.fillStyle = C.soft;
      g.font = font(700, 36);
      var tag = lines(g, main.tagline, colW);
      if (tag.length > 1) g.font = font(700, 32);
      tag = lines(g, main.tagline, colW);
      tag.forEach(function (t, i) { g.fillText(t, x, 330 + i * 42); });
      var pillY = 330 + (tag.length - 1) * 42 + 36;
      var pill = '+ ' + second.name + ' streak';
      g.font = font(800, 28);
      var pw = g.measureText(pill).width + 44;
      g.fillStyle = C.pill;
      roundRect(g, x, pillY, pw, 52, 26);
      g.fillStyle = C.ink;
      g.fillText(pill, x + 22, pillY + 36);

      // right: the mix, all four bars on the same 0–100% scale
      var bx = 690;
      var bw = 438;
      r.order.forEach(function (s, i) {
        var y = 132 + i * 96;
        g.fillStyle = C.ink;
        g.font = font(800, 30);
        g.fillText(quiz.results[s].name, bx, y);
        var v = r.shares[s] + '%';
        g.fillText(v, bx + bw - g.measureText(v).width, y);
        g.fillStyle = C.pill;
        roundRect(g, bx, y + 18, bw, 24, 12);
        if (r.shares[s] > 0) {
          g.fillStyle = s === r.primary ? C.coral : C.other;
          roundRect(g, bx, y + 18, (bw * r.shares[s]) / 100, 24, 12);
        }
      });

      // bottom: where to take it
      g.fillStyle = C.muted;
      fit(g, opts.host, 800, 42, 24, W - x * 2);
      g.fillText(opts.host, x, 574);
      return canvas;
    });
  }

  return { draw: draw, W: W, H: H };
})();
