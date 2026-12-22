// 生成分享图：首页默认分享图 assets/share.png、每个原型页的 assets/og-<原型>.png（1200×630，Nunito 字体，Chrome 截图），
// 以及首页示例图 assets/result-card-sample.png：用测验里同一份画卡代码（tools/charisma-quiz/src/card.js）在本机画出来，不依赖正在跑的 Demo。
// 站名、域名都从 brand.json 读。用法：node sites/charisma-quiz/dev/og.ts；之后跑 dev/assets.ts 上传。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brand, type Brand } from '../build/build.ts';
import { CARD_FILE, CORE_FILE, loadCore, loadQuiz, sampleAnswers, type Style } from '../build/load.ts';

const SITE = join(import.meta.dirname, '..');
const css = readFileSync(join(SITE, 'theme', 'style.css'), 'utf8');
const quiz = loadQuiz();
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;700;800;900&display=swap">';

/** 原型图标只画在 style.css 的 .g-<原型> 里：从那里取，图和网页上是同一个 */
const glyph = (k: Style, color: string, size: number) => {
  const m = new RegExp(`\\.g-${k} \\{ --m: url\\("data:image/svg\\+xml,([^"]+)"\\)`).exec(css);
  if (!m) throw new Error(`style.css 里没有 .g-${k}`);
  const svg = decodeURIComponent(m[1]).replace(/stroke='black'/g, `stroke='${color}'`).replace(/fill='black'/g, `fill='${color}'`);
  return `<img src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${size}" height="${size}" alt="">`;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const shell = (body: string) => `<!doctype html><html><head>${FONTS}
<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#211a3a;color:#fff;font-family:Nunito,sans-serif;position:relative}
.k{color:#ff7a66;font-weight:900;font-size:28px;letter-spacing:.08em;text-transform:uppercase}
.site{position:absolute;left:72px;bottom:52px;margin:0;font-weight:800;font-size:42px;color:#b7acd9}
.pill{display:inline-flex;align-items:center;gap:12px;background:#3b3163;border-radius:999px;padding:12px 24px 12px 18px;font-weight:900;font-size:30px;margin:0 12px 12px 0}</style></head><body>${body}</body></html>`;

/** 分享图的 HTML（文件名 → 页面）。站名、域名只从传入的 brand 来。 */
export function ogPages(b: Brand): [string, string][] {
  return [
    [
      'share.png',
      shell(`<div style="position:absolute;left:72px;top:92px;width:1000px"><p class="k" style="margin:0 0 20px">Free 2-minute quiz</p>
<h1 style="margin:0 0 36px;font-size:84px;line-height:1.05;font-weight:900">What's your<br>charisma style?</h1>
<div>${quiz.styles.map((k) => `<span class="pill">${glyph(k, '#ff7a66', 34)}${esc(quiz.results[k].name)}</span>`).join('')}</div></div>
<p class="site">${esc(b.domain)}</p>`),
    ],
    ...quiz.styles.map((k, i): [string, string] => [
      `og-${k}.png`,
      shell(`<div style="position:absolute;left:72px;top:64px">${glyph(k, '#ff7a66', 88)}</div>
<div style="position:absolute;left:72px;top:184px;width:1000px"><p class="k" style="margin:0 0 20px">Charisma style ${i + 1} of ${quiz.styles.length}</p>
<h1 style="margin:0 0 24px;font-size:96px;line-height:1.02;font-weight:900">${esc(quiz.results[k].title)}</h1>
<p style="margin:0;font-size:38px;color:#d9d2f2;font-weight:700">${esc(quiz.results[k].tagline)}</p></div>
<p class="site">${esc(b.domain)}</p>`),
    ]),
  ];
}

/** 画结果卡用的页面：站点样式（取图标）+ 计分代码 + 画卡代码 + 题库，和测验页上是同一份 */
export function cardPage(): string {
  return `<!doctype html><html><head>${FONTS}<style>${css}</style></head><body><canvas></canvas>
<script>${readFileSync(CORE_FILE, 'utf8')}
${readFileSync(CARD_FILE, 'utf8')}
var QUIZ = ${JSON.stringify(quiz)};</script></body></html>`;
}

if (import.meta.main) {
  const b = brand();
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [file, html] of ogPages(b)) {
    await p.setContent(html, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(SITE, 'assets', file) });
    console.log(`assets/${file}`);
  }
  const r = loadCore().score(quiz, sampleAnswers(quiz));
  await p.setContent(cardPage(), { waitUntil: 'networkidle' });
  const url = await p.evaluate(
    ([result, host]) =>
      (window as unknown as { CharismaCard: { draw(c: HTMLCanvasElement, o: object): Promise<HTMLCanvasElement> }; QUIZ: unknown }).CharismaCard.draw(document.querySelector('canvas')!, {
        quiz: (window as unknown as { QUIZ: unknown }).QUIZ,
        result,
        host,
        doc: document,
      }).then((c) => c.toDataURL('image/png')),
    [{ order: r.order, primary: r.primary, secondary: r.secondary, shares: r.shares }, b.domain] as const
  );
  writeFileSync(join(SITE, 'assets', 'result-card-sample.png'), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`assets/result-card-sample.png（${r.primary} / ${r.secondary}）`);
  await browser.close();
}
