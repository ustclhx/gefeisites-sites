// AI 搜索能不能读到、信不信得过（GEO）：新站上线前必过，规则见 shared/geo-rules.md。
// 只看服务器直接给的 HTML（大多数 AI 爬虫不跑脚本），用爬虫自己的 UA 去取：
//   1. robots.txt 没有禁三类 AI 爬虫（搜索索引、用户触发、预训练含 CCBot）
//   2. 用 CCBot、GPTBot、ChatGPT-User、Claude-User 打开首页都是 200（Cloudflare「禁止 AI 训练」类开关、WAF 拦了会在这里露出来）
//   3. 去掉 <script> 后的纯文本里，checks/geo.json 列的核心定位、数字、价格都在
//   4. 首段第一句结论前置：有数字或核心事实，不用空话开头、不用「最好、极速」这类形容词
//   5. 来源紧贴主张句：不用 [1] 这种跳到页脚的脚注
//   6. 不写把自己排第一的 Top N 榜
//   7. 长期站：/changelog 公开可收录、带日期；首页 Organization 结构化数据有 sameAs 指向站外官方账号
// 用法：node shared/checks/geo-check.ts --base <站点根网址> --site <域名>
//   读 sites/<域名>/site.json（站名）和 sites/<域名>/checks/geo.json（GeoConfig）

export interface GeoConfig {
  /** 长期站（要持续运营、变现的）：要 /changelog 和 sameAs */
  long_term: boolean;
  /** 要查的页面和每页必须出现在静态 HTML 里的事实（核心定位、关键数字、价格），至少首页一条 */
  pages: { path: string; facts: string[] }[];
}

export interface Finding {
  rule: string;
  where: string;
  detail: string;
}

/** 三类 AI 爬虫加主要搜索引擎，robots.txt 一个都不许禁 */
export const AI_BOTS: Record<string, string[]> = {
  搜索索引: ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Googlebot', 'Bingbot', 'DuckDuckBot'],
  用户触发: ['ChatGPT-User', 'Claude-User', 'Perplexity-User'],
  预训练: ['CCBot', 'GPTBot', 'ClaudeBot', 'Google-Extended'],
};

/** 用这些 UA 实际打开首页 */
export const FETCH_UAS: Record<string, string> = {
  CCBot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
  GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot',
  'ChatGPT-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  'Claude-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-User/1.0; +Claude-User@anthropic.com',
};

/** robots.txt 是否禁止 bot 抓根路径 /（按 RFC 9309：取名字匹配的组，同名多组合并；没有就用 * 组；Allow 和 Disallow 一样长时 Allow 赢） */
export function robotsBlocks(robots: string, bot: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      if ((key === 'allow' || key === 'disallow') && cur) cur.rules.push({ allow: key === 'allow', path: val });
      lastWasAgent = false;
    }
  }
  const name = bot.toLowerCase();
  let picked = groups.filter((g) => g.agents.includes(name));
  if (!picked.length) picked = groups.filter((g) => g.agents.includes('*'));
  const rules = picked.flatMap((g) => g.rules).filter((r) => r.path === '/' || r.path === '/*' || r.path === '*');
  return rules.some((r) => !r.allow) && !rules.some((r) => r.allow);
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

/** 去掉脚本、样式、模板、注释和标签之后的纯文本：不跑脚本的爬虫能读到的就是这些 */
export function staticText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decode(stripped).replace(/\s+/g, ' ').trim();
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** 必须出现在静态 HTML 里的事实，缺了哪条 */
export function missingFacts(html: string, facts: string[]): string[] {
  const text = norm(staticText(html));
  return facts.filter((f) => !text.includes(norm(f)));
}

/** <main> 里 H1 之后的第一段（没有 <main> 就在整页里找） */
export function firstParagraph(html: string): string | null {
  const noScript = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const main = noScript.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ?? noScript;
  const afterH1 = main.split(/<\/h1\s*>/i)[1] ?? main;
  const p = afterH1.match(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/i);
  return p ? staticText(p[1]) : null;
}

export function firstSentence(text: string): string {
  return text.split(/(?<=[.!?。！？])\s*/)[0].trim();
}

const FILLER = /^(welcome to|in today'?s|in the (world|age|era) of|are you (looking|tired|searching)|have you ever|looking for|whether you'?re|when it comes to|欢迎来到|在当今|你是否|是否曾经|ようこそ)/i;
const PUFFERY = /\b(best|ultimate|amazing|awesome|revolutionary|cutting[- ]edge|seamless(ly)?|world[- ]class|blazing(ly)?|lightning[- ]fast|unparalleled|game[- ]changing|incredible|fastest|easiest|powerful|robust)\b|最好|最强|极速|顶级|强大|革命性|最高|最強|画期的/i;

/** 首段第一句结论前置：直给定位和硬参数 */
export function blufProblems(html: string, facts: string[]): Finding[] {
  const p = firstParagraph(html);
  if (!p) return [{ rule: '首句结论前置', where: '首段', detail: 'H1 之后找不到 <p> 段落：第一段要直接写这是什么、给谁用、关键数字' }];
  const s = firstSentence(p);
  const out: Finding[] = [];
  const where = `首句「${s.slice(0, 80)}」`;
  if (FILLER.test(s)) out.push({ rule: '首句结论前置', where, detail: '用了空话开头；第一句直接写这是什么、给谁用、关键数字' });
  const pm = s.match(PUFFERY);
  if (pm) out.push({ rule: '数字替代形容词', where, detail: `用了「${pm[0]}」这类自夸形容词；换成具体数字和适用场景` });
  if (!/\d/.test(s) && !facts.some((f) => norm(s).includes(norm(f))))
    out.push({ rule: '首句结论前置', where, detail: '第一句没有数字，也没有 geo.json 里的核心事实；把关键数字或定位写进第一句' });
  return out;
}

/** 来源要紧贴主张句：不许 [1]、上标这类跳到页脚的脚注 */
export function footnoteProblems(html: string): Finding[] {
  const m = html.match(/<sup\b[^>]*>\s*<a\b[^>]*href="#[^"]*"[\s\S]{0,40}?<\/sup>|<a\b[^>]*href="#(?:fn|ref|cite|note|source)[^"]*"[^>]*>[\s\S]{0,20}?<\/a>/i);
  return m ? [{ rule: '来源紧贴主张句', where: staticText(m[0]).slice(0, 40) || m[0].slice(0, 60), detail: '用了跳到页脚的脚注；第三方来源直接写成主张句里的链接（如「据 <a>某机构 2026 报告</a>，……」）' }] : [];
}

const TOPN = /\b(top|best)\s*\d+\b|\b\d+\s+best\b|前\s*\d+\s*(名|款|个)|排行|ランキング|トップ\s*\d+/i;

/** 不许写把自己排第一的 Top N 榜：榜单标题之后的第一项（列表第一条或表格第一行数据）提到了自己 */
export function selfRankProblems(html: string, brands: string[]): Finding[] {
  const out: Finding[] = [];
  const clean = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const re = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
  const heads = [...clean.matchAll(re)];
  heads.forEach((h, i) => {
    const title = staticText(h[2]);
    if (!TOPN.test(title)) return;
    const end = i + 1 < heads.length ? heads[i + 1].index : clean.length;
    const section = clean.slice(h.index + h[0].length, end);
    const li = section.match(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/i)?.[1];
    const tr = [...section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].find((r) => /<td\b/i.test(r[1]))?.[1];
    const first = [li, tr].filter((x): x is string => !!x).map(staticText);
    if (first.some((t) => brands.some((b) => b && norm(t).includes(norm(b)))))
      out.push({ rule: '不写自吹榜单', where: `「${title.slice(0, 60)}」`, detail: '榜单第一项是自己；按细分场景客观写各家长处，不设总排名' });
  });
  return out;
}

/** 首页 JSON-LD 里的 Organization 有没有 sameAs 指向站外官方账号 */
export function sameAsProblems(html: string, host: string): Finding[] {
  const blocks = [...html.matchAll(/<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)];
  const orgs: Record<string, unknown>[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const t = o['@type'];
    if ((Array.isArray(t) ? t : [t]).some((x) => x === 'Organization' || x === 'Corporation' || x === 'OnlineBusiness')) orgs.push(o);
    Object.values(o).forEach(walk);
  };
  for (const b of blocks) {
    try {
      walk(JSON.parse(b[1]));
    } catch {
      return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '有一段结构化数据不是合法 JSON' }];
    }
  }
  if (!orgs.length) return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '没有 Organization；长期站在首页结构化数据里加 Organization，sameAs 列官方社媒 / GitHub 主页' }];
  const bare = host.replace(/^www\./, '');
  const ok = orgs.some((o) =>
    (Array.isArray(o.sameAs) ? o.sameAs : [o.sameAs]).some((u) => {
      if (typeof u !== 'string') return false;
      try {
        const url = new URL(u);
        return url.protocol === 'https:' && url.hostname.replace(/^www\./, '') !== bare;
      } catch {
        return false;
      }
    }),
  );
  return ok ? [] : [{ rule: 'sameAs', where: '首页 Organization', detail: 'sameAs 没有站外的 https 官方账号链接（社媒、GitHub 主页）' }];
}

/** /changelog：公开、可收录、写了日期 */
export function changelogProblems(status: number, html: string): Finding[] {
  if (status !== 200) return [{ rule: '/changelog', where: '/changelog', detail: `返回 ${status}；长期站要有公开的更新日志页` }];
  const out: Finding[] = [];
  if (/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)) out.push({ rule: '/changelog', where: '/changelog', detail: '设了 noindex；更新日志要能被收录' });
  if (!/\b\d{4}-\d{2}-\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}\b|\d{4}年\d{1,2}月/i.test(staticText(html)))
    out.push({ rule: '/changelog', where: '/changelog', detail: '静态 HTML 里没有日期；每条更新写上日期' });
  return out;
}

async function get(url: string, ua: string): Promise<{ status: number; html: string }> {
  const r = await fetch(url, { headers: { 'user-agent': ua }, redirect: 'follow' });
  return { status: r.status, html: await r.text() };
}

export async function runGeoCheck(base: string, cfg: GeoConfig, brands: string[]): Promise<Finding[]> {
  const root = new URL(base.endsWith('/') ? base : base + '/');
  const out: Finding[] = [];
  const ccbot = FETCH_UAS.CCBot;

  const robots = await get(new URL('/robots.txt', root).href, ccbot);
  if (robots.status !== 200) out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `返回 ${robots.status}` });
  else
    for (const [kind, bots] of Object.entries(AI_BOTS))
      for (const bot of bots)
        if (robotsBlocks(robots.html, bot))
          out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `${kind}爬虫 ${bot} 被禁；去掉禁它的那组。Cloudflare 托管 robots.txt 或「禁止 AI 训练」开关加的也算，要在 Cloudflare 关掉` });

  for (const [bot, ua] of Object.entries(FETCH_UAS)) {
    const r = await get(root.href, ua);
    if (r.status !== 200) out.push({ rule: 'AI 爬虫放行', where: `首页（${bot}）`, detail: `返回 ${r.status}；查 Cloudflare 的 AI 爬虫、Bot Fight Mode 和 WAF 规则` });
  }

  if (!cfg.pages.some((p) => p.path === '/' && p.facts.length)) out.push({ rule: '静态 HTML 事实', where: 'checks/geo.json', detail: '首页（path "/"）至少列一条必须出现在静态 HTML 里的核心事实' });
  let home = '';
  for (const pg of cfg.pages) {
    const r = await get(new URL(pg.path, root).href, ccbot);
    if (pg.path === '/') home = r.html;
    if (r.status !== 200) {
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `用 CCBot 打开返回 ${r.status}` });
      continue;
    }
    for (const f of missingFacts(r.html, pg.facts))
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `去掉脚本后找不到「${f}」；写进服务器直出的 HTML，不放图片里、不靠脚本展开` });
    out.push(...blufProblems(r.html, pg.facts).map((f) => ({ ...f, where: `${pg.path} ${f.where}` })));
    out.push(...footnoteProblems(r.html).map((f) => ({ ...f, where: `${pg.path} ${f.where}` })));
    out.push(...selfRankProblems(r.html, brands).map((f) => ({ ...f, where: `${pg.path} ${f.where}` })));
  }

  if (cfg.long_term) {
    const cl = await get(new URL('/changelog', root).href, ccbot);
    out.push(...changelogProblems(cl.status, cl.html));
    if (!home) home = (await get(root.href, ccbot)).html;
    out.push(...sameAsProblems(home, root.hostname));
  }
  return out;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const base = arg('--base');
  const site = arg('--site');
  if (!base || !site) {
    console.error('用法：node shared/checks/geo-check.ts --base <站点根网址> --site <域名>');
    process.exit(2);
  }
  const { readFileSync, existsSync } = await import('node:fs');
  const dir = new URL(`../../sites/${site}/`, import.meta.url);
  const cfgFile = new URL('checks/geo.json', dir);
  if (!existsSync(cfgFile)) {
    console.error(`缺 sites/${site}/checks/geo.json：写明 long_term（是不是长期站）和 pages（每页必须出现在静态 HTML 里的核心定位、数字、价格），格式见 shared/geo-rules.md`);
    process.exit(2);
  }
  const cfg = JSON.parse(readFileSync(cfgFile, 'utf8')) as GeoConfig;
  const siteJson = JSON.parse(readFileSync(new URL('site.json', dir), 'utf8')) as { name?: string };
  const brands = [siteJson.name ?? '', site, site.replace(/\.[a-z]+$/i, '')];
  const found = await runGeoCheck(base, cfg, brands);
  for (const f of found) console.log(`[${f.rule}] ${f.where} — ${f.detail}`);
  if (found.length) {
    console.error(`共 ${found.length} 处不合规（规则见 shared/geo-rules.md）`);
    process.exit(1);
  }
  console.log(`GEO 检查全部通过（${cfg.pages.length} 个页面${cfg.long_term ? '，含 /changelog 和 sameAs' : ''}）`);
}
