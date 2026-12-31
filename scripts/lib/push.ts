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

/**
 * 向引擎确认草稿都已发布（字段出处：引擎 src/core/tools.ts、draftdiff.ts、store.ts）。
 * 引擎读库失败时，get_site 会省略 unpublished_changes，draft_changes 会返回空列表，所以「没说有改动」不算证据：
 * - 主题、页面、设置：version_diff 拿线上那一版的留档和草稿比，读不到会报错；
 * - 在线工具、游戏：每一项的 updated_at 都不晚于线上那一版开始构建的时间；
 * - 删掉的工具：draft_changes，修订号、条数要对得上。
 * 删掉的游戏引擎不留记录，查不出来。
 */
export async function checkPublished(domain: string): Promise<Published> {
  try {
    const s = await call<Record<string, any>>('get_site', { site: domain });
    const { status, live_version: version } = s?.site ?? {};
    if (status !== 'live') return { version: 0, pending: [`这个站现在不在线上（状态 ${status}）`] };
    must(isCount(version) && version > 0, 'get_site 的 live_version 不是版本号');
    must(isCount(s.draft_revision), 'get_site 没有 draft_revision');
    const edited = s.unpublished_changes;
    must(edited === undefined || Number.isFinite(Date.parse(edited?.last_change_at)), 'get_site 的 unpublished_changes 看不懂');

    const [diff, draft, toolList, games] = await Promise.all([
      call<Record<string, any>>('version_diff', { site: domain, from: version, to: 'draft' }),
      call<Record<string, any>>('draft_changes', { site: domain }),
      call<{ tools: Record<string, any>[] }>('site_tool_list', { site: domain }),
      call<Record<string, any>[]>('game_list', { site: domain }),
    ]);
    const builtAt = Date.parse(diff?.from?.built_at);
    const counts = diff?.pages?.counts;
    must(diff?.from?.version === version && diff.to?.version === 'draft' && Number.isFinite(builtAt), 'version_diff 比的不是线上那一版和草稿');
    must(Array.isArray(diff.theme) && [counts?.added, counts?.changed, counts?.removed].every(isCount) && typeof diff.settings_changed === 'boolean', 'version_diff 的结果不全');
    const { revision, since_revision: since, count, changes } = draft ?? {};
    must(isCount(revision) && isCount(since) && isCount(count) && Array.isArray(changes) && count === changes.length, 'draft_changes 的结果不全');
    // 有比线上新的修订号就一定列得出改动；带 note 说明不知道线上那版的修订号，那时引擎从 0 号列起
    must(revision === s.draft_revision && revision >= since && revision > since === changes.length > 0 && (!draft.note || since === 0), 'draft_changes 的修订号和改动列表对不上');
    must(Array.isArray(toolList?.tools) && Array.isArray(games) && [...toolList.tools, ...games].every((x) => isCount(x?.updated_at)), '在线工具或游戏没有修改时间');

    const pending = [
      ...diff.theme.map((t: any) => `主题文件 ${t.path}`),
      ...['added', 'changed', 'removed'].flatMap((k) => (counts[k] ? [`页面${{ added: '新加', changed: '修改', removed: '删除' }[k]} ${counts[k]} 个：${(diff.pages[k] ?? []).slice(0, 10).join('、')}`] : [])),
      ...(diff.settings_changed ? [`站点设置 ${(diff.settings_keys ?? []).join('、')}`] : []),
      ...toolList.tools.filter((t) => t.updated_at > builtAt).map((t) => `在线工具 ${t.key}`),
      ...games.filter((g) => g.updated_at > builtAt).map((g) => `游戏 ${g.title}`),
      ...changes.filter((c: any) => c.op === 'delete').map((c: any) => `删除 ${c.kind} ${c.path}`),
    ];
    if (!pending.length && (changes.length || edited)) pending.push('引擎记着上次发布之后又改过');
    if (pending.length && draft.note) pending.push(draft.note);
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

/** 像访客一样打开正式站的网址，跟着站内跳转走；最后不是 200 就返回原因。 */
async function whyClosed(domain: string, href: string): Promise<string | null> {
  let u = new URL(href);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': 'gefeisites-sites-scripts/1.0' }, signal: AbortSignal.timeout(30_000) });
      await r.body?.cancel();
      const to = r.headers.get('location');
      if (r.status < 300 || r.status > 399 || !to) return r.status === 200 ? null : `返回 ${r.status}`;
      u = new URL(to, u);
      if (!sameSite(u, domain)) return `跳到了别的网站 ${u.host}`;
    }
    return '跳转次数太多';
  } catch (e) {
    return `没连上：${((e as Error).cause as Error | undefined)?.message ?? (e as Error).message}`;
  }
}

/** 逐个打开，返回打不开的「网址（原因）」。同时开 8 个。 */
export async function closedLinks(domain: string, urls: string[]): Promise<string[]> {
  const closed: string[] = [];
  const queue = [...new Set(urls)];
  const worker = async () => {
    for (let u = queue.shift(); u; u = queue.shift()) {
      const why = await whyClosed(domain, u);
      if (why) closed.push(`${u}（${why}）`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return closed.sort();
}
