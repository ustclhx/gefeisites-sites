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
  const engine = await engineItems(domain);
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

interface SiteState {
  site: { status?: string; live_version?: number };
  /** 上次发布后又改过页面、主题文件或游戏时才有（引擎 get_site 的说明）；删页面、在线工具、设置不算在里面，靠 draft_changes 补 */
  unpublished_changes?: unknown;
}
interface DraftChanges {
  changes: { kind: string; path: string; op: string }[];
  note?: string;
}

/** 向引擎确认草稿都已发布。返回不能推站内数据的原因，空数组 = 都发布了。 */
export async function unpublished(domain: string): Promise<string[]> {
  const s = await call<SiteState>('get_site', { site: domain });
  if (s.site.status !== 'live' || !s.site.live_version) return ['这个站现在不在线上（没发布过，或已下线）'];
  const d = await call<DraftChanges>('draft_changes', { site: domain });
  if (!Array.isArray(d.changes)) throw new Error('draft_changes 的返回里没有 changes，确认不了有没有发布，没有推');
  const out = d.changes.map((c) => `${c.op === 'delete' ? '删除' : '修改'}还没发布：${c.kind}${c.path ? ` ${c.path}` : ''}`);
  if (out.length && d.note) out.push(d.note);
  if (s.unpublished_changes && !out.length) out.push('上次发布之后又改过页面、主题文件或游戏');
  return out;
}

function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  return v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
}

/** 数据里链到的本站页面，发布后访客仍打不开的：草稿页 publish 不会带上，定时页到点前是 404。 */
export function closedPages(domain: string, p: Pick<Prepared, 'local' | 'engine' | 'data'>, now = Date.now()): string[] {
  const closed = new Set<string>();
  for (const [key, v] of p.engine) {
    if (!key.startsWith('page:') || key === 'page:/') continue;
    const { status } = (v as { meta: Record<string, unknown> }).meta;
    const at = (p.local.get(key) as { meta: Record<string, unknown> } | undefined)?.meta.publish_at;
    if (status !== 'ready' || (at && new Date(at as string).getTime() > now)) closed.add(key.slice(5));
  }
  if (!closed.size) return [];
  const linked = new Set<string>();
  for (const s of p.data.flatMap((k) => strings(p.local.get(k)))) {
    if (!/^(\/|https?:\/\/)/.test(s) || !URL.canParse(s, `https://${domain}`)) continue;
    const u = new URL(s, `https://${domain}`);
    if (u.hostname.replace(/^www\./, '') === domain) linked.add(u.pathname.replace(/(.)\/$/, '$1'));
  }
  return [...closed].filter((path) => linked.has(new URL(path, `https://${domain}`).pathname));
}
