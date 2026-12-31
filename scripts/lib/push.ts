import { call } from './mcp.ts';
import { engineItems, localItems, siteDir, type Items } from './items.ts';
import { plan, readBase, type Base } from './sync.ts';

/** 站内数据（公共存储）在引擎里没有草稿，写进去正式站立刻生效：只有 push-data.ts 能推。 */
export const isData = (key: string) => key.startsWith('data:');

export interface Prepared {
  dir: string;
  local: Items;
  engine: Items;
  base: Base;
  /** 站内数据以外的改动：写到草稿 */
  drafts: string[];
  remove: string[];
  /** 站内数据的改动：发布后用 push-data.ts 推 */
  data: string[];
}

/** 对比仓库和引擎；引擎里有仓库没有的改动时说明怎么办并退出（页面和站内数据都算）。 */
export async function prepare(domain: string): Promise<Prepared> {
  const dir = siteDir(process.cwd(), domain);
  const local = localItems(dir);
  const engine = await engineItems(domain, local);
  const base = readBase(dir);
  const p = plan(local, engine, base);
  if (p.conflicts.length || p.engineOnly.length) {
    console.error('引擎里有仓库没有的改动（比如 SEO Agent 直接在引擎里改的），先拉回来再推：');
    for (const k of [...p.conflicts, ...p.engineOnly]) console.error(`  ${k}`);
    console.error(`运行 node scripts/pull.ts ${domain}，用 git diff 看清楚、合进你的改动后再推。`);
    process.exit(1);
  }
  return { dir, local, engine, base, drafts: p.push.filter((k) => !isData(k)), remove: p.remove, data: p.push.filter(isData) };
}

export interface Published {
  /** 线上是哪一版；确认不了时是 0 */
  version: number;
  /** 还没发布的改动 */
  pending: string[];
  /** 拿不到可靠证据的原因：和没发布一样不能推 */
  unsure?: string;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
function must(ok: boolean, why: string): asserts ok {
  if (!ok) throw new Error(why);
}

/** 引擎现在的线上状态，只取判断发布要用的几项；看不懂就抛错 */
async function liveState(domain: string): Promise<{ status: unknown; version: number; revision: number; edited: string; ready: string[] }> {
  const s = await call<Record<string, any>>('get_site', { site: domain });
  const { status, live_version: version } = s?.site ?? {};
  if (status !== 'live') return { status, version: 0, revision: 0, edited: '', ready: [] };
  must(isCount(version) && version > 0, 'get_site 的 live_version 不是版本号');
  must(isCount(s.draft_revision), 'get_site 没有 draft_revision');
  must(Array.isArray(s.pages), 'get_site 没有页面清单');
  const edited = s.unpublished_changes;
  must(edited === undefined || Number.isFinite(Date.parse(edited?.last_change_at)), 'get_site 的 unpublished_changes 看不懂');
  // 引擎发布时收 ready 的页面，首页是 draft 也收，off 的都不收（draftdiff.ts、publish.ts）
  const ready = s.pages.filter((p: any) => p?.status === 'ready' || (p?.path === '/' && p.status === 'draft')).map((p: any) => p.path);
  return { status, version, revision: s.draft_revision, edited: edited?.last_change_at ?? '', ready };
}

/**
 * 向引擎确认草稿都已发布（字段出处：引擎 src/core/tools.ts、draftdiff.ts、store.ts、webtools.ts）。
 * 引擎读库失败时，get_site 会省略 unpublished_changes、把修订号给成 0，draft_changes 会返回空列表，所以「没说有改动」不算证据：
 * - 主题、页面、设置：version_diff 拿线上那一版的留档和草稿比，读不到会报错；
 * - 在线工具：draft_changes，修订号、条数要对得上。修订号是 0 时分不清没改过还是没读到，只有线上页面都不用工具才放行
 *   （留档只收页面用到的工具，页面和线上一样、又都没挂工具，就没有工具要发布）；
 * - 游戏：没有接口能读线上留档里的游戏，改为打开正式站上用到它的每个页面（引擎拿留档生成的），核对名字、嵌入地址、封面。
 * 已知限制：当前脚本所用接口看不到游戏删除（引擎不让删页面还在用的游戏，所以删掉的都没有页面在用）；
 * 页面上不显示的游戏字段（来源说明 source、备用嵌入地址 sources、meta）改了没发布也核对不到。
 * 全部查完再读一次线上状态，中间有任何变化都不算数。
 */
export async function checkPublished(domain: string): Promise<Published> {
  try {
    const before = await liveState(domain);
    if (before.status !== 'live') return { version: 0, pending: [`这个站现在不在线上（状态 ${before.status}）`] };
    const { version } = before;

    const [diff, draft, toolList, games] = await Promise.all([
      call<Record<string, any>>('version_diff', { site: domain, from: version, to: 'draft' }),
      call<Record<string, any>>('draft_changes', { site: domain }),
      call<{ tools: Record<string, any>[] }>('site_tool_list', { site: domain }),
      call<Record<string, any>[]>('game_list', { site: domain }),
    ]);
    const counts = diff?.pages?.counts;
    must(diff?.from?.version === version && diff.to?.version === 'draft', 'version_diff 比的不是线上那一版和草稿');
    must(Array.isArray(diff.theme) && [counts?.added, counts?.changed, counts?.removed].every(isCount) && typeof diff.settings_changed === 'boolean', 'version_diff 的结果不全');
    const { revision, since_revision: since, count, changes } = draft ?? {};
    must(isCount(revision) && isCount(since) && isCount(count) && Array.isArray(changes) && count === changes.length, 'draft_changes 的结果不全');
    // 有比线上新的修订号就一定列得出改动；带 note 说明不知道线上那版的修订号，那时引擎从 0 号列起
    must(revision === before.revision && revision >= since && revision > since === changes.length > 0 && (!draft.note || since === 0), 'draft_changes 的修订号和改动列表对不上');
    must(Array.isArray(toolList?.tools) && toolList.tools.every((t) => Array.isArray(t?.pages)), '在线工具列表不全');
    must(Array.isArray(games), 'game_list 的结果不全');

    const pending = [
      ...diff.theme.map((t: any) => `主题文件 ${t.path}`),
      ...['added', 'changed', 'removed'].flatMap((k) => (counts[k] ? [`页面${{ added: '新加', changed: '修改', removed: '删除' }[k]} ${counts[k]} 个：${(diff.pages[k] ?? []).slice(0, 10).join('、')}`] : [])),
      ...(diff.settings_changed ? [`站点设置 ${(diff.settings_keys ?? []).join('、')}`] : []),
      ...(await changedGames(domain, games, before.ready)),
      ...changes.filter((c: any) => c.kind === 'tool' || c.op === 'delete').map((c: any) => `${c.op === 'delete' ? '删除' : '修改'} ${c.kind === 'tool' ? '在线工具' : c.kind} ${c.path}`),
    ];
    if (!pending.length && (changes.length || before.edited)) pending.push('引擎记着上次发布之后又改过');
    if (pending.length && draft.note) pending.push(draft.note);
    if (!pending.length && revision === 0) {
      const used = toolList.tools.filter((t) => t.pages.length).map((t) => t.key);
      must(!used.length, `修订号是 0，分不清在线工具 ${used.join('、')} 是没改过还是没读到。手动确认：把这几个工具照仓库原样用 site_tool_put 重新存一次，体检后 publish，引擎从那一版起就有修订号可以核对`);
    }

    const after = await liveState(domain);
    must(JSON.stringify(after) === JSON.stringify(before), `检查的时候线上或草稿变了（线上 v${before.version} → v${after.version}，修订号 ${before.revision} → ${after.revision}，上线的页面 ${before.ready.length} → ${after.ready.length} 个，没发布的改动 ${before.edited || '无'} → ${after.edited || '无'}）`);
    return { version, pending };
  } catch (e) {
    return { version: 0, pending: [], unsure: (e as Error).message };
  }
}

/**
 * 访客会点的链接在数据的哪个字段：域名 → 集合 → 字段名（数据是一组行，每行一个链接）。
 * 站内数据里新加了给访客点的链接，就在这里登记；没登记的集合不查链接，推的时候会写明。
 */
const LINK_FIELDS: Record<string, Record<string, string>> = {
  // 搜索和收藏的卡片点 h：站内的以 / 开头，外链是 https://（nekoarcade 仓库 theme/script.js 的 valid）
  'nekoarcade.com': { catalog: 'h' },
};

/** 这项数据里要查的本站网址；bad 是访客端不认的写法。没登记链接字段的返回 null。 */
export function siteLinks(domain: string, key: string, item: unknown): { urls: string[]; bad: string[] } | null {
  const field = LINK_FIELDS[domain]?.[key.slice('data:'.length).split('/')[0]];
  if (!field) return null;
  const rows = (item as { value?: unknown }).value;
  if (!Array.isArray(rows)) return { urls: [], bad: [`${key} 不是一组行`] };
  const urls = new Set<string>();
  const bad: string[] = [];
  rows.forEach((row, i) => {
    const link: unknown = row?.[field];
    if (typeof link !== 'string' || !/^(\/(?![/\\])|https?:\/\/)/.test(link) || !URL.canParse(link, `https://${domain}`)) {
      bad.push(`${key} 第 ${i + 1} 行的 ${field}：${JSON.stringify(link)}（要以 / 或 https:// 开头）`);
      return;
    }
    const u = new URL(link, `https://${domain}`);
    u.hash = '';
    if (sameSite(u, domain)) urls.add(u.href);
  });
  return { urls: [...urls], bad };
}

const sameSite = (u: URL, domain: string) => u.hostname.replace(/^www\./, '') === domain;

/** 像访客一样打开正式站的网址，跟着站内跳转走；最后是 200 就返回回包，不是就返回原因。 */
async function visit(domain: string, href: string): Promise<Response | string> {
  let u = new URL(href);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': 'gefeisites-sites-scripts/1.0' }, signal: AbortSignal.timeout(30_000) });
      if (r.status === 200) return r;
      await r.body?.cancel();
      const to = r.headers.get('location');
      if (r.status < 300 || r.status > 399 || !to) return `返回 ${r.status}`;
      u = new URL(to, u);
      if (!sameSite(u, domain)) return `跳到了别的网站 ${u.host}`;
    }
    return '跳转次数太多';
  } catch (e) {
    return `没连上：${((e as Error).cause as Error | undefined)?.message ?? (e as Error).message}`;
  }
}

/** 同时处理 8 个，免得一下子打满正式站 */
async function each<T>(items: T[], run: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) await run(queue.shift()!);
  }));
}

/** 逐个打开，返回打不开的「网址（原因）」。 */
export async function closedLinks(domain: string, urls: string[]): Promise<string[]> {
  const closed: string[] = [];
  await each([...new Set(urls)], async (u) => {
    const r = await visit(domain, u);
    if (typeof r === 'string') closed.push(`${u}（${r}）`);
    else await r.body?.cancel();
  });
  return closed.sort();
}

const unescape = (s: string) => s.replace(/&(lt|gt|quot|#39|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]!);
const fileName = (url: unknown) => (typeof url === 'string' ? url.replace(/[?#].*$/, '').replace(/^.*\//, '') : '');

/**
 * 页面里引擎写出来的游戏信息：名字、封面在 VideoGame 结构化数据里，嵌入地址在播放器容器上。
 * 容器属性本名是 data-gf-frame / data-gf-src，抹掉引擎特征的站中间那段会换掉，所以认「同一个标签上同一个前缀的 -frame 和 -src」。
 */
export function gameOnPage(html: string): { title: string; cover: string; iframe: string } | null {
  let ld: any;
  for (const [, text] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(text);
      ld ??= [j, ...(Array.isArray(j?.['@graph']) ? j['@graph'] : [])].find((n) => n?.['@type'] === 'VideoGame');
    } catch {
      /* 页面自己写坏的那段不算 */
    }
  }
  for (const [tag] of html.matchAll(/<[a-z][^>]*\sdata-[a-z]+-frame[^>]*>/gi)) {
    const attrs = new Map([...tag.matchAll(/\s([^\s=<>"']+)(?:="([^"]*)")?/g)].map((m) => [m[1], unescape(m[2] ?? '')]));
    for (const name of attrs.keys()) {
      const src = /^data-[a-z]+-frame$/.test(name) && attrs.get(name.replace(/frame$/, 'src'));
      if (src && typeof ld?.name === 'string') return { title: ld.name, cover: fileName(ld.image), iframe: src };
    }
  }
  return null;
}

/** 草稿里的游戏和正式站页面上的逐个核对，返回不一样的；核对不了就抛错。 */
async function changedGames(domain: string, games: Record<string, any>[], ready: string[]): Promise<string[]> {
  const jobs = games.flatMap((g) => {
    must(typeof g?.title === 'string' && Array.isArray(g.used_by), 'game_list 的结果不全');
    // 首页设置里的主游戏，引擎写成「/（首页设置里的主游戏）」
    const pages = [...new Set((g.used_by as string[]).map((p) => p.replace(/（.*$/, '')))].filter((p) => ready.includes(p));
    must(pages.length > 0, `游戏「${g.title}」没有上线的页面在用，核对不了线上是不是这一份。手动确认：不用的游戏从仓库和引擎里删掉，要用的先挂到页面上并发布`);
    return pages.map((page) => ({ g, page }));
  });
  const changed = new Set<string>();
  const unsure: string[] = [];
  await each(jobs, async ({ g, page }) => {
    const r = await visit(domain, `https://${domain}${page}`);
    const live = typeof r === 'string' ? null : gameOnPage(await r.text());
    if (!live) return void unsure.push(`${page}（${typeof r === 'string' ? r : '页面里没有游戏信息'}）`);
    const diff = [live.title !== g.title && '名字', live.iframe !== g.iframe_url && '嵌入地址', live.cover !== fileName(g.cover_url) && '封面'].filter(Boolean);
    if (diff.length) changed.add(`游戏 ${g.title}：${diff.join('、')}和正式站 ${page} 上的不一样`);
  });
  must(!unsure.length, `这些游戏页核对不了：${unsure.sort().join('、')}`);
  return [...changed].sort();
}
