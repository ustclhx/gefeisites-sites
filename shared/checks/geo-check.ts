// AI 搜索能不能读到、信不信得过（GEO）：新站上线前必过，规则见 shared/geo-rules.md。
// 只看服务器直接给的 HTML（大多数 AI 爬虫不跑脚本），用爬虫自己的 UA 去取，按 HTML 规范解析（parse5）：
//   1. robots.txt（RFC 9309）对首页、geo.json 列的页面、长期站的 /changelog 不禁三类 AI 爬虫（搜索索引、用户触发、预训练含 CCBot）
//   2. 每类都有爬虫实际打开首页是 200（Cloudflare「禁止 AI 训练」类开关、WAF 拦了会在这里露出来）
//   3. 去掉脚本、模板、隐藏内容后的正文里，geo.json 列的核心定位、数字、价格都在
//   4. H1 之后第一段第一句结论前置：含这一页的核心定位（facts 第一条），不用空话开头、不用自夸形容词
//   5. 来源紧贴主张句：不用 [1]、上标这类跳到页尾的脚注
//   6. 「Top N / 排行」榜里没有自己
//   7. 长期站：/changelog 公开可收录、是更新日志、记录带日期；首页代表本站的 Organization 有 sameAs 指向站外官方账号
// 用法：node shared/checks/geo-check.ts --base <站点根网址> --site <域名>
//   读 sites/<域名>/site.json（站名）和 sites/<域名>/checks/geo.json（GeoConfig）
import { parse } from 'parse5';

export interface GeoConfig {
  /** 长期站（要持续运营、变现的）：要 /changelog 和 sameAs */
  long_term: boolean;
  /** 要查的页面；facts 是必须出现在静态 HTML 里的原文，第一条是这一页的核心定位（要出现在首句） */
  pages: { path: string; facts: string[] }[];
}

export interface Finding {
  rule: string;
  where: string;
  detail: string;
}

/** 三类 AI 爬虫加主要搜索引擎：robots.txt 一个都不许禁 */
export const AI_BOTS: Record<string, string[]> = {
  搜索索引: ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Googlebot', 'Bingbot', 'DuckDuckBot'],
  用户触发: ['ChatGPT-User', 'Claude-User', 'Perplexity-User'],
  预训练: ['CCBot', 'GPTBot', 'ClaudeBot', 'Google-Extended'],
};

/** 实际用这些 UA 打开首页，每类至少一个（Google-Extended 只是 robots.txt 里的标记，没有自己的 UA） */
export const FETCH_UAS: Record<string, string> = {
  'OAI-SearchBot': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  PerplexityBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  'ChatGPT-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  'Claude-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-User/1.0; +Claude-User@anthropic.com',
  CCBot: 'CCBot/2.0 (https://commoncrawl.org/faq/)',
  GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot',
};

// ---------- robots.txt（RFC 9309） ----------

interface RobotsGroup {
  agents: string[];
  rules: { allow: boolean; pattern: string }[];
}

export function parseRobots(robots: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let cur: RobotsGroup | null = null;
  let inRules = false;
  for (const raw of robots.split(/\r\n|\r|\n/)) {
    const m = raw.replace(/#.*/, '').trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || inRules) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      inRules = false;
    } else if ((key === 'allow' || key === 'disallow') && cur) {
      cur.rules.push({ allow: key === 'allow', pattern: val });
      inRules = true;
    }
    // Sitemap 等别的指令不属于任何组，不改变解析状态
  }
  return groups;
}

/** 百分号转义统一成大写，非 ASCII 和保留字以外的字符转义，方便和规则比 */
const normPath = (p: string) => p.replace(/%[0-9a-f]{2}/gi, (x) => x.toUpperCase()).replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c));

function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = normPath(anchored ? pattern.slice(0, -1) : pattern);
  const re = new RegExp('^' + body.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(normPath(path));
}

/** bot 能不能抓 path（含查询串）：取名字匹配的组（同名多组合并），没有就用 *；最长的匹配规则决定，一样长时 Allow 赢 */
export function robotsAllows(robots: string, bot: string, path: string): boolean {
  const groups = parseRobots(robots);
  const name = bot.toLowerCase();
  let picked = groups.filter((g) => g.agents.includes(name));
  if (!picked.length) picked = groups.filter((g) => g.agents.includes('*'));
  let best: { allow: boolean; len: number } | null = null;
  for (const r of picked.flatMap((g) => g.rules)) {
    if (!r.pattern || !ruleMatches(r.pattern, path)) continue;
    const len = r.pattern.length;
    if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
  }
  return best ? best.allow : true;
}

// ---------- HTML ----------

interface Node {
  nodeName: string;
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  value?: string;
}

export const parseHtml = (html: string) => parse(html) as unknown as Node;
const attr = (n: Node, k: string) => n.attrs?.find((a) => a.name === k)?.value;
const SKIP = new Set(['script', 'style', 'template', 'head', 'svg', 'math']);
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul', 'option', 'button']);

/** 访客和不跑脚本的爬虫都看得到的内容：不在脚本、样式、模板、<head> 里，不带 hidden / aria-hidden / display:none */
const hiddenEl = (n: Node) => attr(n, 'hidden') !== undefined || attr(n, 'aria-hidden') === 'true' || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(n, 'style') ?? '');

export function textOf(n: Node): string {
  let out = '';
  const walk = (x: Node) => {
    if (x.nodeName === '#text') return void (out += x.value ?? '');
    if (x.tagName && (SKIP.has(x.tagName) || hiddenEl(x))) return;
    const block = x.tagName && BLOCK.has(x.tagName);
    if (block) out += ' ';
    x.childNodes?.forEach(walk);
    if (block) out += ' ';
  };
  walk(n);
  return out.replace(/\s+/g, ' ').trim();
}

/** 去掉脚本后的正文纯文本 */
export const staticText = (html: string) => textOf(parseHtml(html));

function* walkEls(n: Node, skipHidden = true): Generator<Node> {
  for (const c of n.childNodes ?? []) {
    if (!c.tagName) continue;
    if (SKIP.has(c.tagName) && c.tagName !== 'head' && c.tagName !== 'script') continue;
    if (skipHidden && hiddenEl(c)) continue;
    yield c;
    yield* walkEls(c, skipHidden);
  }
}

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** 必须出现在静态 HTML 里的事实，缺了哪条 */
export function missingFacts(html: string, facts: string[]): string[] {
  const text = norm(staticText(html));
  return facts.filter((f) => !text.includes(norm(f)));
}

/** <main>（没有就整页）里，第一个 H1 之后的第一段正文 */
export function firstParagraph(html: string): string | null {
  const doc = parseHtml(html);
  const all = [...walkEls(doc)];
  const main = all.find((e) => e.tagName === 'main') ?? doc;
  let seenH1 = false;
  for (const e of walkEls(main)) {
    if (e.tagName === 'h1') seenH1 = true;
    else if (seenH1 && e.tagName === 'p') {
      const t = textOf(e);
      if (t) return t;
    }
  }
  return null;
}

/** 第一句：句号、问号、叹号后跟空白再接大写字母、数字或引号才算断句（0.5、e.g. 不断） */
export function firstSentence(text: string): string {
  return text.split(/(?<=[.!?])\s+(?=["“'(\[]?[A-Z0-9])|(?<=[。！？])/)[0].trim();
}

const FILLER = /^(welcome to|in today'?s|in the (world|age|era) of|are you (looking|tired|searching)|have you ever|looking for|whether you'?re|when it comes to|欢迎来到|在当今|你是否|是否曾经|ようこそ)/i;
const PUFFERY = /\b(best|ultimate|amazing|awesome|revolutionary|cutting[- ]edge|seamless(ly)?|world[- ]class|blazing(ly)?|lightning[- ]fast|unparalleled|game[- ]changing|incredible|fastest|easiest|powerful|robust)\b|最好|最强|极速|顶级|强大|革命性|最高|最強|画期的/i;

/** 首段第一句结论前置：含核心定位（facts 第一条），不空话、不自夸 */
export function blufProblems(html: string, facts: string[]): Finding[] {
  const p = firstParagraph(html);
  if (!p) return [{ rule: '首句结论前置', where: '首段', detail: 'H1 之后找不到 <p> 段落：第一段要直接写这是什么、给谁用、关键数字' }];
  const s = firstSentence(p);
  const out: Finding[] = [];
  const where = `首句「${s.slice(0, 80)}」`;
  if (FILLER.test(s)) out.push({ rule: '首句结论前置', where, detail: '用了空话开头；第一句直接写这是什么、给谁用、关键数字' });
  const pm = s.match(PUFFERY);
  if (pm) out.push({ rule: '数字替代形容词', where, detail: `用了「${pm[0]}」这类自夸形容词；换成具体数字和适用场景` });
  if (facts[0] && !norm(s).includes(norm(facts[0])))
    out.push({ rule: '首句结论前置', where, detail: `第一句没有这一页的核心定位「${facts[0]}」（geo.json 里 facts 第一条）；把定位和关键数字写进第一句` });
  return out;
}

/** 来源要紧贴主张句：不许跳到页尾的脚注 */
export function footnoteProblems(html: string): Finding[] {
  const out: Finding[] = [];
  const doc = parseHtml(html);
  for (const e of walkEls(doc)) {
    if (e.tagName === 'a') {
      const href = attr(e, 'href') ?? '';
      const t = textOf(e);
      if (attr(e, 'role') === 'doc-noteref' || (href.startsWith('#') && /^\[?\d{1,3}\]?$/.test(t)))
        out.push({ rule: '来源紧贴主张句', where: `<a href="${href}">${t}</a>`, detail: '用了跳到页尾的脚注；第三方来源直接写成主张句里的链接（如「据 <a>某机构 2026 报告</a>，……」）' });
    } else if (e.tagName === 'p' || e.tagName === 'li' || e.tagName === 'td') {
      const own = (e.childNodes ?? []).filter((c) => c.nodeName === '#text').map((c) => c.value ?? '').join(' ');
      const m = own.match(/\S{0,20}\[\d{1,3}\]/);
      if (m) out.push({ rule: '来源紧贴主张句', where: m[0], detail: '用了 [n] 编号脚注；第三方来源直接写成主张句里的链接' });
    }
  }
  return out;
}

const TOPN = /\b(top|best)\s*\d+\b|\b\d+\s+best\b|前\s*\d+\s*(名|款|个)|排行|ランキング|トップ\s*\d+/i;
const HEADS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/** 一个榜单条目的「名字」：表格行取第一个不是纯数字的格；列表条目和小标题取开头的链接、加粗或小标题文字，没有就取到第一个分隔符（— – - : ( ,）为止 */
export function entryName(e: Node): string {
  if (e.tagName === 'tr') {
    const cells = (e.childNodes ?? []).filter((c) => c.tagName === 'td' || c.tagName === 'th').map(textOf);
    return cells.find((t) => t && !/^#?\d+[.)]?$/.test(t)) ?? '';
  }
  const text = textOf(e).replace(/^#?\d+[.)、]?\s*/, '');
  const lead = [...walkEls(e)].find((x) => ['a', 'strong', 'b', ...HEADS].includes(x.tagName!));
  const leadText = lead ? textOf(lead).replace(/^#?\d+[.)、]?\s*/, '') : '';
  if (leadText && text.startsWith(leadText)) return leadText;
  return text.split(/\s[—–-]\s|[:(,，：（]/)[0].trim();
}

/** 「Top N / 排行」榜里不能有自己：看榜单标题下（到同级或更高级标题为止）的列表条目、表格数据行和下级小标题，只比条目名字，正文里提到不算 */
export function selfRankProblems(html: string, brands: string[]): Finding[] {
  const out: Finding[] = [];
  const els = [...walkEls(parseHtml(html))];
  const isSelf = (name: string) => !!name && brands.some((b) => b && norm(name).includes(norm(b)));
  els.forEach((h, i) => {
    if (!HEADS.includes(h.tagName!)) return;
    const title = textOf(h);
    if (!TOPN.test(title)) return;
    const level = Number(h.tagName![1]);
    for (const e of els.slice(i + 1)) {
      const isHead = HEADS.includes(e.tagName!);
      if (isHead && Number(e.tagName![1]) <= level) break;
      const entry = isHead || e.tagName === 'li' || (e.tagName === 'tr' && (e.childNodes ?? []).some((c) => c.tagName === 'td'));
      if (entry && isSelf(entryName(e))) {
        out.push({ rule: '不写自吹榜单', where: `「${title.slice(0, 60)}」里的「${entryName(e).slice(0, 40)}」`, detail: '榜单里有自己；按细分场景客观写各家长处，不设总排名，自己不进榜' });
        break;
      }
    }
  });
  return out;
}

/** 首页代表本站的 Organization（url 或 @id 在本站）有没有 sameAs 指向站外官方账号 */
export function sameAsProblems(html: string, host: string): Finding[] {
  const bare = host.replace(/^www\./, '');
  const onSite = (u: unknown) => {
    if (typeof u !== 'string') return false;
    try {
      const h = new URL(u).hostname.replace(/^www\./, '');
      return h === bare;
    } catch {
      return false;
    }
  };
  const orgs: Record<string, unknown>[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const t = o['@type'];
    if ((Array.isArray(t) ? t : [t]).some((x) => x === 'Organization' || x === 'Corporation' || x === 'OnlineBusiness')) orgs.push(o);
    Object.values(o).forEach(walk);
  };
  for (const s of walkEls(parseHtml(html), false)) {
    if (s.tagName !== 'script' || (attr(s, 'type') ?? '').trim().toLowerCase() !== 'application/ld+json') continue;
    const json = (s.childNodes ?? []).map((c) => c.value ?? '').join('');
    try {
      walk(JSON.parse(json));
    } catch {
      return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '有一段结构化数据不是合法 JSON' }];
    }
  }
  const mine = orgs.filter((o) => onSite(o.url) || onSite(o['@id']));
  if (!mine.length) return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '没有代表本站的 Organization（url 或 @id 指向本站）；长期站在首页结构化数据里加上，sameAs 列官方社媒 / GitHub 主页' }];
  const account = (u: unknown) => {
    if (typeof u !== 'string') return false;
    try {
      const url = new URL(u);
      const h = url.hostname.replace(/^www\./, '');
      return url.protocol === 'https:' && h !== bare && !h.endsWith('.' + bare) && url.pathname.replace(/\/+$/, '').length > 1;
    } catch {
      return false;
    }
  };
  const ok = mine.some((o) => (Array.isArray(o.sameAs) ? o.sameAs : [o.sameAs]).some(account));
  return ok ? [] : [{ rule: 'sameAs', where: '首页 Organization', detail: 'sameAs 没有站外官方账号的 https 主页链接（社媒、GitHub 的账号页，不是平台首页，也不是本站子域名）' }];
}

const noindexIn = (v: string) => /(^|[\s,:])(noindex|none)\b/i.test(v);

/** /changelog：最终地址还是 /changelog、200、可收录、像更新日志、记录带有效日期 */
export function changelogProblems(r: { status: number; html: string; url: string; xRobots: string }): Finding[] {
  const where = '/changelog';
  if (r.status !== 200) return [{ rule: '/changelog', where, detail: `返回 ${r.status}；长期站要有公开的更新日志页` }];
  const out: Finding[] = [];
  if (!/^\/changelog\/?$/.test(new URL(r.url).pathname)) out.push({ rule: '/changelog', where, detail: `跳到了 ${r.url}；更新日志要在 /changelog 本身` });
  if (noindexIn(r.xRobots)) out.push({ rule: '/changelog', where, detail: `响应头 X-Robots-Tag 是「${r.xRobots}」；更新日志要能被收录` });
  const doc = parseHtml(r.html);
  const els = [...walkEls(doc, false)];
  for (const m of els.filter((e) => e.tagName === 'meta')) {
    const n = (attr(m, 'name') ?? '').toLowerCase();
    if (/^(robots|googlebot|bingbot|ccbot|gptbot)$/.test(n) && noindexIn(attr(m, 'content') ?? '')) out.push({ rule: '/changelog', where, detail: `<meta name="${n}"> 设了 noindex；更新日志要能被收录` });
  }
  const h1 = els.find((e) => e.tagName === 'h1');
  if (!h1 || !/change\s*log|release notes|what'?s new|updates|更新|変更履歴|アップデート/i.test(textOf(h1))) out.push({ rule: '/changelog', where, detail: 'H1 不像更新日志（Changelog / Release notes / 更新日志）' });
  const validDate = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2000;
  const body = textOf(doc);
  const dates = [
    ...els.filter((e) => e.tagName === 'time').map((e) => attr(e, 'datetime') ?? textOf(e)),
    ...[...body.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((m) => m[0]),
  ].filter((s) => {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m && validDate(+m[1], +m[2], +m[3]);
  });
  const prose = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? 20\d{2}\b|\b\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* 20\d{2}\b|20\d{2}年\d{1,2}月\d{1,2}日/i.test(body);
  if (!dates.length && !prose) out.push({ rule: '/changelog', where, detail: '正文里没有有效日期；每条更新写上日期（如 <time datetime="2026-12-29">）' });
  return out;
}

async function get(url: string, ua: string): Promise<{ status: number; html: string; url: string; xRobots: string }> {
  const r = await fetch(url, { headers: { 'user-agent': ua }, redirect: 'follow' });
  return { status: r.status, html: await r.text(), url: r.url, xRobots: r.headers.get('x-robots-tag') ?? '' };
}

/** geo.json 写得对不对 */
export function configProblems(cfg: unknown): Finding[] {
  const out: Finding[] = [];
  const c = cfg as Partial<GeoConfig>;
  if (typeof c?.long_term !== 'boolean') out.push({ rule: 'geo.json', where: 'long_term', detail: '要写 true 或 false（长期运营、变现的站写 true）' });
  if (!Array.isArray(c?.pages) || !c.pages.length) return [...out, { rule: 'geo.json', where: 'pages', detail: '至少列首页 "/"' }];
  c.pages.forEach((p, i) => {
    if (typeof p?.path !== 'string' || !p.path.startsWith('/') || p.path.startsWith('//')) out.push({ rule: 'geo.json', where: `pages[${i}].path`, detail: '写站内路径，以 / 开头' });
    if (!Array.isArray(p?.facts) || !p.facts.length) out.push({ rule: 'geo.json', where: `pages[${i}].facts`, detail: '每页至少一条，第一条是这一页的核心定位' });
    else p.facts.forEach((f, j) => (typeof f !== 'string' || !f.trim()) && out.push({ rule: 'geo.json', where: `pages[${i}].facts[${j}]`, detail: '不能为空' }));
  });
  if (!c.pages.some((p) => p?.path === '/')) out.push({ rule: 'geo.json', where: 'pages', detail: '要包含首页 "/"' });
  return out;
}

export async function runGeoCheck(base: string, cfg: GeoConfig, brands: string[]): Promise<Finding[]> {
  const bad = configProblems(cfg);
  if (bad.length) return bad;
  const root = new URL(base.endsWith('/') ? base : base + '/');
  const out: Finding[] = [];
  const ccbot = FETCH_UAS.CCBot;
  const paths = [...new Set(['/', ...cfg.pages.map((p) => p.path), ...(cfg.long_term ? ['/changelog'] : [])])];

  // GeFeiSites 引擎每站都出 robots.txt；没有就是哪里不对（RFC 允许缺省放行，但我们要求显式写明）
  const robots = await get(new URL('/robots.txt', root).href, ccbot);
  if (robots.status !== 200) out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `返回 ${robots.status}；每站要有明确放行 AI 爬虫的 robots.txt` });
  else
    for (const [kind, bots] of Object.entries(AI_BOTS))
      for (const bot of bots) {
        const blocked = paths.filter((p) => !robotsAllows(robots.html, bot, p));
        if (blocked.length)
          out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `${kind}爬虫 ${bot} 被禁抓 ${blocked.join('、')}；去掉禁它的规则。Cloudflare 托管 robots.txt 或「禁止 AI 训练」开关加的也算，要在 Cloudflare 关掉` });
      }

  for (const [bot, ua] of Object.entries(FETCH_UAS)) {
    const r = await get(root.href, ua);
    if (r.status !== 200) out.push({ rule: 'AI 爬虫放行', where: `首页（${bot}）`, detail: `返回 ${r.status}；查 Cloudflare 的 AI 爬虫设置、Bot Fight Mode 和 WAF 规则` });
  }

  let home = '';
  for (const pg of cfg.pages) {
    const r = await get(new URL(pg.path, root).href, ccbot);
    if (pg.path === '/') home = r.html;
    if (r.status !== 200) {
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `用 CCBot 打开返回 ${r.status}` });
      continue;
    }
    for (const f of missingFacts(r.html, pg.facts))
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `去掉脚本和隐藏内容后正文里找不到「${f}」；写进服务器直出的可见 HTML，不放图片里、不靠脚本展开` });
    for (const f of [...blufProblems(r.html, pg.facts), ...footnoteProblems(r.html), ...selfRankProblems(r.html, brands)]) out.push({ ...f, where: `${pg.path} ${f.where}` });
  }

  if (cfg.long_term) {
    out.push(...changelogProblems(await get(new URL('/changelog', root).href, ccbot)));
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
  const brands = [siteJson.name ?? '', site];
  const found = await runGeoCheck(base, cfg, brands);
  for (const f of found) console.log(`[${f.rule}] ${f.where} — ${f.detail}`);
  if (found.length) {
    console.error(`共 ${found.length} 处不合规（规则见 shared/geo-rules.md）`);
    process.exit(1);
  }
  console.log(`GEO 检查全部通过（${cfg.pages.length} 个页面${cfg.long_term ? '，含 /changelog 和 sameAs' : ''}）`);
}
