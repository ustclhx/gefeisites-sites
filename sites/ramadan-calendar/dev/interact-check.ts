// 交互自测：按访客的用法点一遍本地站（时区默认城市、倒计时、搜索、快捷按钮、换方法 / 晡礼 / 12-24 小时、分享链接、下载 .ics、城市页换城市跳转）。
// 用法：node sites/ramadan-calendar/dev/interact-check.ts [本地地址，默认 http://localhost:5330]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:5330';
const browser = await chromium.launch({ channel: 'chrome' });
const errors: string[] = [];
const steps: string[] = [];
const ok = (s: string) => steps.push(`✔ ${s}`);

async function open(tz: string, path = '/', prefs?: Record<string, string>) {
  const ctx = await browser.newContext({ timezoneId: tz, acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  if (prefs) await ctx.addInitScript((v) => localStorage.setItem('rt-prefs', v), JSON.stringify(prefs));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${tz} ${path}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${tz} ${path}: ${m.text()}`));
  await p.goto(base + path, { waitUntil: 'networkidle' });
  return { ctx, p };
}
const cell = (p: import('playwright').Page, row: number, col: number) => p.locator(`[data-table] tbody tr:nth-child(${row}) > *:nth-child(${col})`).innerText();

// 1. 访客时区是伦敦：首页默认显示伦敦，不弹定位
{
  const { ctx, p } = await open('Europe/London');
  assert.equal(await p.locator('#rt-city').inputValue(), 'London, UK');
  assert.equal(new URL(p.url()).search, '', '只按时区猜的城市、没改设置：地址栏保持干净');
  assert.match(await p.locator('[data-city-note]').innerText(), /time zone/);
  assert.equal(await cell(p, 1, 3), '5:34 AM');
  ok('伦敦时区的访客打开首页，默认伦敦（MWL），第 1 天封斋结束 5:34 AM');
  await ctx.close();
}
// 2. 纽约时区；搜索 Lahore 选中；换方法、晡礼、24 小时；下载 .ics
{
  const { ctx, p } = await open('America/New_York');
  assert.match(await p.locator('#rt-city').inputValue(), /^New York/);
  const cd = await p.locator('[data-cd-days]').innerText();
  // 倒计时到纽约第 1 天 Fajr（2027-02-08 5:42 AM EST = 10:42 UTC），不是当地午夜
  const left = (Date.UTC(2027, 1, 8, 10, 42) - Date.now()) / 1000;
  const shown = Number(cd) * 86400 + Number(await p.locator('[data-cd-hours]').innerText()) * 3600 + Number(await p.locator('[data-cd-mins]').innerText()) * 60;
  assert.ok(Math.abs(shown - left) < 120, `倒计时 ${shown}s，应为 ${Math.round(left)}s`);
  assert.equal(await p.locator('[data-cd-label]').innerText(), 'until the first fast begins at Fajr in New York (5:42 AM, Mon, Feb 8)');
  assert.equal(await p.locator('[data-tz-label]').innerText(), 'Times shown in New York local time (EST)');
  ok(`纽约时区默认纽约，倒计时到第 1 天 Fajr（5:42 AM）还剩 ${cd} 天，时区写 New York local time (EST)`);
  await p.locator('#rt-city').fill('laho');
  await p.locator('#rt-city-list [role=option]').first().waitFor();
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#rt-city').inputValue(), 'Lahore, Pakistan');
  assert.equal(await p.locator('[data-method]').inputValue(), 'karachi');
  assert.match(p.url(), /\?city=lahore/);
  ok('输入 "laho" 回车选中 Lahore：方法自动换成 Karachi、晡礼 Hanafi，地址栏带 ?city=lahore');
  const asrHanafi = await cell(p, 1, 8);
  await p.locator('label:has(input[data-asr][value=shafi])').click();
  const asrStd = await cell(p, 1, 8);
  assert.notEqual(asrHanafi, asrStd);
  ok(`切换晡礼：Hanafi ${asrHanafi} → Standard ${asrStd}`);
  await p.locator('[data-method]').selectOption('mwl');
  await p.locator('label:has(input[data-clock][value="24"])').click();
  assert.match(await cell(p, 1, 3), /^\d\d:\d\d$/);
  const lahoreFajr = await cell(p, 1, 3);
  assert.match(await p.locator('[data-cd-label]').innerText(), new RegExp(`Fajr in Lahore \\(${lahoreFajr}, Mon, Feb 8\\)$`));
  ok(`换 MWL、24 小时制：第 1 天封斋结束 ${lahoreFajr}，倒计时跟着换成 Lahore 的 Fajr`);
  const shareUrl = p.url();
  assert.equal(new URL(shareUrl).search, '?city=lahore&method=mwl&asr=shafi&clock=24');
  // 收到链接的人：别的时区、没有任何保存的偏好，打开后是同一张表
  {
    const other = await open('Australia/Sydney', new URL(shareUrl).pathname + new URL(shareUrl).search);
    assert.equal(await other.p.locator('#rt-city').inputValue(), 'Lahore, Pakistan');
    assert.equal(await other.p.locator('[data-method]').inputValue(), 'mwl');
    assert.ok(await other.p.locator('input[data-asr][value=shafi]').isChecked());
    assert.ok(await other.p.locator('input[data-clock][value="24"]').isChecked());
    assert.equal(await cell(other.p, 1, 3), lahoreFajr);
    assert.equal(await cell(other.p, 1, 8), await cell(p, 1, 8));
    await other.ctx.close();
  }
  ok(`分享链接 ${new URL(shareUrl).search} 在另一台设备（悉尼时区、无偏好）打开：Lahore、MWL、Standard、24h，时刻一致`);
  await p.locator('#rt-city').fill('zzzz');
  assert.match(await p.locator('#rt-city-list').innerText(), /No city matches/);
  await p.keyboard.press('Escape');
  ok('搜不到的城市给出提示');
  await p.locator('[data-pick=sydney]').click();
  assert.equal(await p.locator('[data-method]').inputValue(), 'mwl'); // 悉尼自己的默认方法
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-ics]').click()]);
  const ics = readFileSync((await dl.path())!, 'utf8');
  assert.equal(dl.suggestedFilename(), 'ramadan-2027-sydney.ics');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 60);
  ok(`点 Sydney 快捷按钮后下载 ${dl.suggestedFilename()}：60 个事件`);
  await ctx.close();
}
// 3. 城市页：表是这个城市的；换城市跳到对应城市页 / 首页
{
  const { ctx, p } = await open('Asia/Tokyo', '/city/houston');
  assert.equal(await p.locator('#rt-city').inputValue(), 'Houston, TX, USA');
  await p.locator('[data-pick=toronto]').click();
  await p.waitForURL(/\/city\/toronto$/);
  assert.match(await p.locator('h1').innerText(), /Toronto/);
  ok('休斯顿城市页（访客在东京时区也显示休斯顿）点 Toronto → 跳到 /city/toronto');
  await p.locator('#rt-city').fill('Karachi');
  await p.locator('#rt-city-list [role=option]').first().waitFor();
  await p.keyboard.press('Enter');
  await p.waitForURL(/\/\?city=karachi$/);
  assert.match(await p.locator('#rt-city').inputValue(), /^Karachi/);
  ok('城市页里搜索 Karachi（没有单独城市页）→ 跳到首页 /?city=karachi');
  await ctx.close();
}
// 4. 城市页的分享链接：伦敦页切 Hanafi，地址栏带上设置，别人打开也是 Hanafi
{
  const { ctx, p } = await open('Europe/London', '/city/london');
  const std = await cell(p, 1, 8);
  await p.locator('label:has(input[data-asr][value=hanafi])').click();
  assert.equal(new URL(p.url()).pathname + new URL(p.url()).search, '/city/london?method=mwl&asr=hanafi&clock=12');
  const hanafi = await cell(p, 1, 8);
  const other = await open('America/Chicago', '/city/london?method=mwl&asr=hanafi&clock=12');
  assert.ok(await other.p.locator('input[data-asr][value=hanafi]').isChecked());
  assert.equal(await cell(other.p, 1, 8), hanafi);
  const canonical = await other.p.locator('link[rel=canonical]').getAttribute('href');
  assert.ok(canonical && !canonical.includes('?'), `规范链接应是干净地址：${canonical}`);
  await other.ctx.close();
  await p.locator('label:has(input[data-asr][value=shafi])').click();
  assert.equal(new URL(p.url()).search, '', '改回默认设置后地址栏恢复干净');
  ok(`伦敦页切 Hanafi（Asr ${std} → ${hanafi}）：地址栏 /city/london?method=mwl&asr=hanafi&clock=12，别人打开同样是 Hanafi，规范链接仍是 ${canonical}`);
  await ctx.close();
}
// 5. 本机存着旧版本记下的 ISNA：换到伦敦、直接开伦敦页都用伦敦默认 MWL（和正文一致）；网址写了 method=isna 才用 ISNA
{
  const old = { method: 'isna', asr: 'hanafi', clock: '24' };
  const a = await open('America/New_York', '/', old);
  await a.p.locator('[data-pick=london]').click();
  assert.equal(await a.p.locator('[data-method]').inputValue(), 'mwl');
  assert.equal(await cell(a.p, 1, 3), '05:34');
  assert.ok(await a.p.locator('input[data-asr][value=hanafi]').isChecked(), '晡礼习惯照样记住');
  await a.ctx.close();
  const b = await open('America/New_York', '/city/london', old);
  assert.equal(await b.p.locator('[data-method]').inputValue(), 'mwl');
  assert.equal(await cell(b.p, 1, 3), '05:34');
  const text = await b.p.locator('.prose').innerText();
  assert.match(text, /with the Muslim World League method/);
  assert.match(text, /Suhoor ends at 5:34 AM/);
  await b.ctx.close();
  const c = await open('America/New_York', '/city/london?method=isna', old);
  assert.equal(await c.p.locator('[data-method]').inputValue(), 'isna');
  await c.ctx.close();
  ok('本机存过 ISNA：首页点 London 和直接开 /city/london 都是 MWL 05:34（和正文一致，晡礼 Hanafi、24 小时照样记住）；/city/london?method=isna 才是 ISNA');
}
await browser.close();
console.log(steps.join('\n'));
console.log(errors.length ? `\n报错：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length ? 1 : 0);
