/* A tiny PDF writer for the printable cards: text, dashed cut lines and (optional) emoji pictures. Written for this site, no library.
   Fonts are the standard Helvetica ones every PDF reader has, so nothing is embedded. */
var CharadesPdf = (function () {
  var PAPER = { letter: [612, 792], a4: [595.28, 841.89] };
  var COLS = 3, ROWS = 4, PER_PAGE = COLS * ROWS, MARGIN = 36, PAD = 14;
  /* Helvetica-Bold advance widths (1/1000 em) for characters 32-126, from Adobe's font metrics */
  var BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  function width(text, size) {
    var w = 0;
    for (var i = 0; i < text.length; i++) { var c = text.charCodeAt(i); w += c >= 32 && c <= 126 ? BOLD[c - 32] : 611; }
    return (w * size) / 1000;
  }
  /* Largest size (28 down to 9 pt) at which the words wrap into the box without breaking inside a word */
  function fit(text, boxW, boxH) {
    for (var size = 28; size >= 9; size--) {
      var lines = [], cur = '', ok = true;
      text.split(' ').forEach(function (word) {
        if (width(word, size) > boxW) ok = false;
        var next = cur ? cur + ' ' + word : word;
        if (width(next, size) <= boxW) cur = next; else { lines.push(cur); cur = word; }
      });
      lines.push(cur);
      if (ok && lines.length * size * 1.15 <= boxH) return { size: size, lines: lines };
    }
    throw new Error('Word too long for a card: ' + text);
  }
  function str(t) {
    var out = '';
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c > 255) c = 63;
      out += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c > 126 ? '\\' + c.toString(8) : String.fromCharCode(c);
    }
    return '(' + out + ')';
  }
  var n = function (x) { return String(Math.round(x * 100) / 100); };

  /* cards: [{ word, label, image? }]; images: { key: { w, h, rgb, alpha, flate } } with byte arrays. Returns a Uint8Array. */
  function make(o) {
    var size = PAPER[o.paper], W = size[0], H = size[1];
    var cw = (W - MARGIN * 2) / COLS, ch = (H - MARGIN * 2) / ROWS;
    var chunks = [], length = 0, offsets = [];
    function raw(b) { chunks.push(b); length += b.length; }
    function put(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; raw(b); }
    function obj(id, dict, stream) {
      offsets[id] = length;
      put(id + ' 0 obj\n' + dict + '\n');
      if (stream) { put('stream\n'); raw(stream); put('\nendstream\n'); }
      put('endobj\n');
    }
    var bytes = function (s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };

    var pages = Math.ceil(o.cards.length / PER_PAGE);
    var images = o.images || {}, keys = Object.keys(images);
    /* 1 catalog, 2 page tree, 3 info, 4-5 fonts, then two objects per image, then two per page */
    var firstImg = 6, firstPage = firstImg + keys.length * 2;
    put('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    var kids = [];
    for (var p = 0; p < pages; p++) kids.push(firstPage + p * 2 + ' 0 R');
    obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages + ' >>');
    obj(3, '<< /Title ' + str(o.title) + ' /Creator ' + str(o.site) + ' >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    obj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var res = '';
    keys.forEach(function (k, i) {
      var im = images[k], id = firstImg + i * 2, filter = im.flate ? ' /Filter /FlateDecode' : '';
      var head = '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /BitsPerComponent 8' + filter;
      obj(id, head + ' /ColorSpace /DeviceGray /Length ' + im.alpha.length + ' >>', im.alpha);
      obj(id + 1, head + ' /ColorSpace /DeviceRGB /SMask ' + id + ' 0 R /Length ' + im.rgb.length + ' >>', im.rgb);
      res += '/I' + i + ' ' + (id + 1) + ' 0 R ';
    });
    for (p = 0; p < pages; p++) {
      var c = '0.55 G 0.75 w [5 4] 0 d\n';
      for (var x = 0; x <= COLS; x++) c += n(MARGIN + x * cw) + ' ' + n(MARGIN) + ' m ' + n(MARGIN + x * cw) + ' ' + n(H - MARGIN) + ' l S\n';
      for (var y = 0; y <= ROWS; y++) c += n(MARGIN) + ' ' + n(MARGIN + y * ch) + ' m ' + n(W - MARGIN) + ' ' + n(MARGIN + y * ch) + ' l S\n';
      o.cards.slice(p * PER_PAGE, (p + 1) * PER_PAGE).forEach(function (card, i) {
        var cx = MARGIN + (i % COLS) * cw + cw / 2, top = H - MARGIN - Math.floor(i / COLS) * ch, bottom = top - ch;
        var at = function (font, sz, t, yy, gray, w) { c += 'BT ' + gray + ' g /' + font + ' ' + sz + ' Tf ' + n(cx - w / 2) + ' ' + n(yy) + ' Td ' + str(t) + ' Tj ET\n'; };
        at('B', 9, card.label, top - PAD - 9, 0.35, width(card.label, 9));
        /* The regular face is never wider than the bold one, so the bold width is a safe estimate for the footer */
        var fs = Math.min(8, (8 * (cw - PAD * 2)) / width(o.site, 8));
        at('F', n(fs), o.site, bottom + PAD, 0.35, width(o.site, fs) * 0.94);
        var hi = top - PAD - 16, lo = bottom + PAD + 14;
        var k = card.image && images[card.image] ? keys.indexOf(card.image) : -1;
        if (k >= 0) { var d = 58; c += 'q ' + d + ' 0 0 ' + d + ' ' + n(cx - d / 2) + ' ' + n(hi - d) + ' cm /I' + k + ' Do Q\n'; hi -= d + 4; }
        var t = fit(card.word, cw - PAD * 2, hi - lo), lh = t.size * 1.15;
        var base = (hi + lo) / 2 + (t.lines.length * lh) / 2 - t.size * 0.88;
        t.lines.forEach(function (l, j) { at('B', t.size, l, base - j * lh, 0.08, width(l, t.size)); });
      });
      var id = firstPage + p * 2;
      obj(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Contents ' + (id + 1) + ' 0 R /Resources << /Font << /B 4 0 R /F 5 0 R >>' + (res ? ' /XObject << ' + res + '>>' : '') + ' >> >>');
      obj(id + 1, '<< /Length ' + c.length + ' >>', bytes(c));
    }
    var total = firstPage + pages * 2, xref = length;
    put('xref\n0 ' + total + '\n0000000000 65535 f \n');
    for (var q = 1; q < total; q++) put(('0000000000' + offsets[q]).slice(-10) + ' 00000 n \n');
    put('trailer\n<< /Size ' + total + ' /Root 1 0 R /Info 3 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(length), pos = 0;
    chunks.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }
  /* zlib where the browser has it, plain bytes otherwise: both are valid in a PDF */
  function squeeze(bytes) {
    if (!window.CompressionStream) return Promise.resolve(null);
    return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  /* PDF fonts have no emoji, so each one is drawn on a canvas and placed as a small picture */
  function picture(emoji) {
    var N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.font = '100px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(emoji, N / 2, N / 2 + 6);
    var px = g.getImageData(0, 0, N, N).data, rgb = new Uint8Array(N * N * 3), alpha = new Uint8Array(N * N);
    for (var i = 0; i < N * N; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; alpha[i] = px[i * 4 + 3]; }
    return Promise.all([squeeze(rgb), squeeze(alpha)]).then(function (z) {
      return z[0] && z[1] ? { w: N, h: N, rgb: z[0], alpha: z[1], flate: true } : { w: N, h: N, rgb: rgb, alpha: alpha, flate: false };
    });
  }
  return { make: make, picture: picture, fit: fit, width: width, PER_PAGE: PER_PAGE, PAPER: PAPER, MARGIN: MARGIN, PAD: PAD, COLS: COLS };
})();
