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
      // 爬虫名要是产品标识（字母、_、-）或 *，别的写法无效、整行不算（RFC 9309 §2.2.1）
      if (val !== '*' && !/^[A-Za-z_-]+$/.test(val)) continue;
      if (!cur || inRules) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      inRules = false;
    } else if ((key === 'allow' || key === 'disallow') && cur) {
      // 路径规则必须以 / 开头、中间没有空白和控制字符（RFC 9309 §2.2.2，空格要写成 %20）；空规则合法但不限制任何路径；别的写法无效，整行不算、也不结束这一组的爬虫名
      if (val === '') inRules = true;
      else if (/^\/[^\s\x00-\x1f\x7f]*$/.test(val)) {
        cur.rules.push({ allow: key === 'allow', pattern: normPath(val) });
        inRules = true;
      }
    }
    // Sitemap 等别的指令不属于任何组，不改变解析状态
  }
  return groups;
}

/** 规则和路径统一成同一种写法再比（RFC 9309 §2.2.2）：非保留字符的转义解开，其余转义统一大写，非 ASCII 字符按 UTF-8 转义 */
export function normPath(p: string): string {
  let out = '';
  for (const ch of p) out += /[\x21-\x7e]/.test(ch) ? ch : [...new TextEncoder().encode(ch)].map((b) => '%' + b.toString(16).toUpperCase().padStart(2, '0')).join('');
  return out.replace(/%([0-9a-f]{2})/gi, (_, h: string) => {
    const c = String.fromCharCode(parseInt(h, 16));
    return /[A-Za-z0-9\-._~]/.test(c) ? c : '%' + h.toUpperCase();
  });
}

function ruleMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

/** bot 能不能抓 path（含查询串）：取名字匹配的组（同名多组合并），没有就用 *；最长的匹配规则决定，一样长时 Allow 赢 */
export function robotsAllows(robots: string, bot: string, path: string): boolean {
  const groups = parseRobots(robots);
  const name = bot.toLowerCase();
  let picked = groups.filter((g) => g.agents.includes(name));
  if (!picked.length) picked = groups.filter((g) => g.agents.includes('*'));
  let best: { allow: boolean; len: number } | null = null;
  for (const r of picked.flatMap((g) => g.rules)) {
    if (!ruleMatches(r.pattern, normPath(path))) continue;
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
  parentNode?: Node;
  value?: string;
}

export const parseHtml = (html: string) => parse(html) as unknown as Node;
const attr = (n: Node, k: string) => n.attrs?.find((a) => a.name === k)?.value;
const SKIP = new Set(['script', 'style', 'template', 'head', 'svg', 'math']);
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul', 'option', 'button']);

/** 访客和不跑脚本的爬虫都看得到的内容：不在脚本、样式、模板、<head> 里，不带 hidden / aria-hidden / display:none */
const hiddenEl = (n: Node) => attr(n, 'hidden') !== undefined || attr(n, 'aria-hidden') === 'true' || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(n, 'style') ?? '');

/** 默认收起的 <details> 只露出 <summary>：要点开才看得到的不算静态可见内容 */
const shown = (n: Node) => (n.tagName === 'details' && attr(n, 'open') === undefined ? (n.childNodes ?? []).filter((c) => c.tagName === 'summary') : (n.childNodes ?? []));

export function textOf(n: Node): string {
  let out = '';
  const walk = (x: Node) => {
    if (x.nodeName === '#text') return void (out += x.value ?? '');
    if (x.tagName && (SKIP.has(x.tagName) || hiddenEl(x))) return;
    const block = x.tagName && BLOCK.has(x.tagName);
    if (block) out += ' ';
    shown(x).forEach(walk);
    if (block) out += ' ';
  };
  walk(n);
  return out.replace(/\s+/g, ' ').trim();
}

/** 去掉脚本后的正文纯文本 */
export const staticText = (html: string) => textOf(parseHtml(html));

function* walkEls(n: Node, skipHidden = true): Generator<Node> {
  for (const c of skipHidden ? shown(n) : (n.childNodes ?? [])) {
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
  // 侧栏、导航、页头页脚、表单里的段落不算正文首段
  const side = new Set<Node>();
  for (const e of walkEls(main)) if (['aside', 'nav', 'header', 'footer', 'form'].includes(e.tagName!)) for (const d of walkEls(e)) side.add(d);
  let seenH1 = false;
  for (const e of walkEls(main)) {
    if (e.tagName === 'h1') seenH1 = true;
    else if (seenH1 && e.tagName === 'p' && !side.has(e)) {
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

/** sameAs 认的官方账号页：平台和它的账号页路径（GitHub 用户或组织主页、YouTube 频道或句柄……），项目页、登录页、视频页都不算 */
const SEG = '[A-Za-z0-9][\\w.-]*';
const ACCOUNT_PAGES: Record<string, RegExp> = {
  // GitHub 用户名：字母数字和单个连字符，1–39 位，没有点（github.com/favicon.ico 这类站点文件不算）
  'github.com': /^\/(?!(login|join|signup|logout|about|features|pricing|explore|topics|trending|collections|marketplace|sponsors|settings|search|notifications|new|organizations|orgs|enterprise|team|security|site|contact|apps)\/?$)[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/?$/i,
  'gitlab.com': new RegExp(`^/(?!(users|explore|help|search|dashboard|projects)/?$)${SEG}/?$`, 'i'),
  'x.com': new RegExp(`^/(?!(home|login|i|explore|search|settings|intent|share|signup|tos|privacy|messages|notifications|compose)/?$)\\w{1,15}/?$`, 'i'),
  'twitter.com': new RegExp(`^/(?!(home|login|i|explore|search|settings|intent|share|signup|tos|privacy|messages|notifications|compose)/?$)\\w{1,15}/?$`, 'i'),
  // YouTube 句柄可以是各国文字（解码后比），3–30 个字符；也认 channel/UC…、c/、user/
  'youtube.com': new RegExp(`^/(@[\\p{L}\\p{M}\\p{N}._·-]{3,30}|channel/UC[\\w-]{22}|c/${SEG}|user/${SEG})/?$`, 'u'),
  'facebook.com': new RegExp(`^/(?!(login|watch|groups|events|marketplace|gaming|help|policies|privacy|share|sharer)/?$)${SEG}/?$`, 'i'),
  'instagram.com': new RegExp(`^/(?!(p|reel|reels|explore|accounts|stories|direct)/?$)${SEG}/?$`, 'i'),
  'tiktok.com': /^\/@[\w.-]+\/?$/,
  'threads.net': /^\/@[\w.-]+\/?$/,
  'linkedin.com': new RegExp(`^/(company|in|school)/${SEG}/?$`),
  'reddit.com': new RegExp(`^/(r|user|u)/${SEG}/?$`),
  'bsky.app': /^\/profile\/[\w.:-]+\/?$/,
  'medium.com': /^\/@[\w.-]+\/?$/,
  'producthunt.com': new RegExp(`^/(@[\\w.-]+|products/${SEG})/?$`),
  'discord.gg': new RegExp(`^/${SEG}/?$`),
  'discord.com': new RegExp(`^/invite/${SEG}/?$`),
  'crunchbase.com': new RegExp(`^/organization/${SEG}/?$`),
  'wikidata.org': /^\/wiki\/Q\d+\/?$/,
  'wikipedia.org': /^\/wiki\/[^/:]+$/,
  'huggingface.co': new RegExp(`^/(?!(models|datasets|spaces|docs|login|join|pricing|blog)/?$)${SEG}/?$`, 'i'),
  't.me': new RegExp(`^/(?!(s|share|joinchat)/?$)\\w{5,32}/?$`, 'i'),
  'space.bilibili.com': /^\/\d+\/?$/,
  'weibo.com': /^\/(u\/\d+|n\/[^/]+|\d+)\/?$/,
  'zhihu.com': new RegExp(`^/(people|org)/${SEG}/?$`),
  'note.com': new RegExp(`^/${SEG}/?$`),
};

export function isAccountUrl(u: unknown): boolean {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    if (url.protocol !== 'https:' || url.search || url.hash) return false;
    const h = url.hostname.replace(/^(www|m|mobile)\./, '');
    // itch.io 的账号在子域名上（xxx.itch.io/），主页就是账号页
    if (h.endsWith('.itch.io') && h !== 'itch.io') return url.pathname === '/';
    const host = h.endsWith('.wikipedia.org') ? 'wikipedia.org' : h;
    const path = decodeURIComponent(url.pathname);
    // 站点文件（图标、图片、脚本、页面文件）不是账号页
    if (/\.(ico|png|jpe?g|gif|svg|webp|avif|css|js|mjs|json|xml|txt|pdf|html?|php|zip)$/i.test(path)) return false;
    return !!ACCOUNT_PAGES[host]?.test(path);
  } catch {
    return false;
  }
}

const SCHEMA = /^https?:\/\/schema\.org\/?$/;

/** 首页代表本站的 Schema.org Organization（url 或 @id 解析后在本站）有没有 sameAs 指向官方账号页 */
export function sameAsProblems(html: string, pageUrl: string): Finding[] {
  const base = new URL(pageUrl);
  const bare = base.hostname.replace(/^www\./, '');
  const onSite = (u: unknown) => {
    if (typeof u !== 'string') return false;
    try {
      return new URL(u, base).hostname.replace(/^www\./, '') === bare;
    } catch {
      return false;
    }
  };
  const orgs: Record<string, unknown>[] = [];
  const walk = (v: unknown, schema: boolean) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, schema));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    let sc = schema;
    const ctx = o['@context'];
    if (ctx !== undefined) {
      const list = Array.isArray(ctx) ? ctx : [ctx];
      // 只认常规 Schema.org 写法：字符串 https://schema.org，或只写了 @vocab（和 @language）的对象；改写了词的上下文不认
      const plain = (c: unknown) => (typeof c === 'string' && SCHEMA.test(c)) || (!!c && typeof c === 'object' && !Array.isArray(c) && SCHEMA.test(String((c as Record<string, unknown>)['@vocab'] ?? '')) && Object.keys(c).every((k) => k === '@vocab' || k === '@language'));
      sc = list.length > 0 && list.every(plain);
    }
    const t = o['@type'];
    if (sc && (Array.isArray(t) ? t : [t]).some((x) => typeof x === 'string' && /^(https?:\/\/schema\.org\/)?(Organization|Corporation|OnlineBusiness)$/.test(x))) orgs.push(o);
    for (const [k, x] of Object.entries(o)) if (k !== '@context') walk(x, sc);
  };
  for (const s of walkEls(parseHtml(html), false)) {
    if (s.tagName !== 'script' || (attr(s, 'type') ?? '').trim().toLowerCase() !== 'application/ld+json') continue;
    const json = (s.childNodes ?? []).map((c) => c.value ?? '').join('');
    try {
      walk(JSON.parse(json), false);
    } catch {
      return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '有一段结构化数据不是合法 JSON' }];
    }
  }
  const mine = orgs.filter((o) => onSite(o.url) || onSite(o['@id']));
  if (!mine.length) return [{ rule: 'sameAs', where: '首页 JSON-LD', detail: '没有代表本站的 Schema.org Organization（url 或 @id 指向本站）；长期站在首页结构化数据里加上，sameAs 列官方社媒 / GitHub 账号页' }];
  const ok = mine.some((o) => (Array.isArray(o.sameAs) ? o.sameAs : [o.sameAs]).some(isAccountUrl));
  return ok ? [] : [{ rule: 'sameAs', where: '首页 Organization', detail: 'sameAs 没有官方账号页（GitHub、X、YouTube 等平台上的账号地址，不是平台首页、不是文件）' }];
}

const noindexIn = (v: string) => /(^|[\s,:])(noindex|none)\b/i.test(v);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const monthNo = (m: string) => MONTHS.indexOf(m.toLowerCase().slice(0, 3)) + 1;
const realDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** 文字里的真实日期（2026-12-29、Dec 29, 2026、29 December 2026、2026年12月29日），不存在的日子不算 */
export function datesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) if (realDate(+m[1], +m[2], +m[3])) out.push(m[0]);
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.? (\\d{1,2}),? (\\d{4})\\b`, 'gi'))) {
    const mo = monthNo(m[1]);
    if (mo && realDate(+m[3], mo, +m[2])) out.push(m[0]);
  }
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2}) ${MONTH}\\.? (\\d{4})\\b`, 'gi'))) {
    const mo = monthNo(m[2]);
    if (mo && realDate(+m[3], mo, +m[1])) out.push(m[0]);
  }
  for (const m of text.matchAll(/(\d{4})年(\d{1,2})月(\d{1,2})日/g)) if (realDate(+m[1], +m[2], +m[3])) out.push(m[0]);
  return out;
}

/** /changelog：同站、最终地址还是 /changelog、200、可收录、H1 是更新日志、正文（不含页头页脚侧栏）至少一条带真实日期的记录 */
export function changelogProblems(r: { status: number; html: string; url: string; requested: string; xRobots: string }): Finding[] {
  const where = '/changelog';
  if (r.status !== 200) return [{ rule: '/changelog', where, detail: `返回 ${r.status}；长期站要有公开的更新日志页` }];
  const out: Finding[] = [];
  const fin = new URL(r.url);
  if (fin.origin !== new URL(r.requested).origin || !/^\/changelog\/?$/.test(fin.pathname)) out.push({ rule: '/changelog', where, detail: `跳到了 ${r.url}；更新日志要在本站 /changelog 本身` });
  if (noindexIn(r.xRobots)) out.push({ rule: '/changelog', where, detail: `响应头 X-Robots-Tag 是「${r.xRobots}」；更新日志要能被收录` });
  const doc = parseHtml(r.html);
  for (const m of [...walkEls(doc, false)].filter((e) => e.tagName === 'meta')) {
    const n = (attr(m, 'name') ?? '').toLowerCase();
    if (/^(robots|googlebot|bingbot|ccbot|gptbot)$/.test(n) && noindexIn(attr(m, 'content') ?? '')) out.push({ rule: '/changelog', where, detail: `<meta name="${n}"> 设了 noindex；更新日志要能被收录` });
  }
  const els = [...walkEls(doc)];
  const h1 = els.find((e) => e.tagName === 'h1');
  if (!h1 || !/change\s*log|release notes|what'?s new|updates|更新|変更履歴|アップデート/i.test(textOf(h1))) out.push({ rule: '/changelog', where, detail: 'H1 不像更新日志（Changelog / Release notes / 更新日志）' });
  // 记录只在正文里找：页头、页脚、导航、侧栏整棵子树都不算（读外层容器的文字时也跳过它们）
  const SIDE = ['header', 'footer', 'nav', 'aside'];
  // dates：日期取 <time datetime> 和文字；说明不含 <time> 里的显示文字（那是日期本身）
  const bodyText = (n: Node, dates: boolean): string => {
    let t = '';
    const walk = (x: Node) => {
      if (x.nodeName === '#text') return void (t += x.value ?? '');
      if (x.tagName && (SKIP.has(x.tagName) || hiddenEl(x) || SIDE.includes(x.tagName))) return;
      if (x.tagName === 'time') {
        if (dates) t += ' ' + (attr(x, 'datetime') ?? '') + ' ';
        else return void (t += ' ');
      }
      const block = x.tagName && BLOCK.has(x.tagName);
      if (block) t += ' ';
      shown(x).forEach(walk);
      if (block) t += ' ';
    };
    walk(n);
    return t.replace(/\s+/g, ' ').trim();
  };
  const inSide = (e: Node) => {
    for (let x: Node | undefined = e; x; x = x.parentNode) if (x.tagName && SIDE.includes(x.tagName)) return true;
    return false;
  };
  // 说明：去掉日期、月份星期名、数字和标点后还剩写了改动的字，且不是「Coming soon」这类占位语（短的「Fixed typos.」也算）
  const PLACEHOLDER = /^(coming soon|soon|tbd|tba|todo|wip|stay tuned|more (to come|soon)|placeholder|lorem ipsum|n\/a|none|nothing yet|即将上线|敬请期待|待更新|暂无|準備中|近日公開|coming)$/i;
  const described = (t: string) => {
    let rest = datesIn(t).reduce((acc, d) => acc.replace(d, ' '), t);
    rest = rest.replace(new RegExp(`\\b${MONTH}\\b|\\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\\b|[\\d\\p{P}\\p{S}]+`, 'giu'), ' ').replace(/\s+/g, ' ').trim();
    return /[\p{L}]{2,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(rest) && !PLACEHOLDER.test(rest);
  };
  const level = (x: Node) => (/^h[1-6]$/.test(x.tagName ?? '') ? Number(x.tagName![1]) : 0);
  // 一条记录：最里层的记录容器（列表项、article、section、dd、表格行：里面不再套这些容器，且最多一个小标题），或者单独的段落、小标题、dt。
  // 容器里日期和说明各占一段也算同一条；并列的两个容器、或一个容器里两个小标题下的内容，不拼在一起。
  const CONTAINER = ['li', 'article', 'section', 'dd', 'tr'];
  const LEAF = ['p', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt'];
  let entry = false;
  for (const e of els) {
    if (entry) break;
    if (inSide(e) || ![...CONTAINER, ...LEAF].includes(e.tagName!)) continue;
    if (CONTAINER.includes(e.tagName!)) {
      const inner = [...walkEls(e)];
      if (inner.some((x) => CONTAINER.includes(x.tagName!)) || inner.filter((x) => level(x)).length > 1) continue;
    }
    if (!datesIn(bodyText(e, true)).length) continue;
    if (described(bodyText(e, false))) {
      entry = true;
      continue;
    }
    if (!level(e) && e.tagName !== 'dt') continue;
    // 标题或 dt 只有日期：说明要在同一小节里（同一个父元素下、到下一个同级或更高级标题为止；dt 只看紧跟的 dd）
    const sibs = (e.parentNode?.childNodes ?? []).filter((x) => x.tagName);
    for (const x of sibs.slice(sibs.indexOf(e) + 1)) {
      if (e.tagName === 'dt' ? x.tagName !== 'dd' : level(x) && level(x) <= level(e)) break;
      if (!inSide(x) && described(bodyText(x, false))) {
        entry = true;
        break;
      }
      if (e.tagName === 'dt') break;
    }
  }
  if (!entry) out.push({ rule: '/changelog', where, detail: '正文里没有带真实日期的更新记录（页头页脚、隐藏内容里的日期不算）；每条写日期和改了什么' });
  return out;
}

async function get(url: string, ua: string): Promise<{ status: number; html: string; url: string; requested: string; xRobots: string; type: string }> {
  const r = await fetch(url, { headers: { 'user-agent': ua }, redirect: 'follow' });
  return { status: r.status, html: await r.text(), url: r.url || url, requested: url, xRobots: r.headers.get('x-robots-tag') ?? '', type: r.headers.get('content-type') ?? '' };
}

/** geo.json 写得对不对；root 是站点根网址，用来确认页面都在本站 */
export function configProblems(cfg: unknown, root = 'https://example.com/'): Finding[] {
  const out: Finding[] = [];
  const c = cfg as Partial<GeoConfig>;
  if (typeof c?.long_term !== 'boolean') out.push({ rule: 'geo.json', where: 'long_term', detail: '要写 true 或 false（长期运营、变现的站写 true）' });
  if (!Array.isArray(c?.pages) || !c.pages.length) return [...out, { rule: 'geo.json', where: 'pages', detail: '至少列首页 "/"' }];
  const origin = new URL(root).origin;
  c.pages.forEach((p, i) => {
    const path = p?.path;
    let inSite = false;
    try {
      inSite = typeof path === 'string' && path.startsWith('/') && !/[\\#]/.test(path) && new URL(path, root).origin === origin;
    } catch {}
    if (!inSite) out.push({ rule: 'geo.json', where: `pages[${i}].path`, detail: '写本站路径，以 / 开头，不带 #、反斜杠和别的域名' });
    if (!Array.isArray(p?.facts) || !p.facts.length) out.push({ rule: 'geo.json', where: `pages[${i}].facts`, detail: '每页至少一条，第一条是这一页的核心定位' });
    else p.facts.forEach((f, j) => (typeof f !== 'string' || !f.trim()) && out.push({ rule: 'geo.json', where: `pages[${i}].facts[${j}]`, detail: '不能为空' }));
  });
  if (!c.pages.some((p) => p?.path === '/')) out.push({ rule: 'geo.json', where: 'pages', detail: '要包含首页 "/"' });
  return out;
}

export async function runGeoCheck(base: string, cfg: GeoConfig, brands: string[]): Promise<Finding[]> {
  const root = new URL(base.endsWith('/') ? base : base + '/');
  const bad = configProblems(cfg, root.href);
  if (bad.length) return bad;
  const out: Finding[] = [];
  const ccbot = FETCH_UAS.CCBot;
  // robots 要查的地址：请求的和跳转后实际落到的（路径 + 查询串）
  const robotPaths = new Set<string>();
  const fetchPage = async (path: string) => {
    const r = await get(new URL(path, root).href, ccbot);
    const req = new URL(r.requested);
    const fin = new URL(r.url);
    robotPaths.add(req.pathname + req.search);
    if (fin.origin !== root.origin) out.push({ rule: '跳到站外', where: path, detail: `跳到了 ${r.url}；要查的页面必须在本站` });
    else robotPaths.add(fin.pathname + fin.search);
    return r;
  };

  let home = '';
  let homeUrl = root.href;
  const paths = cfg.pages.some((p) => p.path === '/') ? cfg.pages : [{ path: '/', facts: [] }, ...cfg.pages];
  for (const pg of paths) {
    const r = await fetchPage(pg.path);
    if (pg.path === '/') [home, homeUrl] = [r.html, r.url];
    if (r.status !== 200) {
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `用 CCBot 打开返回 ${r.status}` });
      continue;
    }
    for (const f of missingFacts(r.html, pg.facts))
      out.push({ rule: '静态 HTML 事实', where: pg.path, detail: `去掉脚本、隐藏和默认收起的内容后正文里找不到「${f}」；写进服务器直出的可见 HTML，不放图片里、不靠脚本或点开才出现` });
    for (const f of [...blufProblems(r.html, pg.facts), ...footnoteProblems(r.html), ...selfRankProblems(r.html, brands)]) out.push({ ...f, where: `${pg.path} ${f.where}` });
  }
  if (cfg.long_term) {
    const cl = await fetchPage('/changelog');
    out.push(...changelogProblems(cl));
    out.push(...sameAsProblems(home, homeUrl));
  }

  // 每个实测的爬虫首页：要 200、落在本站，落地地址也要按它自己的 robots 规则放行（有的站只对某些爬虫跳转）
  const botPaths = new Map<string, string[]>();
  for (const [bot, ua] of Object.entries(FETCH_UAS)) {
    const r = await get(root.href, ua);
    const fin = new URL(r.url);
    if (r.status !== 200) out.push({ rule: 'AI 爬虫放行', where: `首页（${bot}）`, detail: `返回 ${r.status}；查 Cloudflare 的 AI 爬虫设置、Bot Fight Mode 和 WAF 规则` });
    if (fin.origin !== root.origin) out.push({ rule: '跳到站外', where: `首页（${bot}）`, detail: `跳到了 ${r.url}；爬虫打开首页要留在本站` });
    else botPaths.set(bot, [fin.pathname + fin.search]);
  }

  // GeFeiSites 引擎每站都出 robots.txt；没有、或回来的不是 robots 文件（HTML 缺页、验证页），都算没写明放行
  const robots = await get(new URL('/robots.txt', root).href, ccbot);
  if (robots.status !== 200) out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `返回 ${robots.status}；每站要有明确放行 AI 爬虫的 robots.txt` });
  else if (robots.type.split(';')[0].trim().toLowerCase() !== 'text/plain' || !parseRobots(robots.html).length)
    out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `回来的不是 robots 文件（类型 ${robots.type || '未知'}、没有 User-agent 组）；要有 text/plain 的 robots.txt` });
  else
    for (const [kind, bots] of Object.entries(AI_BOTS))
      for (const bot of bots) {
        const blocked = [...robotPaths, ...(botPaths.get(bot) ?? [])].filter((p, i, all) => all.indexOf(p) === i && !robotsAllows(robots.html, bot, p));
        if (blocked.length)
          out.push({ rule: 'AI 爬虫放行', where: '/robots.txt', detail: `${kind}爬虫 ${bot} 被禁抓 ${blocked.join('、')}；去掉禁它的规则。Cloudflare 托管 robots.txt 或「禁止 AI 训练」开关加的也算，要在 Cloudflare 关掉` });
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
