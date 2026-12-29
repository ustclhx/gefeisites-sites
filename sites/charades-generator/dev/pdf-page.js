// 用 macOS 自带的 PDFKit 把 PDF 第一页转成 PNG。用法：osascript -l JavaScript pdf-page.js <PDF> <PNG> <宽，像素>
ObjC.import('PDFKit');
ObjC.import('AppKit');
function run(argv) {
  const p = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0])).pageAtIndex(0);
  const s = p.boundsForBox($.kPDFDisplayBoxMediaBox).size, w = Number(argv[2]);
  const im = p.thumbnailOfSizeForBox($.NSMakeSize(w, (w * s.height) / s.width), $.kPDFDisplayBoxMediaBox);
  $.NSBitmapImageRep.imageRepWithData(im.TIFFRepresentation).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(argv[1], true);
}
