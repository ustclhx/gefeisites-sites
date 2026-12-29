// 交互自测：按访客的用法在本地站上点一遍，每组一个新的浏览器档案，几组同时跑。计时用可快进的时钟，另有一轮 30 秒按真实时间走。
// 用法：node sites/charades-generator/dev/interact-check.ts [本地地址，默认 http://localhost:5451] [--pdf <存样本的目录>]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { localBase, localChrome, stayLocal } from './local.ts';
import { brand } from '../build/build.ts';
import { loadCore, loadWords, pack } from '../build/load.ts';

const base = localBase(process.argv.find((a) => a.startsWith('http')));
const pi = process.argv.indexOf('--pdf');
const pdfDir = pi > 0 ? process.argv[pi + 1] : mkdtempSync(join(tmpdir(), 'charades-pdf-'));
const entries = loadWords();
const byWord = new Map(entries.map((e) => [e.word, e]));
const core = loadCore();
const packed = pack(entries, core);
const browser = await localChrome();
const errors: string[] = [];
const lines: string[] = [];

type Opts = { w?: number; h?: number; touch?: boolean; clock?: boolean; path?: string; coarse?: boolean };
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
  // coarse：主输入设备是不是触屏，由检查脚本随时改（window.coarse），其他媒体条件照旧
  if (o.coarse !== undefined) await ctx.addInitScript((v) => {
    const w = window as unknown as { coarse: boolean }, real = window.matchMedia.bind(window);
    w.coarse = v;
    window.matchMedia = (q) => (q === '(pointer: coarse)' ? ({ get matches() { return w.coarse; } } as MediaQueryList) : real(q));
  }, o.coarse);
  stayLocal(ctx, (t) => errors.push(t));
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
    for (let i = 0; i < 25; i++) { const e = byWord.get(await word(p))!; assert.ok(e.picture && e.audiences.includes('kids')); assert.equal((await p.locator('[data-figure]').textContent()), e.emoji); await act(p, 'word'); }
    await set(p, 'aud', 'adults');
    assert.equal(await p.locator('[data-pic]').isChecked(), false);
    await set(p, 'aud', 'family'); await p.click('.switch'); await p.click('.switch');
    assert.equal(await p.locator('[data-f=aud]').inputValue(), 'family', '关掉后回到原来的人群');
    await set(p, 'theme', 'movies'); await p.click('.switch');
    assert.deepEqual([await p.locator('[data-f=theme]').inputValue(), byWord.get(await word(p))!.picture], ['', true], '电影没有图，打开时换成全部主题');
    await set(p, 'theme', 'disney');
    assert.deepEqual([await p.locator('[data-pic]').isChecked(), byWord.get(await word(p))!.themes.includes('disney')], [false, true]);
    // 开着的时候刷新、或去别的页面再回来，关掉后仍回到原来的人群
    await set(p, 'theme', '');
    for (const [aud, leave] of [['adults', false], ['', true]] as const) {
      await set(p, 'aud', aud); await p.click('.switch');
      if (leave) await p.goto(`${base}/kids-charades`, { waitUntil: 'networkidle' });
      await (leave ? p.goto(base, { waitUntil: 'networkidle' }) : p.reload({ waitUntil: 'networkidle' }));
      assert.deepEqual([await p.locator('[data-pic]').isChecked(), await p.locator('[data-f=aud]').inputValue()], [true, 'kids']);
      await p.click('.switch');
      assert.equal(await p.locator('[data-f=aud]').inputValue(), aud, leave ? '离页返回后关掉' : '刷新后关掉');
    }
    return '连抽 25 个，都是图标一看就懂的儿童词，大图和词一致；改选 Adults 或 Disney 时自动关掉，自己关掉时回到原来的人群，中间刷新或离页返回也一样';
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
      assert.match(await p.locator('[data-recap]').innerText(), /This round[\s\S]*Got it[\s\S]*Passed/);
      assert.ok((await p.locator('[data-meta]').innerText()).endsWith(`Last word: ${w}.`), '正在演的词要留下');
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
    assert.equal(await p.locator('[data-meta]').innerText(), '<b>Couch: 2 \u00b7 Team 2: 1');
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
    // 贴在额头上时屏幕左半边在玩的人右手下面：右手 = Got it
    const RIGHT_HAND = 210, LEFT_HAND = 640;
    const x = async (c: string) => (await p.locator(c).boundingBox())!.x;
    assert.ok(await x('.hu-got') < await x('.hu-pass'), 'Got it 的色条在屏幕左边');
    const tap = async (at: number) => { await p.touchscreen.tap(at, 220); };
    const got: string[] = [], passed: string[] = [];
    for (let i = 0; i < 40; i++) {
      const w = await huWord(p);
      assert.ok(await p.evaluate(() => { const a = document.querySelector('.hu-word')!, b = a.parentElement!; return a.scrollWidth <= b.clientWidth && a.scrollHeight <= b.clientHeight; }), `放不下：${w}`);
      await p.clock.runFor(700);
      const right = i % 3 !== 0;
      (right ? got : passed).push(w);
      await tap(right ? RIGHT_HAND : LEFT_HAND);
      assert.equal(await p.locator('[data-hu-flash]').innerText(), right ? 'Got it!' : 'Pass');
      const next = await huWord(p);
      assert.notEqual(next, w);
      if (i === 0) { await p.clock.runFor(300); await tap(RIGHT_HAND); assert.equal(await huWord(p), next, '600 毫秒内再点不算'); }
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
    assert.equal(await p.locator('.hu-title').innerText(), `You got ${got.length} words!`);
    assert.equal(await p.locator('.hu .hu-help').innerText(), `Last word: ${w}.`);
    assert.equal(await p.locator('.hu-side:visible').count(), 0, '结果页没有两侧色条');
    // 名单长：能滚到最后一项，再玩按钮一直在屏幕里
    await p.locator('.hu .recap li').last().scrollIntoViewIfNeeded();
    for (const el of ['.hu .recap > div:last-child li:last-child', '[data-act=hu-again]']) { const b = (await p.locator(el).boundingBox())!; assert.ok(b.y >= 0 && b.y + b.height <= 390, `${el} 在屏幕外`); }
    await p.click('[data-hu-exit]');
    await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    // 浏览器返回
    await p.click('[data-open-hu]'); await p.goBack();
    await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    assert.equal(new URL(p.url()).pathname, '/');
    return `390×844 提示横过来，844×390 连点 40 个词都放得下，右手（屏幕左半边）Got it、左手 Pass 都对，600 毫秒内连点和长按不算，中途竖屏会停表，到点列出 ${got.length} 个答对、${passed.length} 个跳过；Exit 和浏览器返回都能退出`;
  }],
  ['Heads Up 不动记分板', async () => {
    const p = await open({ w: 844, h: 390, touch: true });
    await p.click('[data-len="30"]');
    await act(p, 'start'); await act(p, 'got');
    const w = await word(p);
    await p.clock.runFor(7000);
    await p.click('[data-open-hu]'); // 计时中直接打开：记分板先暂停
    const at = await clock(p);
    await p.click('.hu [data-len="90"]'); await act(p, 'hu-start'); await p.clock.runFor(3400);
    await p.touchscreen.tap(210, 220); await p.clock.runFor(5000);
    assert.notEqual(await huWord(p), w);
    // 玩到一半刷新，记分板那一轮也还在
    await p.reload({ waitUntil: 'networkidle' });
    for (const again of [false, true]) {
      if (again) { await p.click('[data-open-hu]'); await act(p, 'hu-start'); await p.clock.runFor(4000); await p.click('[data-hu-exit]'); await p.locator('[data-hu]').waitFor({ state: 'hidden' }); }
      assert.deepEqual([await word(p), await clock(p), await score(p, 0)], ['Paused', at, '1']);
    }
    await act(p, 'resume');
    assert.deepEqual([await word(p), await clock(p)], [w, at], '继续后还是原来的词和时间');
    await p.clock.runFor(31_000);
    assert.match(await p.locator('[data-meta]').innerText(), /got 1 word\./);
    return `30 秒一轮剩 ${at} 秒时进 Heads Up 选 90 秒玩一会儿，退出和刷新后记分板的词、剩余时间、得分都没变`;
  }],
  ['Heads Up 抽完的词不悄悄放回', async () => {
    const p = await open({ w: 844, h: 390, touch: true });
    await set(p, 'theme', 'sports'); await set(p, 'aud', 'kids'); await set(p, 'level', 'funny');
    while (!/every word/.test(await word(p))) await act(p, 'word');
    await p.click('[data-open-hu]');
    assert.equal(await p.locator('.hu-title').innerText(), "That's every word!");
    await p.click('[data-hu-exit]'); await p.locator('[data-hu]').waitFor({ state: 'hidden' });
    assert.match(await word(p), /every word/, '只是打开再退出，词还是用完的');
    await p.click('[data-open-hu]');
    assert.equal(await p.locator('[data-act=hu-start]').innerText(), 'Shuffle and start');
    await act(p, 'hu-start'); await p.clock.runFor(3400);
    assert.ok(byWord.has(await huWord(p)));
    return '词用完时打开 Heads Up 会说明，点 Shuffle and start 才重新洗牌，直接退出则保持用完';
  }],
  ['计时边界', async () => {
    // 记分板最后一秒暂停：剩多少就是多少，继续后按剩下的走完
    const p = await open();
    await p.click('[data-len="30"]'); await act(p, 'start');
    await p.clock.runFor(29_600);
    await p.click('[data-pause]');
    const left = await p.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage['charades.game.home']).s.left as number; });
    assert.ok(left > 0 && left < 0.6, `剩 ${left}`);
    await act(p, 'resume'); await p.clock.runFor(700);
    assert.equal(await word(p), "Time's up!");
    await p.reload({ waitUntil: 'networkidle' });
    assert.equal(await word(p), "Time's up!", '同一页刷新还是这一局');
    // 还没开始就刷新：数字和选的时长一致
    for (const len of ['30', '90']) {
      const r = await open();
      await r.click(`[data-lens] [data-len="${len}"]`); await r.reload({ waitUntil: 'networkidle' });
      assert.deepEqual([await r.locator('[data-lens] [aria-checked=true]').getAttribute('data-len'), String(await clock(r))], [len, len]);
    }
    // 开场倒数时竖过来：不开表，横回去重新倒数
    const q = await open({ w: 844, h: 390, touch: true });
    const turn = async (width: number, height: number) => {
      const seen = q.evaluate(() => new Promise<void>((r) => matchMedia('(orientation: portrait)').addEventListener('change', () => r(), { once: true })));
      await q.setViewportSize({ width, height }); await seen;
    };
    await q.click('[data-open-hu]'); await act(q, 'hu-start');
    await q.clock.runFor(1000);
    await turn(390, 844);
    assert.equal((await log(q)).lock.at(-1), 'off', '竖过来放开常亮');
    await q.clock.runFor(20_000);
    assert.equal(await phase(q), 'count');
    await turn(844, 390);
    assert.equal((await log(q)).lock.at(-1), 'on');
    await q.clock.runFor(2500);
    assert.deepEqual([await phase(q), await q.locator('.hu-clock').innerText()], ['play', '60']);
    await turn(390, 844);
    assert.equal((await log(q)).lock.at(-1), 'off');
    await turn(844, 390);
    assert.equal((await log(q)).lock.at(-1), 'on');
    return `最后一秒暂停剩 ${left.toFixed(1)} 秒，继续后准时结束；选 30 或 90 秒后刷新，数字和所选一致；开场倒数时竖过来不开表，横回去重新数 3 秒；竖着时放开屏幕常亮`;
  }],
  ['遮词', async () => {
    const p = await open();
    await act(p, 'start');
    const w = await word(p);
    await p.click('[data-cover]');
    assert.equal(await word(p), 'Word hidden');
    await p.clock.runFor(3000);
    assert.deepEqual([await clock(p), await score(p, 0)], [57, '0']);
    await p.click('[data-pause]'); await act(p, 'resume');
    assert.equal(await word(p), 'Word hidden', '暂停再继续也不露');
    await p.click('[data-cover]'); assert.equal(await word(p), w);
    await p.click('[data-cover]'); await act(p, 'got');
    assert.ok(byWord.has(await word(p)) && await score(p, 0) === '1', '下一个词照常显示');
    // 开新局、只有一个词的组合重新洗牌又抽到它：都是新抽的，要显示
    await p.click('[data-cover]'); await p.click('[data-pause]'); await p.click('[data-end]'); await act(p, 'fresh');
    assert.ok(byWord.has(await word(p)), '新的一局不遮');
    const q = await open();
    await q.click('.switch'); await set(q, 'level', 'medium'); await set(q, 'theme', 'halloween');
    const only = core.pool(packed, { aud: 'kids', level: 'medium', theme: 'halloween', pic: true }).map((i) => packed[i][0]);
    assert.deepEqual([only.length, await word(q)], [1, only[0]], '这组筛选要正好一个词；词库变了就换一组');
    await q.click('[data-cover]'); assert.equal(await word(q), 'Word hidden');
    await act(q, 'word'); assert.match(await word(q), /every word/);
    await act(q, 'shuffle'); assert.equal(await word(q), only[0], '重新洗牌抽到同一个词也要显示');
    return '点 Hide word 盖住词，计时和比分照常；暂停再继续不会露出来，下一个词、新的一局、洗牌后又抽到同一个词都恢复显示';
  }],
  ['手机首屏', async () => {
    const out = [];
    for (const path of ['/', '/kids-charades']) {
      const p = await open({ w: 390, h: 844, touch: true, path });
      const bottom = async (c: string) => { const b = (await p.locator(c).boundingBox())!; return b.y + b.height; };
      for (const c of ['[data-end]', '[data-acts]', '[data-open-hu]', '[data-open-print]', '[data-cover]']) assert.ok(await bottom(c) <= 844, `${path} 的 ${c} 到 ${await bottom(c)}`);
      await p.setViewportSize({ width: 390, height: 664 });
      assert.ok(await bottom('[data-acts]') <= 664, `${path} 短屏主按钮到 ${await bottom('[data-acts]')}`);
      await p.setViewportSize({ width: 390, height: 844 });
      // 变色时按钮不动，数字离边框至少 8px（边框 10px）
      await p.click('[data-len="30"]'); await act(p, 'start');
      assert.equal(await p.locator('[data-end]').isVisible(), false, '计时中没有 End game');
      const at = async () => JSON.stringify(await p.locator('[data-acts] .btn').evaluateAll((b) => b.map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })));
      const before = await at();
      await p.clock.runFor(25_100);
      for (let s = 5; s >= 1; s--) {
        assert.equal(await clock(p), s);
        assert.equal(await at(), before);
        // 用字形的真实高度量，不用行高
        const gap = await p.evaluate(() => {
          const el = document.querySelector('[data-clock]')!, st = getComputedStyle(el), r = el.getBoundingClientRect(), g = document.createElement('canvas').getContext('2d')!;
          g.font = `${st.fontSize} Anton`;
          const m = g.measureText(el.textContent!), base = r.top + (r.height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
          return base - m.actualBoundingBoxAscent - (document.querySelector('[data-stage]')!.getBoundingClientRect().top + 10);
        });
        assert.ok(gap >= 8, `${path} 数字 ${s} 离边框 ${gap.toFixed(1)}px`);
        await p.clock.runFor(1000);
      }
      out.push(path);
    }
    return `${out.join('、')} 在 390×844 里两排按钮和 End game 都露全，390×664 里词和两颗主键同屏；最后 5 秒按钮不动，数字离边框至少 8px`;
  }],
  ['Heads Up 中途换输入设备', async () => {
    // 触屏打开后插上鼠标、鼠标打开后改用触屏：说明、色条、点按都按打开时那一种
    for (const coarse of [true, false]) {
      const p = await open({ w: 844, h: 390, touch: true, coarse });
      const swap = (v: boolean) => p.evaluate((x) => { (window as unknown as { coarse: boolean }).coarse = x; }, v);
      await p.click('[data-open-hu]');
      await swap(!coarse);
      assert.equal(/Right hand/.test(await p.locator('.hu-keys').innerText()), coarse, '说明');
      await act(p, 'hu-start');
      assert.equal(await p.locator('.hu-lift').count(), coarse ? 1 : 0, '倒数时的提示');
      await p.clock.runFor(3400);
      for (const side of ['got', 'pass']) {
        const b = (await p.locator(`.hu-${side}`).boundingBox())!;
        assert.equal(b.x < 422, (side === 'got') === coarse, `${side} 色条在哪边`);
        await p.clock.runFor(700);
        await p.touchscreen.tap(b.x + b.width / 2, 220);
        assert.equal(await p.locator('[data-hu-flash]').innerText(), side === 'got' ? 'Got it!' : 'Pass', '点色条就是色条上写的');
      }
      // 下一次打开才按新的来
      await p.click('[data-hu-exit]'); await p.locator('[data-hu]').waitFor({ state: 'hidden' });
      await p.click('[data-open-hu]');
      assert.equal(/Right hand/.test(await p.locator('.hu-keys').innerText()), !coarse);
    }
    return '打开后主输入设备变了，说明、两侧色条和点按判定仍是同一套；下次打开才换';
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
    // 首页结束一局 → 分类页直接能玩 → 回首页还是那一局
    const p = await open();
    await act(p, 'start'); await act(p, 'got'); await p.clock.runFor(61_000);
    assert.equal(await word(p), "Time's up!");
    for (const path of got) {
      await p.goto(base + path, { waitUntil: 'networkidle' });
      assert.ok(byWord.has(await word(p)), `${path}：${await word(p)}`);
      assert.deepEqual([await score(p, 0), await p.locator('[data-act=word]').count()], ['0', 1]);
    }
    await p.goto(base, { waitUntil: 'networkidle' });
    assert.deepEqual([await word(p), await score(p, 0)], ["Time's up!", '1']);
    return `${got.join('、')} 打开就是对应的词；首页停在 Time's up 时进分类页照样直接出词，回首页那一局还在`;
  }],
];
const results = await Promise.allSettled(groups.map(([, run]) => run()));
results.forEach((r, i) => lines.push(r.status === 'fulfilled' ? `✔ ${groups[i][0]}：${r.value}` : `✖ ${groups[i][0]}：${(r.reason as Error).message}\n${(r.reason as Error).stack?.split('\n').find((l) => l.includes('interact-check.ts')) ?? ''}`));
await browser.close();
console.log(lines.join('\n'));
console.log(errors.length ? `\n报错 ${errors.length} 条：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length || results.some((r) => r.status === 'rejected') ? 1 : 0);
