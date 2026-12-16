// 交互自测：按访客的用法点一遍本地站（时区默认城市、搜索、快捷按钮、换方法 / 晡礼 / 12-24 小时、下载 .ics、城市页换城市跳转）。
// 用法：node sites/ramadan-calendar/dev/interact-check.ts [本地地址，默认 http://localhost:5330]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:5330';
const browser = await chromium.launch({ channel: 'chrome' });
const errors: string[] = [];
const steps: string[] = [];
const ok = (s: string) => steps.push(`✔ ${s}`);

async function open(tz: string, path = '/') {
  const ctx = await browser.newContext({ timezoneId: tz, acceptDownloads: true, viewport: { width: 1280, height: 900 } });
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
  assert.match(await p.locator('#rt-city').inputValue(), /^London, England/);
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
  assert.ok(Number(cd) > 0, '倒计时天数');
  ok(`纽约时区默认纽约，倒计时显示 ${cd} 天`);
  await p.locator('#rt-city').fill('laho');
  await p.locator('#rt-city-list [role=option]').first().waitFor();
  await p.keyboard.press('Enter');
  assert.match(await p.locator('#rt-city').inputValue(), /^Lahore, Pakistan/);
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
  ok(`换 MWL、24 小时制：第 1 天封斋结束 ${await cell(p, 1, 3)}`);
  await p.locator('#rt-city').fill('zzzz');
  assert.match(await p.locator('#rt-city-list').innerText(), /No city matches/);
  await p.keyboard.press('Escape');
  ok('搜不到的城市给出提示');
  await p.locator('[data-pick=sydney]').click();
  assert.equal(await p.locator('[data-method]').inputValue(), 'mwl'); // 访客自己选过的方法保留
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
  assert.match(await p.locator('#rt-city').inputValue(), /^Houston/);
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
await browser.close();
console.log(steps.join('\n'));
console.log(errors.length ? `\n报错：\n${errors.join('\n')}` : '\n全程 0 报错');
process.exit(errors.length ? 1 : 0);
