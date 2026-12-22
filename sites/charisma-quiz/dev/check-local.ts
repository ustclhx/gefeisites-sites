// 本地站自查：从首页爬遍站内链接（加上 sitemap 里的页面），查死链、标题和描述长度、H1、标题层级、图片 alt / 宽高、结构化数据；
// 再用 Chrome 在桌面 1280 和手机 390、浅色和深色下打开每一页，查控制台报错、pageerror、横向溢出。
// 测验的答题中、结果页（首页 ?r= 和原型页 ?r=）两种状态也在每种宽度和深浅色下各查一次。
// 用法：node sites/charisma-quiz/dev/check-local.ts [本地地址，默认 http://localhost:5378]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { loadCore, loadQuiz, sampleAnswers } from '../build/load.ts';

const base = (process.argv[2] || 'http://localhost:5378').replace(/\/$/, '');
const { domain } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'brand.json'), 'utf8')) as { domain: string };
const live = new RegExp(`^https?://(www\\.)?${domain.replace(/\./g, '\\.')}`);
const problems: string[] = [];
const pages = new Map<string, { status: number; title: string; desc: string; h1: string[]; heads: number[]; jsonld: string[] }>();
const checkedOther = new Map<string, number>();

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

async function status(path: string): Promise<number> {
  if (!checkedOther.has(path)) checkedOther.set(path, (await fetch(base + path, { redirect: 'manual' })).status);
  return checkedOther.get(path)!;
}

const queue = ['/'];
const sm = await (await fetch(`${base}/sitemap.xml`)).text();
for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) queue.push(m[1].replace(live, '') || '/');
while (queue.length) {
  const path = queue.shift()!;
  if (pages.has(path)) continue;
  const res = await fetch(base + path, { redirect: 'manual' });
  const html = await res.text();
  const head = /<head>([\s\S]*?)<\/head>/i.exec(html)?.[1] || '';
  const info = {
    status: res.status,
    title: strip(/<title>([\s\S]*?)<\/title>/i.exec(head)?.[1] || ''),
    desc: /<meta name="description" content="([^"]*)"/i.exec(head)?.[1]?.replace(/&amp;/g, '&').replace(/&#39;/g, "'") || '',
    h1: [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => strip(m[1])),
    heads: [...html.matchAll(/<h([1-6])[\s>]/gi)].map((m) => Number(m[1])),
    jsonld: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].flatMap((m) => {
      try {
        const j = JSON.parse(m[1]);
        const items = j['@graph'] || [j];
        return items.map((x: { '@type': string }) => x['@type']);
      } catch {
        problems.push(`${path}：结构化数据不是合法 JSON`);
        return [];
      }
    }),
  };
  pages.set(path, info);
  if (res.status !== 200) {
    problems.push(`${path}：状态 ${res.status}`);
    continue;
  }
  if (!info.title || info.title.length > 60) problems.push(`${path}：标题 ${info.title.length} 字符`);
  if (!info.desc || info.desc.length > 160) problems.push(`${path}：描述 ${info.desc.length} 字符`);
  if (info.h1.length !== 1 || info.h1[0].length > 80) problems.push(`${path}：H1 ${info.h1.length} 个`);
  for (let i = 1; i < info.heads.length; i++) if (info.heads[i] > info.heads[i - 1] + 1) problems.push(`${path}：标题跳级 h${info.heads[i - 1]} → h${info.heads[i]}`);
  if (info.heads[0] !== 1) problems.push(`${path}：第一个标题不是 H1`);
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0];
    if (!/\salt="/.test(t) || !/\swidth="\d+"/.test(t) || !/\sheight="\d+"/.test(t)) problems.push(`${path}：图片缺 alt / 宽高 ${t.slice(0, 80)}`);
  }
  // 站内链接和资源
  const refs = [...html.matchAll(/\s(?:href|src)="([^"#]*)(#[^"]*)?"/gi)].map((m) => m[1]).filter(Boolean);
  for (let r of refs) {
    r = r.replace(live, '');
    if (/^(https?:|mailto:|data:|\/\/)/.test(r)) continue;
    if (!r.startsWith('/')) continue;
    const isPage = !/\.[a-z0-9]{2,5}$/i.test(r.split('?')[0]) && !r.startsWith('/_');
    if (isPage && !r.includes('?')) queue.push(r);
    else if ((await status(r)) >= 400) problems.push(`${path}：死链 ${r}（${await status(r)}）`);
  }
  // 页内锚点
  for (const m of html.matchAll(/href="\/#([^"]+)"/g)) if (!(await (await fetch(`${base}/`)).text()).includes(`id="${m[1]}"`)) problems.push(`${path}：锚点 /#${m[1]} 在首页找不到`);
}
for (const f of ['/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt']) {
  const r = await fetch(base + f);
  console.log(`${f}: ${r.status} ${r.headers.get('content-type')}`);
  if (r.status !== 200) problems.push(`${f}：${r.status}`);
}

// 浏览器：控制台报错、pageerror、横向溢出
const browser = await chromium.launch({ channel: 'chrome' });
const browserRows: string[] = [];
for (const [width, scheme] of [[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']] as const) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
  let errs = 0;
  let overflow = 0;
  for (const path of pages.keys()) {
    if (pages.get(path)!.status !== 200) continue;
    const p = await ctx.newPage();
    p.on('console', (m) => {
      if (m.type() === 'error') {
        errs++;
        problems.push(`${width} ${scheme} ${path}：控制台报错 ${m.text()}`);
      }
    });
    p.on('pageerror', (e) => {
      errs++;
      problems.push(`${width} ${scheme} ${path}：pageerror ${e.message}`);
    });
    await p.goto(base + path, { waitUntil: 'networkidle' });
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sw > 0) {
      overflow++;
      problems.push(`${width} ${scheme} ${path}：横向溢出 ${sw}px`);
    }
    await p.close();
  }
  // 测验的两种状态：答题中（最长的一道题）、结果页
  const code = loadCore().encode(loadQuiz(), loadCore().score(loadQuiz(), sampleAnswers(loadQuiz())));
  const longest = loadQuiz().questions.reduce((m, q, i, all) => (JSON.stringify(q).length > JSON.stringify(all[m]).length ? i : m), 0);
  for (const [label, path, act] of [
    ['答题中', '/', async (p: import('playwright').Page) => { await p.click('[data-begin]'); for (let i = 0; i < longest; i++) { await p.click('[data-opt="0"]'); await p.waitForTimeout(220); } }],
    ['结果页', `/?r=${code}`, async () => {}],
    ['原型页上的分享结果', `/types/spark?r=${code}`, async () => {}],
  ] as const) {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { errs++; problems.push(`${width} ${scheme} ${label}：pageerror ${e.message}`); });
    p.on('console', (m) => { if (m.type() === 'error') { errs++; problems.push(`${width} ${scheme} ${label}：控制台报错 ${m.text()}`); } });
    await p.goto(base + path, { waitUntil: 'networkidle' });
    await act(p);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sw > 0) { overflow++; problems.push(`${width} ${scheme} ${label}：横向溢出 ${sw}px`); }
    await p.close();
  }
  browserRows.push(`| ${width} | ${scheme} | ${pages.size} 页 + 答题中、结果页、原型页上的分享结果 | ${errs} | ${overflow} |`);
  await ctx.close();
}
await browser.close();

console.log('\n| 页面 | 状态 | 标题长度 | 描述长度 | H1 | 标题层级 | 结构化数据 |\n| --- | --- | --- | --- | --- | --- | --- |');
for (const [path, i] of pages)
  console.log(`| ${path} | ${i.status} | ${i.title.length} | ${i.desc.length} | ${i.h1.length}（${i.h1[0]?.length ?? 0} 字符） | ${[...new Set(i.heads)].sort().map((h) => `h${h}`).join('→')} | ${[...new Set(i.jsonld)].join(', ')} |`);
console.log('\n| 宽度 | 深浅色 | 查了什么 | 报错 | 横向溢出 |\n| --- | --- | --- | --- | --- |\n' + browserRows.join('\n'));
console.log(`\n站外链接和资源另查：${checkedOther.size} 个站内资源 / 带参数地址都已请求过。`);
console.log(problems.length ? `\n问题 ${problems.length} 个：\n${problems.join('\n')}` : '\n没有发现问题');
process.exit(problems.length ? 1 : 0);
