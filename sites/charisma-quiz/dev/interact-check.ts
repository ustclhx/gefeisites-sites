// 交互自测：按访客的用法在本地站上点一遍（四种结果都真实点到、返回上一题、键盘作答、刷新和分享链接还原、下载结果卡、复制链接、坏链接、本机记住上次结果）。
// 每种结果截一张结果页（桌面 1280）存到 --shots 目录。
// 用法：node sites/charisma-quiz/dev/interact-check.ts [本地地址，默认 http://localhost:5378] [--shots <目录>]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { loadCore, loadQuiz, type Style } from '../build/load.ts';

const base = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5378').replace(/\/$/, '');
const si = process.argv.indexOf('--shots');
const shots = si > 0 ? process.argv[si + 1] : '';
if (shots) mkdirSync(shots, { recursive: true });
const quiz = loadQuiz();
const core = loadCore();
const N = quiz.questions.length;
const browser = await chromium.launch({ channel: 'chrome' });
const errors: string[] = [];
const steps: string[] = [];
const ok = (s: string) => steps.push(`✔ ${s}`);

async function open(path = '/', opts: { width?: number; share?: 'none' | 'record' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width ?? 1280, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  // 系统分享面板在自动化浏览器里不会返回：none = 当成不支持分享的浏览器；record = 记下传给分享面板的内容
  if (opts.share === 'none') await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); });
  if (opts.share === 'record')
    await ctx.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: (d: ShareData) => { (window as unknown as { shared: unknown }).shared = { url: d.url, text: d.text, files: (d.files || []).map((f) => [f.name, f.type, f.size]) }; return Promise.resolve(); } });
    });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${path}: ${m.text()}`));
  await p.goto(base + path, { waitUntil: 'networkidle' });
  return { ctx, p };
}
const resultTitle = (p: Page) => p.locator('[data-r-title]').innerText();
const bars = (p: Page) => p.locator('.cq-row').allInnerTexts();
/** 每题点「这个风格拿 3 分」的那个选项 */
const pick = (s: Style) => quiz.questions.map((q) => q.options.findIndex((o) => o.w[s] === 3));

async function answerByClick(p: Page, answers: number[]) {
  await p.click('[data-begin]');
  for (let i = 0; i < answers.length; i++) {
    await p.locator('[data-q-title]').waitFor();
    assert.equal(await p.locator('.cq-step').innerText(), `Question ${i + 1} of ${N}`);
    await p.click(`[data-opt="${answers[i]}"]`);
    if (i < answers.length - 1) await p.waitForFunction((t) => document.querySelector('.cq-step')?.textContent === t, `Question ${i + 2} of ${N}`);
  }
  await p.locator('[data-r-title]').waitFor();
}

// 1. 四种结果都能真实点到；回答过程不跳页
for (const s of quiz.styles) {
  const { ctx, p } = await open('/');
  let navigations = 0;
  p.on('load', () => navigations++); // replaceState 改地址栏不算，只数真正的页面加载
  const answers = pick(s);
  await answerByClick(p, answers);
  assert.equal(navigations, 0, '回答过程中页面不该跳转或刷新');
  assert.equal(await resultTitle(p), quiz.results[s].title);
  assert.equal(new URL(p.url()).searchParams.get('r'), core.encode(quiz, answers));
  const r = core.score(quiz, answers);
  assert.deepEqual(await bars(p), r.order.map((k) => `${quiz.results[k].name}\n${r.shares[k]}%`));
  if (shots) await p.locator('.quiz-card').screenshot({ path: join(shots, `result-${s}.png`) });
  ok(`每题选 ${quiz.results[s].name} 那一项：结果 ${quiz.results[s].title}（${r.order.map((k) => `${quiz.results[k].name} ${r.shares[k]}%`).join('，')}），全程没有跳页`);
  await ctx.close();
}

// 2. 返回上一题保留原来的选择；进度条和题号跟着变
{
  const { ctx, p } = await open('/');
  await p.click('[data-begin]');
  await p.click('[data-opt="2"]');
  await p.waitForTimeout(250);
  await p.click('[data-opt="1"]');
  await p.waitForTimeout(250);
  assert.equal(await p.locator('.cq-step').innerText(), `Question 3 of ${N}`);
  assert.equal(await p.locator('.cq-bar').getAttribute('aria-valuenow'), '2');
  await p.click('[data-back]');
  assert.equal(await p.locator('.cq-step').innerText(), `Question 2 of ${N}`);
  assert.equal(await p.locator('[data-opt="1"]').getAttribute('aria-checked'), 'true');
  await p.click('[data-back]');
  assert.equal(await p.locator('[data-opt="2"]').getAttribute('aria-checked'), 'true');
  assert.ok(await p.locator('[data-back]').isDisabled(), '第一题的返回按钮不可点');
  ok('答到第 3 题后连按两次返回：回到第 1 题，之前选的选项还在，第一题的返回按钮不可点');
  await ctx.close();
}

// 3. 只用键盘答完：数字键直接作答，方向键换选项、回车确认；单选组用 role=radiogroup / radio
{
  const { ctx, p } = await open('/');
  await p.focus('[data-begin]');
  await p.keyboard.press('Enter');
  await p.locator('[data-q-title]').waitFor();
  assert.equal(await p.locator('[role=radiogroup]').count(), 1);
  assert.equal(await p.locator('[role=radio]').count(), quiz.questions[0].options.length);
  const focused = await p.evaluate(() => document.activeElement?.getAttribute('data-q-title'));
  assert.equal(focused, '', '换题后焦点放在题目上，读屏先读题目');
  const answers: number[] = [];
  for (let i = 0; i < N; i++) {
    if (i % 2 === 0) {
      await p.keyboard.press(String((i % 4) + 1));
      answers.push(i % 4);
    } else {
      await p.keyboard.press('Tab'); // 焦点进入单选组
      await p.keyboard.press('ArrowDown');
      await p.keyboard.press('ArrowDown');
      const sel = Number(await p.locator('[role=radio][aria-checked=true]').getAttribute('data-opt'));
      answers.push(sel);
      await p.keyboard.press('Enter');
    }
    await p.waitForTimeout(220);
  }
  await p.locator('[data-r-title]').waitFor();
  const r = core.score(quiz, answers);
  assert.equal(await resultTitle(p), quiz.results[r.primary].title);
  ok(`只用键盘答完 14 题（数字键、方向键加回车交替）：结果 ${quiz.results[r.primary].title}，和计分代码算的一致`);
  await ctx.close();
}

// 4. 刷新还原；分享链接在新浏览器（没有本机记录）里打开还原同一结果；规范链接是干净地址
{
  const answers = pick('focus').map((a, i) => (i < 5 ? pick('authority')[i] : a));
  const { ctx, p } = await open('/', { share: 'none' });
  await answerByClick(p, answers);
  const before = { title: await resultTitle(p), bars: await bars(p) };
  await p.reload({ waitUntil: 'networkidle' });
  assert.equal(await resultTitle(p), before.title);
  assert.deepEqual(await bars(p), before.bars);
  assert.equal(await p.locator('.cq-eyebrow').innerText(), 'YOUR CHARISMA STYLE');
  ok(`刷新后结果原样还原（${before.title}）`);
  // 复制链接（无头浏览器没有系统分享面板，走复制链接）
  await p.click('[data-share]');
  await p.locator('[data-msg]', { hasText: 'Link copied' }).waitFor();
  const link = await p.evaluate(() => navigator.clipboard.readText());
  const code = core.encode(quiz, answers);
  const primary = core.score(quiz, answers).primary;
  assert.equal(link, `${base}/types/${primary}?r=${code}`);
  ok(`点「Share my result」：不支持系统分享时复制链接 ${link.replace(base, '')}，提示 Link copied`);
  // 下载结果卡：1200×630 PNG
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-download]')]);
  const png = readFileSync((await dl.path())!);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.match(dl.suggestedFilename(), new RegExp(`-${primary}\\.png$`));
  ok(`下载结果卡 ${dl.suggestedFilename()}：PNG，1200 × 630`);
  await ctx.close();
  // 支持系统分享的浏览器（手机）：把链接、一句话和结果卡图片交给分享面板
  {
    const s = await open(`/?r=${code}`, { share: 'record' });
    await s.p.click('[data-share]');
    await s.p.waitForFunction(() => (window as unknown as { shared?: unknown }).shared);
    const shared = await s.p.evaluate(() => (window as unknown as { shared: { url: string; text: string; files: [string, string, number][] } }).shared);
    assert.equal(shared.url, link);
    assert.match(shared.text, new RegExp(`My charisma style is ${quiz.results[primary].title}`));
    assert.equal(shared.files.length, 1);
    assert.equal(shared.files[0][1], 'image/png');
    ok(`支持系统分享时：分享面板拿到链接、一句「${shared.text}」和结果卡 PNG（${shared.files[0][0]}）`);
    await s.ctx.close();
  }
  // 新标签（新的浏览器配置，没有本机记录）打开分享链接
  const other = await open(link.replace(base, ''));
  assert.equal(await resultTitle(other.p), before.title);
  assert.deepEqual(await bars(other.p), before.bars);
  assert.equal(await other.p.locator('.cq-eyebrow').innerText(), 'A SHARED RESULT');
  assert.equal(await other.p.locator('[data-retake]').innerText(), 'Take the quiz');
  const canonical = await other.p.locator('link[rel=canonical]').getAttribute('href');
  assert.ok(canonical && !canonical.includes('?'), `规范链接要是干净地址：${canonical}`);
  const og = await other.p.locator('meta[property="og:image"]').getAttribute('content');
  assert.match(og || '', new RegExp(`og-${primary}\\.`), '分享链接预览用这个原型的分享图');
  ok(`分享链接在新浏览器打开：同一结果、同样的四条比例，标成 A shared result，按钮是 Take the quiz；规范链接 ${canonical}，预览图是 ${primary} 的分享图`);
  await other.p.click('[data-retake]');
  await other.p.locator('[data-q-title]').waitFor();
  assert.equal(new URL(other.p.url()).search, '', '重新测时地址栏去掉 ?r=');
  ok('在分享链接上点 Take the quiz：原地开始答题，地址栏去掉 ?r=');
  await other.ctx.close();
}

// 5. 本机记住上次结果；坏链接给提示、回到开始
{
  const { ctx, p } = await open('/');
  await answerByClick(p, pick('spark'));
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  assert.match(await p.locator('[data-last]').innerText(), /Your last result was Spark charisma/);
  await p.click('[data-see-last]');
  assert.equal(await resultTitle(p), 'Spark charisma');
  ok('答完后再打开首页：显示「Your last result was Spark charisma. See it again」，点了直接看到结果');
  await p.goto(base + '/?r=zzzzzz', { waitUntil: 'networkidle' });
  assert.ok(await p.locator('[data-start]').isVisible());
  assert.match(await p.locator('[data-msg]').innerText(), /not valid/);
  assert.equal(new URL(p.url()).search, '');
  ok('打开坏的结果链接 ?r=zzzzzz：留在开始页，提示链接无效，地址栏去掉参数');
  await ctx.close();
}

// 6. 原型页本身：不带参数是开始页，可以直接在那页答题
{
  const { ctx, p } = await open('/types/warm', { width: 390 });
  assert.ok(await p.locator('[data-begin]').isVisible());
  const box = await p.locator('[data-begin]').boundingBox();
  assert.ok(box && box.y + box.height < 844, `手机 390 上开始按钮要在首屏内（现在在 ${box?.y}）`);
  await answerByClick(p, pick('warm'));
  assert.equal(await resultTitle(p), 'Warm charisma');
  assert.equal(await p.locator('.cq-more').count(), 0, '已经在 Warm 页上，不再放「Read the full guide to Warm」');
  ok('手机 390 打开 /types/warm：开始按钮在首屏内，在这一页答完得到 Warm，不重复放本页链接');
  await ctx.close();
}
{
  const { ctx, p } = await open('/', { width: 390 });
  const box = await p.locator('[data-begin]').boundingBox();
  assert.ok(box && box.y + box.height < 844, `手机 390 上首页开始按钮要在首屏内（现在在 ${box?.y}）`);
  ok(`手机 390 打开首页：开始按钮在首屏内（距顶 ${Math.round(box!.y)}px）`);
  await ctx.close();
}

await browser.close();
console.log(steps.join('\n'));
console.log(errors.length ? `\n报错：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length ? 1 : 0);
