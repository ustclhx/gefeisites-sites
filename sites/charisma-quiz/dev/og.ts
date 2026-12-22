// 生成分享图：首页默认分享图 assets/share.png、每个原型页的 assets/og-<原型>.png（1200×630，Nunito 字体，Chrome 截图），
// 再从本地 Demo 上真实点一次「Download result card」，把浏览器画出的结果卡存成首页示例图 assets/result-card-sample.png。
// 用法：node sites/charisma-quiz/dev/og.ts [本地地址，默认 http://localhost:5378]；之后跑 dev/assets.ts 上传。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { brand } from '../build/build.ts';
import { loadCore, loadQuiz, sampleAnswers, type Style } from '../build/load.ts';

const base = (process.argv[2] || 'http://localhost:5378').replace(/\/$/, '');
const SITE = join(import.meta.dirname, '..');
const quiz = loadQuiz();
const core = loadCore();
const { name } = brand();
const css = readFileSync(join(SITE, 'theme', 'style.css'), 'utf8');
/** 原型图标只画在 style.css 的 .g-<原型> 里：从那里取，图和网页上是同一个 */
const glyph = (k: Style, color: string, size: number) => {
  const m = new RegExp(`\\.g-${k} \\{ --m: url\\("data:image/svg\\+xml,([^"]+)"\\)`).exec(css);
  if (!m) throw new Error(`style.css 里没有 .g-${k}`);
  const svg = decodeURIComponent(m[1]).replace(/stroke='black'/g, `stroke='${color}'`).replace(/fill='black'/g, `fill='${color}'`);
  return `<img src="data:image/svg+xml,${encodeURIComponent(svg)}" width="${size}" height="${size}" alt="">`;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const shell = (body: string) => `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;700;900&display=swap">
<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#211a3a;color:#fff;font-family:Nunito,sans-serif;position:relative}
.orb{position:absolute;right:-140px;top:-170px;width:520px;height:520px;border-radius:50%;background:#2d2450}
.k{color:#ff7a66;font-weight:900;font-size:28px;letter-spacing:.08em;text-transform:uppercase}
.site{position:absolute;left:72px;bottom:56px;font-weight:900;font-size:32px}
.pill{display:inline-flex;align-items:center;gap:12px;background:#3b3163;border-radius:999px;padding:12px 24px 12px 18px;font-weight:900;font-size:30px;margin:0 12px 12px 0}</style></head><body><div class="orb"></div>${body}</body></html>`;

const pages: [string, string][] = [
  [
    'share.png',
    shell(`<div style="position:absolute;left:72px;top:92px;width:1000px"><p class="k" style="margin:0 0 20px">Free 2-minute quiz</p>
<h1 style="margin:0 0 36px;font-size:84px;line-height:1.05;font-weight:900">What's your<br>charisma style?</h1>
<div>${quiz.styles.map((k) => `<span class="pill">${glyph(k, '#ff7a66', 34)}${esc(quiz.results[k].name)}</span>`).join('')}</div></div>
<p class="site">${esc(name)}</p>`),
  ],
  ...quiz.styles.map((k, i): [string, string] => [
    `og-${k}.png`,
    shell(`<div style="position:absolute;left:72px;top:110px;width:700px"><p class="k" style="margin:0 0 20px">Charisma style ${i + 1} of 4</p>
<h1 style="margin:0 0 24px;font-size:96px;line-height:1.02;font-weight:900">${esc(quiz.results[k].title)}</h1>
<p style="margin:0;font-size:38px;color:#d9d2f2;font-weight:700">${esc(quiz.results[k].tagline)}</p></div>
<div style="position:absolute;right:110px;top:150px;width:280px;height:280px;border-radius:50%;background:#3b3163;display:grid;place-items:center">${glyph(k, '#ff7a66', 170)}</div>
<p class="site">${esc(name)}</p>`),
  ]),
];

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, acceptDownloads: true });
const p = await ctx.newPage();
for (const [file, html] of pages) {
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: join(SITE, 'assets', file) });
  console.log(`assets/${file}`);
}
const answers = sampleAnswers(quiz);
const code = core.encode(quiz, answers);
const page = await ctx.newPage();
await page.goto(`${base}/?r=${code}`, { waitUntil: 'networkidle' });
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-download]')]);
await dl.saveAs(join(SITE, 'assets', 'result-card-sample.png'));
console.log(`assets/result-card-sample.png（${core.score(quiz, answers).primary} / ${core.score(quiz, answers).secondary}，?r=${code}）`);
await browser.close();
