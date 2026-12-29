// 交互自测：按访客的用法在本地站上点一遍，每组一个新的浏览器档案，几组同时跑。计时用可快进的时钟，另有一轮 30 秒按真实时间走。
// 用法：node sites/charades-generator/dev/interact-check.ts [本地地址，默认 http://localhost:5451] [--pdf <存样本的目录>]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { shareFonts } from '../../../shared/checks/render-check.ts';
import { brand } from '../build/build.ts';
import { loadCore, loadWords, pack } from '../build/load.ts';

const base = (process.argv.find((a) => a.startsWith('http')) || 'http://localhost:5451').replace(/\/$/, '');
const pi = process.argv.indexOf('--pdf');
const pdfDir = pi > 0 ? process.argv[pi + 1] : mkdtempSync(join(tmpdir(), 'charades-pdf-'));
const entries = loadWords();
const byWord = new Map(entries.map((e) => [e.word, e]));
const core = loadCore();
const packed = pack(entries, core);
const browser = await chromium.launch({ channel: 'chrome' });
const errors: string[] = [];
const lines: string[] = [];

type Opts = { w?: number; h?: number; touch?: boolean; clock?: boolean; path?: string };
async function open(o: Opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.w ?? 1280, height: o.h ?? 800 }, hasTouch: !!o.touch, isMobile: !!o.touch, acceptDownloads: true });
  // 记下声音和屏幕常亮的调用，照常执行
  await ctx.addInitScript(() => {
    const w = window as unknown as { log: { ac: number; tones: number[]; lock: string[] } };
    w.log = { ac: 0, tones: [], lock: [] };
    const A = window.AudioContext;
    window.AudioContext = class extends A { constructor() { super(); w.log.ac++; } createOscillator() { const x = super.createOscillator(); const f = x.frequency, s = f.setValueAtTime.bind(f); f.setValueAtTime = (v: number, t: number) => { w.log.tones.push(v); return s(v, t); }; return x; } };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => { w.log.lock.push('on'); return Promise.resolve(Object.assign(new EventTarget(), { release: () => { w.log.lock.push('off'); return Promise.resolve(); } })); } } });
  });
  await shareFonts(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  if (o.clock !== false) await p.clock.install();
  await p.goto(base + (o.path ?? '/'), { waitUntil: 'networkidle' });
  // 冻住时钟，只由 runFor 拨：不冻的话真实时间也在走，电脑忙时「600 毫秒内」这类判断会碰巧过期
  if (o.clock !== false) await p.clock.pauseAt(await p.evaluate(() => Date.now()) + 10_000);
  return p;
}
const word = (p: Page) => p.locator('[data-word]').innerText();
const score = (p: Page, i: number) => p.locator(`[data-team="${i}"] [data-score]`).innerText();
const clock = async (p: Page) => Number(await p.locator('[data-clock]').innerText());
const act = (p: Page, a: string) => p.click(`[data-act="${a}"]`);
const log = (p: Page) => p.evaluate(() => (window as unknown as { log: { ac: number; tones: number[]; lock: string[] } }).log);
const phase = (p: Page) => p.locator('[data-hu]').getAttribute('data-phase');
const huWord = (p: Page) => p.locator('.hu-word').innerText();
const set = (p: Page, f: string, v: string) => p.selectOption(`[data-f="${f}"]`, v);

const groups: [string, () => Promise<string>][] = [
  ['出词和筛选', async () => {
    const p = await open();
    assert.ok(byWord.get(await word(p))!.audiences.includes('family'), '一打开就有词，而且是合家欢的');
    let n = 0;
    for (const [aud, level, theme] of [['kids', 'easy', 'animals'], ['teens', 'funny', 'movies'], ['adults', 'hard', 'jobs'], ['family', 'medium', 'christmas'], ['kids', '', 'disney'], ['', 'funny', ''], ['', '', 'halloween'], ['', '', 'sports'], ['kids', 'hard', 'actions'], ['', '', '']]) {
      await set(p, 'aud', aud); await set(p, 'level', level); await set(p, 'theme', theme);
      for (let i = 0; i < 6; i++) {
        const e = byWord.get(await word(p));
        assert.ok(e && (!aud || e.audiences.includes(aud as 'kids')) && (!level || e.levels.includes(level as 'easy')) && (!theme || e.themes.includes(theme as 'jobs')), `${aud}/${level}/${theme}：${await word(p)}`);
        n++; await act(p, 'word');
      }
    }
    return `10 种筛选组合各抽 6 次，${n} 个词全部符合条件`;
  }],
  ['不重复和抽完', async () => {
    const p = await open();
    await set(p, 'theme', 'sports'); await set(p, 'aud', 'kids'); await set(p, 'level', 'funny'); await act(p, 'word');
    const total = core.pool(packed, { aud: 'kids', level: 'funny', theme: 'sports', pic: false }).length;
    const expected = Number((await p.locator('[data-meta]').innerText()).match(/(\d+) words? left/)![1]) + 1; // 剩下的加眼前这个；换筛选时抽掉的已经算用过
    const seen = new Set<string>();
    let out = false;
    for (let i = 0; i <= total && !out; i++) { const w = await word(p); out = /every word/.test(w); if (!out) { assert.ok(!seen.has(w), `重复：${w}`); seen.add(w); await act(p, 'word'); } }
    assert.ok(out, '抽完要有提示');
    assert.equal(seen.size, expected, '页面写的剩余词数和实际抽到的一致');
    await act(p, 'shuffle');
    assert.ok(byWord.has(await word(p)));
    return `Kids + Funny + Sports 抽到底没有重复，出现「That's every word!」，点 Shuffle and keep going 继续出词`;
  }],
  ['儿童图标模式', async () => {
    const p = await open({ w: 390, h: 844, touch: true });
    await p.click('.switch');
    assert.equal(await p.locator('[data-f=aud]').inputValue(), 'kids');
    for (let i = 0; i < 25; i++) { const e = byWord.get(await word(p))!; assert.ok(e.emoji && e.audiences.includes('kids')); assert.equal((await p.locator('[data-figure]').textContent()), e.emoji); await act(p, 'word'); }
    await set(p, 'aud', 'adults');
    assert.equal(await p.locator('[data-pic]').isChecked(), false);
    return '连抽 25 个，都是带 emoji 的儿童词，大图和词一致；改选 Adults 时自动关掉';
  }],
  ['倒计时三档、暂停、重开、换队', async () => {
    const p = await open();
    assert.equal((await log(p)).ac, 0, '第一次点击之前不建声音');
    for (const len of [30, 60, 90]) {
      await p.click(`[data-lens] [data-len="${len}"]`);
      await act(p, 'start');
      assert.equal(await clock(p), len);
      assert.ok(await p.locator('[data-f=aud]').isDisabled());
      await act(p, 'got'); await act(p, 'pass');
      await p.clock.runFor(10_000);
      const at = await clock(p);
      assert.ok(Math.abs(at - (len - 10)) <= 1);
      const w = await word(p);
      await p.click('[data-pause]');
      await p.clock.runFor(20_000);
      assert.ok(Math.abs((await clock(p)) - at) <= 1, '暂停时不走');
      assert.equal(await word(p), 'Paused');
      await act(p, 'resume');
      assert.equal(await word(p), w, '继续后还是那个词');
      const before = (await log(p)).tones.filter((t) => t === 1050).length;
      await p.clock.runFor((at - 4) * 1000);
      assert.ok(await p.locator('.stage.is-hot').count(), '最后 5 秒变色');
      await p.clock.runFor(6000);
      assert.equal(await word(p), "Time's up!");
      const t = (await log(p)).tones;
      assert.equal(t.filter((x) => x === 1050).length - before, 5, '最后 5 秒每秒一声');
      assert.equal(t.at(-1), 196, '结束音');
      assert.match(await p.locator('[data-recap]').innerText(), /Got it[\s\S]*Passed/);
      await act(p, 'next');
      assert.match(await word(p), /you're up/);
      assert.ok(await p.locator(`[data-team="${len === 60 ? 0 : 1}"].is-up`).count(), '轮到另一队');
    }
    await act(p, 'start'); await act(p, 'got'); const s = await score(p, 1);
    await p.click('[data-pause]'); await act(p, 'restart');
    assert.equal(Number(await score(p, 1)), Number(s) - 1, '重开退回本轮的分');
    assert.equal(await clock(p), 90);
    const l = (await log(p)).lock;
    assert.ok(l.includes('on') && l.includes('off'));
    return '30 / 60 / 90 秒都走完：暂停不走、词藏起来，继续是原来的词，最后 5 秒变色加 5 声提示、到点有结束音，换队正确，重开退回本轮得分；计时中请求屏幕常亮，停下就放开';
  }],
  ['真实时间 30 秒', async () => {
    const p = await open({ clock: false });
    await p.click('[data-lens] [data-len="30"]');
    const t = Date.now();
    await act(p, 'start');
    await p.waitForFunction(() => document.querySelector('[data-word]')!.textContent === "Time's up!", null, { timeout: 40_000, polling: 50 });
    const s = (Date.now() - t) / 1000;
    assert.ok(Math.abs(s - 30) < 0.6, `${s}`);
    return `按真实时间走了 ${s.toFixed(1)} 秒`;
  }],
  ['计分和刷新恢复', async () => {
    const p = await open();
    const name = p.locator('[data-team="0"] [data-name]');
    await name.fill('<b>Couch'); await name.press('Enter');
    await act(p, 'start'); await act(p, 'got'); await act(p, 'got'); await act(p, 'pass');
    await p.click('[data-team="1"] [data-adj="1"]'); await p.click('[data-team="1"] [data-adj="1"]'); await p.click('[data-team="1"] [data-adj="-1"]');
    await p.clock.runFor(12_000);
    const at = await clock(p);
    await p.reload({ waitUntil: 'networkidle' });
    assert.deepEqual([await name.inputValue(), await score(p, 0), await score(p, 1), await word(p)], ['<b>Couch', '2', '1', 'Paused']);
    assert.ok(Math.abs((await clock(p)) - at) <= 1);
    await act(p, 'resume');
    assert.ok(byWord.has(await word(p)));
    await p.click('[data-pause]');
    await p.click('[data-end]');
    assert.equal(await word(p), '<b>Couch wins!');
    await act(p, 'fresh');
    assert.deepEqual([await score(p, 0), await score(p, 1), await name.inputValue()], ['0', '0', '<b>Couch']);
    return '改队名、答对加分、手动加减、刷新后比分队名剩余时间都在（回来是暂停）；End game 显示赢家，New game 清零并保留队名';
  }],
  ['静音', async () => {
    const p = await open();
    await act(p, 'word');
    assert.equal((await log(p)).ac, 1);
    await act(p, 'start'); await act(p, 'got');
    const a = (await log(p)).tones; assert.ok(a.includes(660) && a.includes(990), '答对音');
    await act(p, 'pass'); assert.ok((await log(p)).tones.includes(330), '跳过音');
    await p.click('[data-mute]');
    const n = (await log(p)).tones.length;
    await act(p, 'got'); await act(p, 'pass');
    assert.equal((await log(p)).tones.length, n);
    await p.reload({ waitUntil: 'networkidle' });
    assert.equal(await p.locator('[data-mute]').innerText(), 'Sound off');
    await act(p, 'resume'); await act(p, 'got');
    assert.equal((await log(p)).tones.length, 0);
    return '第一次点击后才建声音；答对、跳过是两种音；关掉后不响，刷新后仍是关';
  }],
  ['Heads Up 手机', async () => {
    const p = await open({ w: 390, h: 844, touch: true });
    await p.click('[data-open-hu]');
    assert.ok(await p.locator('[data-hu-turn]').isVisible(), '竖屏提示横过来');
    await p.setViewportSize({ width: 844, height: 390 });
    assert.ok(!(await p.locator('[data-hu-turn]').isVisible()));
    assert.ok(!(await p.locator('.hu .ad').count()));
    await act(p, 'hu-start');
    await p.clock.runFor(3400);
    assert.equal(await phase(p), 'play');
    const tap = async (x: number) => { await p.touchscreen.tap(x, 220); };
    const got: string[] = [], passed: string[] = [];
    for (let i = 0; i < 40; i++) {
      const w = await huWord(p);
      assert.ok(await p.evaluate(() => { const a = document.querySelector('.hu-word')!, b = a.parentElement!; return a.scrollWidth <= b.clientWidth && a.scrollHeight <= b.clientHeight; }), `放不下：${w}`);
      await p.clock.runFor(700);
      const right = i % 3 !== 0;
      (right ? got : passed).push(w);
      await tap(right ? 640 : 210);
      assert.equal(await p.locator('[data-hu-flash]').innerText(), right ? 'Got it!' : 'Pass');
      const next = await huWord(p);
      assert.notEqual(next, w);
      if (i === 0) { await p.clock.runFor(300); await tap(640); assert.equal(await huWord(p), next, '600 毫秒内再点不算'); }
    }
    // 长按不算
    await p.clock.runFor(700);
    const w = await huWord(p);
    await p.mouse.move(640, 220); await p.mouse.down(); await p.clock.runFor(900); await p.mouse.up();
    assert.equal(await huWord(p), w, '长按不算');
    // 中途竖过来：停表
    // 等页面收到「转屏」再拨表：提示的显隐比停表、续表早几毫秒
    const turn = async (width: number, height: number) => {
      const seen = p.evaluate(() => new Promise<void>((r) => matchMedia('(orientation: portrait)').addEventListener('change', () => r(), { once: true })));
      await p.setViewportSize({ width, height });
      await seen;
    };
    await turn(390, 844);
    await p.clock.runFor(90_000);
    assert.equal(await phase(p), 'play');
    await turn(844, 390);
    await p.clock.runFor(61_000);
    assert.equal(await phase(p), 'done');
    const lists = await p.locator('.hu .recap > div').evaluateAll((d) => d.map((x) => [...x.querySelectorAll('li')].map((l) => l.textContent)));
    assert.deepEqual(lists, [got, passed]);
    await p.click('[data-hu-exit]');
    await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    // 浏览器返回
    await p.click('[data-open-hu]'); await p.goBack();
    await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    assert.equal(new URL(p.url()).pathname, '/');
    return `390×844 提示横过来，844×390 连点 40 个词都放得下，左半屏 Pass、右半屏 Got It 都对，600 毫秒内连点和长按不算，中途竖屏会停表，到点列出 ${got.length} 个答对、${passed.length} 个跳过；Exit 和浏览器返回都能退出`;
  }],
  ['Heads Up 桌面', async () => {
    const p = await open();
    await p.click('[data-open-hu]');
    assert.ok(await p.evaluate(() => !!document.fullscreenElement), '进入全屏');
    await act(p, 'hu-start'); await p.clock.runFor(4100);
    const a = await huWord(p); await p.keyboard.press('ArrowRight'); const b = await huWord(p);
    assert.notEqual(a, b);
    await p.clock.runFor(700); await p.keyboard.press('ArrowLeft'); assert.notEqual(await huWord(p), b);
    await p.keyboard.press('Escape');
    await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    assert.ok(await p.evaluate(() => !document.fullscreenElement && !document.querySelector('header')!.inert));
    assert.ok(byWord.has(await word(p)));
    return '桌面进全屏，方向键左右代替点按，Esc 退出，页面恢复正常';
  }],
  ...(['letter', 'a4'] as const).map((paper): [string, () => Promise<string>] => [`PDF ${paper}`, async () => {
    const p = await open({ clock: false });
    const [aud, theme, n] = paper === 'letter' ? ['kids', 'animals', 48] : ['', 'movies', 72];
    await set(p, 'aud', aud as string); await set(p, 'theme', theme as string);
    const tones = (await log(p)).ac; assert.ok(tones >= 0);
    await p.click('[data-open-print]');
    await p.locator(`[name=cg-n][value="${n}"]`).check({ force: true });
    await p.locator(`[name=cg-paper][value="${paper}"]`).check({ force: true });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-pdf]')]);
    const file = join(pdfDir, `sample-${dl.suggestedFilename()}`);
    await dl.saveAs(file);
    const pages = JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', join(import.meta.dirname, 'pdf-text.js'), file], { encoding: 'utf8' })) as { w: number; h: number; cards: string[] }[];
    assert.equal(pages.length, Number(n) / 12);
    for (const x of pages) assert.deepEqual([Math.round(x.w), Math.round(x.h)], paper === 'letter' ? [612, 792] : [595, 842]);
    // 每个格子里的文字是「主题 词 站名」，逐张对照词库
    const label = `${(theme as string)[0].toUpperCase()}${(theme as string).slice(1)}`;
    const cards = pages.flatMap((x) => x.cards);
    assert.equal(cards.length, n);
    const found = new Set<string>();
    for (const c of cards) {
      assert.ok(c.startsWith(label) && c.endsWith(brand().name), `格子里的字不对：${c}`);
      const e = byWord.get(c.slice(label.length, -brand().name.length).trim()); // PDFKit 有时不在两行之间补空格
      assert.ok(e && e.themes.includes(theme as 'movies') && (!aud || e.audiences.includes(aud as 'kids')), c);
      found.add(e.word);
    }
    assert.equal(found.size, n, '没有重复');
    return `${n} 张 ${pages.length} 页，纸张 ${Math.round(pages[0].w)}×${Math.round(pages[0].h)} pt；macOS 自带的 PDFKit 读出 ${found.size} 个词，全部符合筛选、没有重复`;
  }]),
  ['分类页', async () => {
    const got = [];
    for (const [path, aud, theme] of [['/kids-charades', 'kids', ''], ['/movie-charades', 'family', 'movies'], ['/christmas-charades', 'family', 'christmas']]) {
      const p = await open({ path });
      assert.deepEqual([await p.locator('[data-f=aud]').inputValue(), await p.locator('[data-f=theme]').inputValue()], [aud, theme]);
      await set(p, 'level', 'hard'); await p.reload({ waitUntil: 'networkidle' });
      assert.equal(await p.locator('[data-f=level]').inputValue(), 'hard', '在这页改过的筛选，刷新后还在');
      got.push(path);
    }
    return `${got.join('、')} 打开就是对应的词`;
  }],
];
const results = await Promise.allSettled(groups.map(([, run]) => run()));
results.forEach((r, i) => lines.push(r.status === 'fulfilled' ? `✔ ${groups[i][0]}：${r.value}` : `✖ ${groups[i][0]}：${(r.reason as Error).message}\n${(r.reason as Error).stack?.split('\n').find((l) => l.includes('interact-check.ts')) ?? ''}`));
await browser.close();
console.log(lines.join('\n'));
console.log(errors.length ? `\n报错 ${errors.length} 条：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length || results.some((r) => r.status === 'rejected') ? 1 : 0);
