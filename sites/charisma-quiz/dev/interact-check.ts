// 交互自测：按访客的用法在本地站上点一遍（四种结果都真实点到、结果码只在 # 片段里且不随请求发出、越界和路径不符的码、结果页 Tab 顺序、返回上一题和快速返回、键盘作答、刷新和分享链接还原、
// 下载结果卡、复制链接、坏链接、本机记住上次结果、手机首屏能看到首题按钮和结果操作、翻题时卡片不跳）。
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
/** 浏览器发给本地站的每个请求地址：结果码不该出现在任何一个里 */
const requests: string[] = [];

async function open(path = '/', opts: { width?: number; height?: number; share?: 'none' | 'record' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width ?? 1280, height: opts.height ?? 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  // 系统分享面板在自动化浏览器里不会返回：none = 当成不支持分享的浏览器；record = 记下传给分享面板的内容
  if (opts.share === 'none') await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true }); });
  if (opts.share === 'record')
    await ctx.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: (d: ShareData) => { (window as unknown as { shared: unknown }).shared = { url: d.url, text: d.text, files: (d.files || []).map((f) => [f.name, f.type, f.size]) }; return Promise.resolve(); } });
    });
  const p = await ctx.newPage();
  p.on('request', (r) => { if (r.url().startsWith(base)) requests.push(r.url()); });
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
  const r = core.score(quiz, answers);
  const u0 = new URL(p.url());
  assert.equal(u0.search, '', '地址里没有查询参数');
  const r0 = u0.hash.replace(/^#r=/, '');
  assert.equal(u0.hash, `#r=${core.encode(quiz, r)}`, '结果码只在 # 片段里，由计分结果生成');
  assert.deepEqual(Object.keys(core.decode(quiz, r0)!).sort(), ['order', 'primary', 'secondary', 'shares'], '结果码只还原名次和比例');
  const stored = await p.evaluate(() => localStorage.getItem('cq-last'));
  assert.equal(stored, JSON.stringify({ code: r0 }), '本机只存结果码');
  assert.deepEqual(await bars(p), r.order.map((k) => `${quiz.results[k].name}\n${r.shares[k]}%`));
  if (shots) await p.locator('.quiz-card').screenshot({ path: join(shots, `result-${s}.png`) });
  ok(`每题选 ${quiz.results[s].name} 那一项：结果 ${quiz.results[s].title}（${r.order.map((k) => `${quiz.results[k].name} ${r.shares[k]}%`).join('，')}），全程没有跳页；地址是 /#r=${r0}（没有查询参数，码只在片段里），本机也只存这个码`);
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
  assert.ok(await p.locator('[data-next]').isVisible(), '回看答过的题时显示 Next');
  ok('答到第 3 题后连按两次返回：回到第 1 题，之前选的选项还在（带勾），回看时显示 Next，第一题的返回按钮不可点');
  // 快速返回：点了选项马上按返回，等自动前进的时间过去也不会被拉回下一题
  await p.click('[data-next]');
  await p.locator('.cq-step', { hasText: `Question 2 of ${N}` }).waitFor();
  await p.evaluate(() => {
    (document.querySelector('[data-opt="3"]') as HTMLElement).click();
    (document.querySelector('[data-back]') as HTMLElement).click();
  });
  await p.waitForTimeout(500);
  assert.equal(await p.locator('.cq-step').innerText(), `Question 1 of ${N}`, '点选后马上返回，不能被旧的自动前进拉回第 2 题');
  // 同一题连点两次只前进一题
  await p.evaluate(() => {
    (document.querySelector('[data-opt="0"]') as HTMLElement).click();
    (document.querySelector('[data-opt="1"]') as HTMLElement).click();
  });
  await p.waitForTimeout(500);
  assert.equal(await p.locator('.cq-step').innerText(), `Question 2 of ${N}`, '同一题连点两次只前进一题');
  assert.equal(await p.locator('[data-opt="3"]').getAttribute('aria-checked'), 'true', '第 2 题快速返回前选的答案还在');
  ok('点了选项立刻按返回：停在上一题，过了自动前进的时间也不会被拉回；同一题连点两次只前进一题');
  await ctx.close();
}

// 2b. 没答的题不显示 Next（位置保留）；手机 390：点 Start 后整张题卡（含 Back / Next）在首屏内；翻 14 题卡片高度不变
{
  const { ctx, p } = await open('/', { width: 390, height: 844 });
  await p.click('[data-begin]');
  await p.locator('[data-q-title]').waitFor();
  await p.waitForTimeout(600); // 平滑滚动
  assert.ok(!(await p.locator('[data-next]').isVisible()), '没答的题不显示 Next');
  const next = await p.locator('[data-next]').boundingBox();
  const back = await p.locator('[data-back]').boundingBox();
  assert.ok(next && back && back.y >= 0 && back.y + back.height <= 844 && next.y + next.height <= 844, `首题的 Back / Next 要在 844 高的首屏内（Back 在 ${back?.y}）`);
  const heights: number[] = [];
  const nav: number[] = [];
  for (let i = 0; i < N; i++) {
    await p.locator('.cq-step', { hasText: `Question ${i + 1} of ${N}` }).waitFor();
    heights.push(Math.round((await p.locator('.quiz-card').boundingBox())!.height));
    nav.push(Math.round((await p.evaluate(() => document.querySelector('[data-back]')!.getBoundingClientRect().top + window.scrollY))));
    if (i < N - 1) await p.click('[data-opt="0"]');
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, `翻题时卡片高度要一样（亚像素取整差 1px 以内）：${heights.join(', ')}`);
  assert.ok(Math.max(...nav) - Math.min(...nav) <= 1, `翻题时 Back / Next 不移动（1px 以内）：${nav.join(', ')}`);
  ok(`手机 390：点 Start 后自动滚到题卡，首题 Back（距顶 ${Math.round(back!.y)}px）和 Next 都在首屏内；没答的题不显示 Next；14 题卡片高度都是 ${heights[0]}px，按钮不移动`);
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
  const code = core.encode(quiz, core.score(quiz, answers));
  const primary = core.score(quiz, answers).primary;
  assert.equal(link, `${base}/types/${primary}#r=${code}`);
  ok(`点「Share my result」：不支持系统分享时复制链接 ${link.replace(base, '')}，提示 Link copied`);
  // 下载结果卡：1200×630 PNG
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-download]')]);
  const png = readFileSync((await dl.path())!);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.match(dl.suggestedFilename(), new RegExp(`-${primary}\\.png$`));
  await p.locator('[data-msg]', { hasText: 'Downloading your result card' }).waitFor();
  ok(`下载结果卡 ${dl.suggestedFilename()}：PNG，1200 × 630`);
  await ctx.close();
  // 支持系统分享的浏览器（手机）：把链接、一句话和结果卡图片交给分享面板
  {
    // 同一台设备上自己的结果（本机记着这个码）才有分享按钮
    const s = await open('/', { share: 'record' });
    await s.p.evaluate((c) => localStorage.setItem('cq-last', JSON.stringify({ code: c })), code);
    await s.p.goto(`${base}/#r=${code}`, { waitUntil: 'networkidle' });
    await s.p.reload({ waitUntil: 'networkidle' }); // 只改 # 不会重新加载页面
    await s.p.click('[data-share]');
    await s.p.waitForFunction(() => (window as unknown as { shared?: unknown }).shared);
    const shared = await s.p.evaluate(() => (window as unknown as { shared: { url: string; text: string; files: [string, string, number][] } }).shared);
    assert.equal(shared.url, link);
    assert.match(shared.text, new RegExp(`^I got ${quiz.results[primary].name} \\(with an? ${quiz.results[core.score(quiz, answers).secondary].name} streak\\) on this 2-minute charisma quiz`));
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
  assert.equal(await other.p.locator('[data-retake]').innerText(), 'Take the quiz yourself');
  assert.equal(await other.p.locator('[data-share], [data-download]').count(), 0, '别人的结果上不放分享和下载');
  const canonical = await other.p.locator('link[rel=canonical]').getAttribute('href');
  assert.ok(canonical && !canonical.includes('?'), `规范链接要是干净地址：${canonical}`);
  const og = await other.p.locator('meta[property="og:image"]').getAttribute('content');
  assert.match(og || '', new RegExp(`og-${primary}\\.`), '分享链接预览用这个原型的分享图');
  ok(`分享链接在新浏览器打开：同一结果、同样的四条比例，标成 A shared result，主按钮是 Take the quiz yourself（没有分享、下载）；规范链接 ${canonical}，预览图是 ${primary} 的分享图`);
  await other.p.click('[data-retake]');
  await other.p.locator('[data-q-title]').waitFor();
  assert.equal(new URL(other.p.url()).hash, '', '重新测时地址栏去掉 #r=');
  ok('在分享链接上点 Take the quiz yourself：原地开始答题，地址栏去掉 #r=');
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
  for (const [label, path] of [['乱写的码', '/#r=zzzzzz'], ['这套题拿不到的 100/0/0/0', `/types/warm#r=${quiz.version}0`], ['各项都在范围内、但没有一套答案能得到的 76/22/2/0', '/#r=24tbk']] as const) {
    const t = await open(path);
    assert.ok(await t.p.locator('[data-start]').isVisible(), `${label}：留在开始页`);
    assert.match(await t.p.locator('[data-msg]').innerText(), /isn’t valid/, `${label}：提示链接无效`);
    assert.equal(new URL(t.p.url()).hash, '');
    await t.ctx.close();
  }
  ok('打开乱写的结果码 #r=zzzzzz、这套题不可能出现的 Warm 100/0/0/0、或各项都在范围内却没有一套答案能得到的 76/22/2/0：留在开始页，提示链接无效、去测一下，地址栏去掉 #r=');
  {
    const warm = core.encode(quiz, core.score(quiz, pick('warm')));
    const t = await open(`/types/authority#r=${warm}`);
    assert.ok(await t.p.locator('[data-start]').isVisible(), '原型路径和码里的主类型不符：按原型页正常显示');
    assert.equal(await t.p.locator('[data-msg]').innerText(), '');
    assert.equal(new URL(t.p.url()).pathname + new URL(t.p.url()).hash, '/types/authority');
    ok('在 Authority 页上打开 Warm 的结果码：忽略这个码，照常显示 Authority 原型页（开始页），地址栏去掉 #r=');
    await t.ctx.close();
  }
  {
    // 同一标签页已经在 /types/authority，再打开同一路径的分享链接：只有 # 后面变了，不刷新也要显示结果；换成坏码要提示无效；普通锚点照常
    const auth = core.encode(quiz, core.score(quiz, pick('authority')));
    const t = await open('/types/authority');
    await t.p.evaluate(() => ((window as unknown as { __samePage: boolean }).__samePage = true));
    const anchorId = await t.p.evaluate(() => document.querySelector('main h2[id]')?.id ?? '');
    assert.ok(anchorId, '原型页正文要有带 id 的小标题，用来查普通锚点');
    await t.p.goto(`${base}/types/authority#${anchorId}`);
    assert.ok(await t.p.locator('[data-start]').isVisible(), '普通锚点不影响测验');
    assert.equal(new URL(t.p.url()).hash, `#${anchorId}`, '普通锚点留在地址栏');
    await t.p.goto(`${base}/types/authority#r=${auth}`);
    await t.p.locator('[data-result]').waitFor({ state: 'visible' });
    assert.equal(await resultTitle(t.p), 'Authority charisma');
    assert.ok(await t.p.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage), '没有刷新页面');
    await t.p.goto(`${base}/types/authority#r=zzzzzz`);
    await t.p.locator('[data-start]').waitFor({ state: 'visible' });
    await t.p.waitForFunction(() => /isn’t valid/.test(document.querySelector('[data-msg]')?.textContent ?? ''));
    assert.equal(new URL(t.p.url()).hash, '');
    await t.p.goto(`${base}/types/authority#r=${auth}`);
    await t.p.locator('[data-result]').waitFor({ state: 'visible' });
    await t.p.goto(`${base}/types/authority#r=24tbk`);
    await t.p.locator('[data-start]').waitFor({ state: 'visible' });
    await t.p.waitForFunction(() => /isn’t valid/.test(document.querySelector('[data-msg]')?.textContent ?? ''));
    assert.ok(await t.p.evaluate(() => (window as unknown as { __samePage?: boolean }).__samePage), '全程没有刷新页面');
    ok(`同一标签页已在 /types/authority，再打开 /types/authority#r=${auth}：不刷新就显示 Authority 结果；换成乱写的码或不可达的 76/22/2/0，回到开始页并提示链接无效；页内锚点 #${anchorId} 照常`);
    await t.ctx.close();
  }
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
  assert.equal(await p.locator('.cq-more').count(), 0, '已经在 Warm 页上，不再放「More on Warm charisma」');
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

// 7. 结果的首屏：手机 390×844 和桌面 1280×800，自己的结果和别人分享的结果，类型、四项数字和主要操作都在第一屏；桌面按钮不折行
for (const [w, h] of [[390, 844], [1280, 800]] as const) {
  for (const own of [true, false]) {
    const answers = pick('authority').map((a, i) => (i < 4 ? pick('spark')[i] : a));
    const code = core.encode(quiz, core.score(quiz, answers));
    const { ctx, p } = await open('/', { width: w, height: h });
    if (own) await answerByClick(p, answers);
    else await p.goto(`${base}/types/authority#r=${code}`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(600);
    const boxes = await p.evaluate(() =>
      [...document.querySelectorAll('[data-r-title], .cq-row-val, .cq-actions .btn')].map((e) => {
        const r = e.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), text: (e as HTMLElement).innerText };
      })
    );
    const outside = boxes.filter((b) => b.top < 0 || b.bottom > h);
    assert.deepEqual(outside, [], `${w}×${h} ${own ? '自己的结果' : '分享的结果'}：这些不在首屏`);
    const btns = boxes.slice(-(own ? 2 : 1));
    assert.ok(btns.every((b) => b.h >= 44), '按钮高至少 44');
    if (own) assert.equal(btns[0].top, btns[1].top, `${w} 宽：分享和下载在同一行`);
    ok(`${w}×${h} ${own ? '自己答完' : '打开别人的分享链接'}：类型、四项比例和 ${btns.map((b) => `「${b.text}」`).join('')} 都在首屏（按钮底边 ${btns[btns.length - 1].bottom}px）`);
    await ctx.close();
  }
}

// 8. 结果页的键盘顺序：从结果标题往前、往后按 Tab，焦点都不会落到被收起的介绍区（面包屑、类型链接）或其他看不见的元素上
for (const [label, w, path, own] of [['1280 首页自己的结果', 1280, '/', true], ['390 原型页上别人分享的结果', 390, '', false]] as const) {
  const answers = pick('authority').map((a, i) => (i < 4 ? pick('spark')[i] : a));
  const code = core.encode(quiz, core.score(quiz, answers));
  const { ctx, p } = await open(own ? path : `/types/authority#r=${code}`, { width: w, height: w === 390 ? 844 : 800 });
  if (own) await answerByClick(p, answers);
  const where = () =>
    p.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body) return { ok: true, what: 'body' };
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      const hidden = r.width < 2 || r.height < 2 || s.visibility === 'hidden' || !!e.closest('.hero.is-result .hero-copy');
      return { ok: !hidden, what: `${e.tagName.toLowerCase()} ${(e.textContent || '').trim().slice(0, 30)}` };
    });
  const seen: string[] = [];
  for (const key of ['Shift+Tab', 'Tab'] as const) {
    await p.locator('[data-r-title]').focus();
    for (let i = 0; i < 12; i++) {
      await p.keyboard.press(key);
      const f = await where();
      assert.ok(f.ok, `${label}：按 ${key} 第 ${i + 1} 次落到了看不见的「${f.what}」`);
      seen.push(f.what);
    }
  }
  assert.equal(await p.locator('#page-title').count(), 1, '给读屏的页面标题还在');
  ok(`${label}：从结果标题往前、往后各按 12 次 Tab，焦点都在看得见的元素上（被收起的面包屑和类型链接不在 Tab 顺序里，H1 仍留给读屏）`);
  await ctx.close();
}

const leaked = requests.filter((u) => /[?&]r=|#/.test(u));
assert.deepEqual(leaked, [], '浏览器发给站点的请求里不该出现结果码');
ok(`全程浏览器向本地站发了 ${requests.length} 个请求，没有一个带结果码（# 后面的部分不会发给服务器）`);

await browser.close();
console.log(steps.join('\n'));
console.log(errors.length ? `\n报错：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length ? 1 : 0);
