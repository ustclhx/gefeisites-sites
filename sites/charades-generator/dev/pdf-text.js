// 用 macOS 自带的 PDFKit 读 PDF（不经过我们自己的代码）：打印每页的纸张大小，和 3 列 4 行每个格子里的文字。
// 按格子读，不按整页读：整页的文字顺序由系统猜，字号差得多时相邻卡片会串行；按格子读还能核对词确实印在自己的卡里。
// 用法：osascript -l JavaScript pdf-text.js <文件>
ObjC.import('PDFKit');
function run(argv) {
  const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (d.isNil()) throw new Error('打不开这个 PDF');
  const M = 36, COLS = 3, ROWS = 4, pages = [];
  for (let i = 0; i < d.pageCount; i++) {
    const p = d.pageAtIndex(i), { width: w, height: h } = p.boundsForBox($.kPDFDisplayBoxMediaBox).size;
    const cw = (w - M * 2) / COLS, ch = (h - M * 2) / ROWS, cards = [];
    for (let k = 0; k < COLS * ROWS; k++) {
      const s = p.selectionForRect($.NSMakeRect(M + (k % COLS) * cw + 1, h - M - (Math.floor(k / COLS) + 1) * ch + 1, cw - 2, ch - 2));
      cards.push(s.isNil() ? '' : ObjC.unwrap(s.string).replace(/\s+/g, ' ').trim());
    }
    pages.push({ w, h, cards });
  }
  return JSON.stringify(pages);
}
