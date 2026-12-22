// 验收截图：按访客的用法在本地站上截一套（真实首屏、点 Start 后的首题、回看选中态、最长题、四种结果的首屏和整张卡、
// 自己的结果和别人分享的结果、复制成功提示、四张下载卡原图和缩到 358 宽的合成图、原型页首屏和底部、隐私页）。
// 用法：node sites/charisma-quiz/dev/shots.ts <输出目录> [本地地址，默认 http://localhost:5378]
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { loadCore, loadQuiz, type Style } from '../build/load.ts';

const out = process.argv[2];
if (!out) {
  console.error('要输出目录：node sites/charisma-quiz/dev/shots.ts <目录>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const base = (process.argv[3] || 'http://localhost:5378').replace(/\/$/, '');
const quiz = loadQuiz();
const core = loadCore();
const N = quiz.questions.length;
const pick = (s: Style) => quiz.questions.map((q) => q.options.findIndex((o) => o.w[s] === 3));
const SECOND: Record<Style, Style> = { warm: 'focus', focus: 'warm', authority: 'spark', spark: 'authority' };
/** 主风格 s、第二风格 SECOND[s] 的一组真实答案（前 9 题选 s，后面选第二风格） */
const answersFor = (s: Style) => pick(s).map((a, i) => (i < 9 ? a : pick(SECOND[s])[i]));
const SIZES = { 390: { width: 390, height: 844 }, 1280: { width: 1280, height: 800 } } as const;
const schemes = ['light', 'dark'] as const;
const browser = await chromium.launch({ channel: 'chrome' });
const files: string[] = [];
const shot = async (p: Page, name: string, full = false) => {
  await p.waitForTimeout(700); // 平滑滚动、字体
  await p.screenshot({ path: join(out, name), fullPage: full });
  files.push(name);
};
async function ctxFor(w: 390 | 1280, scheme: 'light' | 'dark') {
  const ctx = await browser.newContext({ viewport: SIZES[w], colorScheme: scheme, hasTouch: w === 390, isMobile: w === 390, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  // 自动化浏览器里系统分享面板不会返回：按不支持系统分享处理，走复制链接
  await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); });
  return ctx;
}
async function answer(p: Page, answers: number[]) {
  await p.click('[data-begin]');
  for (let i = 0; i < answers.length; i++) {
    await p.locator('.cq-step', { hasText: `Question ${i + 1} of ${N}` }).waitFor();
    await p.click(`[data-opt="${answers[i]}"]`);
  }
  await p.locator('[data-r-title]').waitFor();
}

for (const w of [390, 1280] as const)
  for (const scheme of schemes) {
    const tag = `${w}-${scheme}`;
    const ctx = await ctxFor(w, scheme);
    const p = await ctx.newPage();
    // 首页真实首屏、点 Start 后的首题、回看选中态
    await p.goto(base + '/', { waitUntil: 'networkidle' });
    await shot(p, `home-fold-${tag}.png`);
    await p.click('[data-begin]');
    await shot(p, `quiz-q1-after-start-${tag}.png`);
    await p.click('[data-opt="1"]');
    await p.locator('.cq-step', { hasText: `Question 2 of ${N}` }).waitFor();
    await p.click('[data-back]');
    await shot(p, `quiz-revisit-selected-${tag}.png`);
    // 最长的一题
    const longest = quiz.questions.reduce((m, q, i, all) => (JSON.stringify(q).length > JSON.stringify(all[m]).length ? i : m), 0);
    await p.click('[data-next]');
    for (let i = 1; i < longest; i++) {
      await p.locator('.cq-step', { hasText: `Question ${i + 1} of ${N}` }).waitFor();
      await p.click('[data-opt="0"]');
    }
    await p.locator('.cq-step', { hasText: `Question ${longest + 1} of ${N}` }).waitFor();
    await shot(p, `quiz-longest-q${longest + 1}-${tag}.png`);
    await p.close();

    // 四种结果：自己答完的首屏（手机浅色另截整张卡）
    for (const s of quiz.styles) {
      const q = await ctx.newPage();
      await q.goto(base + '/', { waitUntil: 'networkidle' });
      await answer(q, answersFor(s));
      await shot(q, `result-${s}-own-${tag}.png`);
      if (w === 390 && scheme === 'light') {
        await q.locator('.quiz-card').screenshot({ path: join(out, `result-${s}-own-card-390-light.png`) });
        files.push(`result-${s}-own-card-390-light.png`);
      }
      if (s === 'authority') {
        // 复制成功提示（浅色）
        if (scheme === 'light') {
          await q.click('[data-share]');
          await q.locator('[data-msg]', { hasText: 'Link copied' }).waitFor();
          await shot(q, `result-authority-copied-${tag}.png`);
        }
        // 下载卡原图（每种只要一份，用 1280 浅色那次）
      }
      if (w === 1280 && scheme === 'light') {
        const [dl] = await Promise.all([q.waitForEvent('download'), q.click('[data-download]')]);
        await dl.saveAs(join(out, `card-${s}.png`));
        files.push(`card-${s}.png`);
      }
      await q.close();
    }
    // 别人分享的结果（新浏览器打开分享链接）：最长的 Authority
    const code = core.encode(quiz, core.score(quiz, answersFor('authority')));
    const fresh = await ctxFor(w, scheme);
    const sp = await fresh.newPage();
    await sp.goto(`${base}/types/authority#r=${code}`, { waitUntil: 'networkidle' });
    await shot(sp, `result-authority-shared-${tag}.png`);
    await fresh.close();
    await ctx.close();
  }

// 四张下载卡缩到 358 宽（手机正文宽）并排
{
  const ctx = await browser.newContext({ viewport: { width: 800, height: 480 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const img = (s: Style) => `<figure style="margin:0"><img src="data:image/png;base64,${readFileSync(join(out, `card-${s}.png`)).toString('base64')}" width="358"><figcaption>${s} · 358 px</figcaption></figure>`;
  await p.setContent(`<body style="margin:0;padding:16px;background:#fff;font:14px system-ui"><div style="display:grid;grid-template-columns:358px 358px;gap:12px">${quiz.styles.map(img).join('')}</div></body>`);
  await p.locator('div').screenshot({ path: join(out, 'cards-358-composite.png') });
  files.push('cards-358-composite.png');
  await ctx.close();
}

// 原型页首屏（标题换行）、原型页底部三张相关类型卡、隐私页
for (const scheme of schemes) {
  const ctx = await ctxFor(1280, scheme);
  const p = await ctx.newPage();
  for (const s of quiz.styles) {
    await p.goto(`${base}/types/${s}`, { waitUntil: 'networkidle' });
    await shot(p, `type-${s}-fold-1280-${scheme}.png`);
  }
  await p.locator('#styles').scrollIntoViewIfNeeded();
  await p.locator('#styles').screenshot({ path: join(out, `type-spark-related-1280-${scheme}.png`) });
  files.push(`type-spark-related-1280-${scheme}.png`);
  await ctx.close();
}
{
  const ctx = await ctxFor(390, 'light');
  const p = await ctx.newPage();
  for (const path of ['/privacy', '/terms', '/types/authority']) {
    await p.goto(base + path, { waitUntil: 'networkidle' });
    await shot(p, `${path.slice(1).replace('/', '-')}-fold-390-light.png`);
  }
  await ctx.close();
}
await browser.close();
console.log(`${files.length} 张截图存到 ${out}：\n${files.join('\n')}`);
