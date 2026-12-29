// 本地站自查：从首页爬遍站内链接（加上 sitemap 里的页面），查死链、标题和描述长度、H1、标题层级、图片 alt / 宽高、结构化数据；
// 再用 Chrome 在桌面 1280 和手机 390、浅色和深色下打开每一页，查控制台报错、pageerror、横向溢出。
// 计时中、本轮结束、打印弹窗、Heads Up 几种状态也在每种宽度和深浅色下各查一次。
// 用法：node sites/charades-generator/dev/check-local.ts [本地地址，默认 http://localhost:5451]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { get, localBase, stayLocal } from './local.ts';

const base = localBase(process.argv[2]);
const { name, domain } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'brand.json'), 'utf8')) as { name: string; domain: string };
const live = new RegExp(`^https?://(www\\.)?${domain.replace(/\./g, '\\.')}`);
const problems: string[] = [];
const pages = new Map<string, { status: number; title: string; desc: string; h1: string[]; heads: number[]; jsonld: string[]; crumbs: string[] }>();
const checkedOther = new Map<string, number>();

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

async function status(path: string): Promise<number> {
  if (!checkedOther.has(path)) checkedOther.set(path, (await get(base + path)).status);
  return checkedOther.get(path)!;
}

const queue = ['/'];
const sm = await (await get(`${base}/sitemap.xml`)).text();
for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) if (!m[1].startsWith(`https://${domain}/`)) problems.push(`sitemap 里的 ${m[1]} 不是这个站的域名`); else queue.push(m[1].replace(live, '') || '/');
while (queue.length) {
  const path = queue.shift()!;
  if (pages.has(path)) continue;
  const res = await get(base + path);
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
    crumbs: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].flatMap((m) => {
      const j = JSON.parse(m[1]);
      return ((j['@graph'] || [j]) as { '@type': string; itemListElement?: { item: string }[] }[]).filter((x) => x['@type'] === 'BreadcrumbList').flatMap((x) => (x.itemListElement || []).map((i) => i.item));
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
  // 站名和域名：规范地址、分享卡、面包屑都跟 brand.json 一致，首页没有只剩一项的面包屑
  const own = `https://${domain}${path}`;
  const metaOf = (k: string) => new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`).exec(html)?.[1] ?? '';
  const noindex = /noindex/.test(metaOf('robots'));
  if (noindex ? path !== '/font-licenses' : path === '/font-licenses') problems.push(`${path}：收录设置不对`);
  if (!noindex && !html.includes(`<link rel="canonical" href="${own}"`)) problems.push(`${path}：canonical 不是 ${own}`);
  if (metaOf('og:url') !== own || metaOf('og:site_name') !== name || !metaOf('og:image').startsWith(`https://${domain}/`)) problems.push(`${path}：分享卡是 ${metaOf('og:url')}、${metaOf('og:site_name')}、${metaOf('og:image')}`);
  const want = path === '/' ? '' : `https://${domain}/ ${own}`;
  if (info.crumbs.join(' ') !== want) problems.push(`${path}：面包屑是「${info.crumbs.join(' ')}」，应该是「${want}」`);
  if (path === '/' && ['WebApplication', 'FAQPage'].some((t) => !info.jsonld.includes(t))) problems.push('首页缺 WebApplication 或 FAQPage');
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
  for (const m of html.matchAll(/href="\/#([^"]+)"/g)) if (!(await (await get(`${base}/`)).text()).includes(`id="${m[1]}"`)) problems.push(`${path}：锚点 /#${m[1]} 在首页找不到`);
}
for (const f of ['/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt']) {
  const r = await get(base + f);
  console.log(`${f}: ${r.status} ${r.headers.get('content-type')}`);
  if (r.status !== 200) problems.push(`${f}：${r.status}`);
}

const missing = await get(`${base}/no-such-page`);
if (missing.status !== 404) problems.push(`不存在的页面返回 ${missing.status}，应该是 404`);
const bot = await (await get(`${base}/?x=1`, { 'user-agent': 'GPTBot/1.0' })).text();
if (!bot.includes(`<link rel="canonical" href="https://${domain}/"`)) problems.push('带参数的首页，canonical 没有指向干净地址');
if (!/How to run a round/.test(bot)) problems.push('GPTBot 读不到正文');

// 浏览器：控制台报错、pageerror、横向溢出
const browser = await chromium.launch({ channel: 'chrome' });
type Page = import('playwright').Page;
const STATES: [string, (p: Page) => Promise<unknown>][] = [
  ['计时中', (p) => p.click('[data-act=start]')],
  ['最后 5 秒', async (p) => { await p.click('[data-act=start]'); await p.clock.runFor(56_000); }],
  ['本轮结束', async (p) => { await p.click('[data-act=start]'); await p.click('[data-act=got]'); await p.clock.runFor(61_000); }],
  ['图标模式', (p) => p.click('.switch')],
  ['打印弹窗', (p) => p.click('[data-open-print]')],
  ['Heads Up', (p) => p.click('[data-open-hu]')],
];
const browserRows = await Promise.all(
  ([[1280, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']] as const).map(async ([width, scheme]) => {
    let errs = 0;
    let overflow = 0;
    const open = async (path: string, label: string, act?: (p: Page) => Promise<unknown>) => {
      const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme }); // 每次新档案，上一个状态存的局不带过来
      const bad = (s: string) => { errs++; problems.push(`${width} ${scheme} ${label}：${s}`); };
      await stayLocal(ctx, bad);
      const p = await ctx.newPage();
      p.on('console', (m) => m.type() === 'error' && bad(`控制台报错 ${m.text()}`));
      p.on('requestfailed', (r) => bad(`没加载到 ${r.url()} ${r.failure()?.errorText}`));
      p.on('pageerror', (e) => bad(`pageerror ${e.message}`));
      if (act) await p.clock.install();
      await p.goto(base + path, { waitUntil: 'networkidle' });
      if (act) await act(p);
      const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sw > 0) { overflow++; problems.push(`${width} ${scheme} ${label}：横向溢出 ${sw}px`); }
      // 点出来的界面也不跳级：弹窗和 Heads Up 自成一段，从 H2 开始
      const heads = await p.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4')].filter((h) => (h as HTMLElement).offsetParent || h.getClientRects().length).map((h) => ({ l: Number(h.tagName[1]), t: h.textContent, d: !!h.closest('dialog,.hu') })));
      heads.forEach((h, i) => { const last = heads.slice(0, i).filter((x) => x.d === h.d).at(-1)?.l ?? (h.d ? 1 : 0); if (h.l > last + 1) bad(`标题「${h.t}」跳级 h${last} → h${h.l}`); });
      // 词不能被框裁掉
      const cut = await p.evaluate(() => [...document.querySelectorAll('.word')].some((w) => { const a = w.getBoundingClientRect(), b = w.parentElement!.getBoundingClientRect(); return a.width > b.width + 1 || a.height > b.height + 1; }));
      if (cut) problems.push(`${width} ${scheme} ${label}：词超出了框`);
      await ctx.close();
    };
    for (const path of pages.keys()) if (pages.get(path)!.status === 200) await open(path, path);
    for (const [label, act] of STATES) await open('/', label, act);
    return `| ${width} | ${scheme} | ${pages.size} 页 + ${STATES.map((x) => x[0]).join('、')} | ${errs} | ${overflow} |`;
  })
);
await browser.close();

console.log('\n| 页面 | 状态 | 标题长度 | 描述长度 | H1 | 标题层级 | 结构化数据 |\n| --- | --- | --- | --- | --- | --- | --- |');
for (const [path, i] of pages)
  console.log(`| ${path} | ${i.status} | ${i.title.length} | ${i.desc.length} | ${i.h1.length}（${i.h1[0]?.length ?? 0} 字符） | ${[...new Set(i.heads)].sort().map((h) => `h${h}`).join('→')} | ${[...new Set(i.jsonld)].join(', ')} |`);
console.log('\n| 宽度 | 深浅色 | 查了什么 | 报错 | 横向溢出 |\n| --- | --- | --- | --- | --- |\n' + browserRows.join('\n'));
console.log(`\n站外链接和资源另查：${checkedOther.size} 个站内资源 / 带参数地址都已请求过。`);
console.log(problems.length ? `\n问题 ${problems.length} 个：\n${problems.join('\n')}` : '\n没有发现问题');
process.exit(problems.length ? 1 : 0);
