import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { call } from './mcp.ts';
import { GAME_FIELDS, PAGE_FIELDS, SITE_FIELDS, pageFile, pagePath, parsePage, pick, serializePage } from './layout.ts';

/**
 * 一个站在仓库里和引擎里都拆成同一种「条目」：key → 内容。
 * site / theme:<文件> / page:<路径> / tool:<key> / game:<id> / data:<集合>/<键>
 */
export type Items = Map<string, unknown>;

/**
 * 单独建了仓库的站（如 nekoarcade.com 在 ../nekoarcade）：sites.external.json 列出这些仓库相对本仓库的路径，
 * 推送、拉取和测试都会到它们的 sites/<域名> 下找；本机没有检出那个仓库时跳过。
 * 共用的脚本和规范只在本仓库，那些仓库不复制。
 */
export function externalRoots(root: string): string[] {
  const f = join(root, 'sites.external.json');
  if (!existsSync(f)) return [];
  return (JSON.parse(readFileSync(f, 'utf8')) as string[]).map((p) => join(root, p)).filter((p) => existsSync(join(p, 'sites')));
}

/**
 * 一个站在仓库里的目录：默认是 sites/<域名>；域名还没定、用占位域名的站（如 sites/charades-generator）目录名不是域名，
 * 它的 brand.json 里写着站名和域名（唯一写域名的地方），按那个认。
 */
export function siteDir(root: string, domain: string): string {
  for (const r of [root, ...externalRoots(root)]) if (existsSync(join(r, 'sites', domain))) return join(r, 'sites', domain);
  for (const r of [root, ...externalRoots(root)]) {
    const sites = join(r, 'sites');
    if (!existsSync(sites)) continue;
    for (const d of readdirSync(sites)) {
      const f = join(sites, d, 'brand.json');
      if (existsSync(f) && (JSON.parse(readFileSync(f, 'utf8')) as { domain?: string }).domain === domain) return join(sites, d);
    }
  }
  return join(root, 'sites', domain);
}

interface ToolFull {
  title?: string;
  libs?: string[];
  html?: string;
  js?: string;
  css?: string;
}

/** 站点设置里由引擎自己写、不归仓库管的键（pvuv_connect 写访问统计，令牌读出来是打码的「（已配置）」，推回去会写坏；抹掉引擎特征写 stealth_*）：比较和拉取时都忽略。和引擎 src/core/publish.ts 的 RUNTIME_SETTING_KEYS 保持一致 */
export const ENGINE_MANAGED_SETTINGS = ['pvuv_site', 'pvuv_ingest_token', 'pvuv_proxy_ok', 'stealth_key', 'stealth_since', 'migration', 'ads_txt'] as const;
export function withoutEngineManaged(site: Record<string, unknown>): Record<string, unknown> {
  const settings = site.settings as Record<string, unknown> | undefined;
  if (!settings) return site;
  const rest = Object.fromEntries(Object.entries(settings).filter(([k]) => !(ENGINE_MANAGED_SETTINGS as readonly string[]).includes(k)));
  return { ...site, settings: rest };
}

export async function engineItems(domain: string): Promise<Items> {
  const items: Items = new Map();
  const s = await call<{ site: Record<string, unknown>; theme: { path: string }[]; pages: { path: string }[] }>('get_site', { site: domain });
  items.set('site', withoutEngineManaged(pick(s.site, SITE_FIELDS)));
  for (const f of s.theme || []) items.set(`theme:${f.path}`, await call<string>('theme_get', { site: domain, path: f.path }));
  for (const p of s.pages || []) {
    const full = await call<Record<string, unknown>>('page_get', { site: domain, path: p.path });
    items.set(`page:${p.path}`, { meta: pick(full, PAGE_FIELDS), body: String(full.body ?? '') });
  }
  const toolList = await call<{ key: string }[] | { tools: { key: string }[] }>('site_tool_list', { site: domain });
  for (const t of Array.isArray(toolList) ? toolList : toolList.tools || []) {
    const full = await call<ToolFull>('site_tool_get', { site: domain, key: t.key });
    items.set(`tool:${t.key}`, { title: full.title ?? '', libs: full.libs ?? [], html: full.html ?? '', js: full.js ?? '', css: full.css ?? '' });
  }
  const games = await call<Record<string, unknown>[]>('game_list', { site: domain });
  for (const g of Array.isArray(games) ? games : []) items.set(`game:${g.id}`, pick(g, GAME_FIELDS));
  const cols = await call<{ collections: { collection: string }[] }>('data_get', { site: domain });
  for (const c of cols.collections || []) {
    const keys = await call<{ keys: { key: string }[] }>('data_get', { site: domain, collection: c.collection });
    for (const k of keys.keys || []) {
      const row = await call<{ value: unknown; release_at?: unknown }>('data_get', { site: domain, collection: c.collection, key: k.key });
      items.set(`data:${c.collection}/${k.key}`, row.release_at ? { value: row.value, release_at: row.release_at } : { value: row.value });
    }
  }
  return items;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const read = (p: string) => readFileSync(p, 'utf8');
const readJson = (p: string) => JSON.parse(read(p)) as Record<string, unknown>;

export function localItems(dir: string): Items {
  const items: Items = new Map();
  if (existsSync(join(dir, 'site.json'))) {
    const site = pick(readJson(join(dir, 'site.json')), SITE_FIELDS);
    const bad = Object.keys((site.settings as Record<string, unknown>) ?? {}).filter((k) => (ENGINE_MANAGED_SETTINGS as readonly string[]).includes(k));
    if (bad.length) throw new Error(`${dir}/site.json 的 settings 里有引擎自己管的 ${bad.join('、')}：删掉（由 pvuv_connect 等工具写，推回去会把令牌写坏）`);
    items.set('site', site);
  }
  for (const f of walk(join(dir, 'theme'))) items.set(`theme:${relative(join(dir, 'theme'), f).replace(/\\/g, '/')}`, read(f));
  for (const f of walk(join(dir, 'pages'))) {
    const { meta, body } = parsePage(read(f));
    items.set(`page:${pagePath(relative(join(dir, 'pages'), f))}`, { meta: pick(meta, PAGE_FIELDS), body });
  }
  const toolsDir = join(dir, 'tools');
  if (existsSync(toolsDir))
    for (const key of readdirSync(toolsDir)) {
      const d = join(toolsDir, key);
      if (!statSync(d).isDirectory()) continue;
      const meta = existsSync(join(d, 'tool.json')) ? readJson(join(d, 'tool.json')) : {};
      const opt = (n: string) => (existsSync(join(d, n)) ? read(join(d, n)) : '');
      items.set(`tool:${key}`, { title: meta.title ?? '', libs: meta.libs ?? [], html: opt('index.html'), js: opt('script.js'), css: opt('style.css') });
    }
  const gamesFile = join(dir, 'games', 'games.json');
  if (existsSync(gamesFile))
    for (const g of JSON.parse(read(gamesFile)) as Record<string, unknown>[]) items.set(g.id ? `game:${g.id}` : `game:new:${g.title}`, pick(g, GAME_FIELDS));
  for (const f of walk(join(dir, 'data'))) {
    if (!f.endsWith('.json')) continue;
    const rel = relative(join(dir, 'data'), f).replace(/\\/g, '/').slice(0, -5);
    items.set(`data:${rel}`, readJson(f));
  }
  return items;
}

function put(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text.endsWith('\n') ? text : `${text}\n`);
}

/** 把一批条目写进仓库目录（games 合成一个 games.json）。 */
export function writeLocal(dir: string, items: Items) {
  const games: unknown[] = [];
  for (const [key, v] of items) {
    if (key === 'site') put(join(dir, 'site.json'), JSON.stringify(v, null, 2));
    else if (key.startsWith('theme:')) writeFileSync(mkdirp(join(dir, 'theme', key.slice(6))), String(v));
    else if (key.startsWith('page:')) {
      const p = v as { meta: Record<string, unknown>; body: string };
      writeFileSync(mkdirp(join(dir, 'pages', pageFile(key.slice(5)))), serializePage(p.meta, p.body));
    } else if (key.startsWith('tool:')) {
      const t = v as Required<ToolFull>;
      const d = join(dir, 'tools', key.slice(5));
      put(join(d, 'tool.json'), JSON.stringify({ title: t.title, libs: t.libs }, null, 2));
      writeFileSync(mkdirp(join(d, 'index.html')), t.html);
      writeFileSync(mkdirp(join(d, 'script.js')), t.js);
      if (t.css) writeFileSync(mkdirp(join(d, 'style.css')), t.css);
    } else if (key.startsWith('game:')) games.push(v);
    else if (key.startsWith('data:')) put(join(dir, 'data', `${key.slice(5)}.json`), JSON.stringify(v, null, 2));
  }
  if (games.length) put(join(dir, 'games', 'games.json'), JSON.stringify(games, null, 2));
}

function mkdirp(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  return file;
}

/**
 * page_upsert 的参数。page_upsert 没传的字段保持原样，而 pick 会把 false / 空串当空值丢掉，所以要显式补回：
 * - 仓库里去掉了绑定的游戏：game_id 传空串，把引擎里的也解开；
 * - 仓库里取消了不收录（noindex 是 false 或不写）：noindex 传 false，不然引擎一直保持不收录（12-06 Neko Arcade 放开收录两次没送到引擎）。
 */
export function pageUpsertArgs(domain: string, path: string, p: { meta: Record<string, unknown>; body: string }): Record<string, unknown> {
  return { site: domain, path, game_id: '', ...p.meta, noindex: p.meta.noindex === true, body: p.body };
}

/** 把一个条目写到引擎（只到草稿 / 预览，不发布）。返回新建游戏的 id（其余返回 undefined）。 */
export async function pushItem(domain: string, key: string, v: unknown): Promise<string | undefined> {
  if (key === 'site') {
    const s = v as Record<string, unknown>;
    await call('update_site', { site: domain, ...s });
  } else if (key.startsWith('theme:')) await call('theme_put', { site: domain, path: key.slice(6), content: String(v) });
  else if (key.startsWith('page:')) {
    const p = v as { meta: Record<string, unknown>; body: string };
    await call('page_upsert', pageUpsertArgs(domain, key.slice(5), p));
  } else if (key.startsWith('tool:')) await call('site_tool_put', { site: domain, key: key.slice(5), ...(v as object) });
  else if (key.startsWith('game:')) {
    const r = await call<Record<string, unknown>>('game_upsert', { site: domain, ...(v as object) });
    const id = (r?.id ?? (r?.game as Record<string, unknown> | undefined)?.id) as string | undefined;
    return key.startsWith('game:new:') ? id : undefined;
  } else if (key.startsWith('data:')) {
    const rel = key.slice(5);
    const i = rel.indexOf('/');
    const d = v as { value: unknown; release_at?: unknown };
    await call('data_put', { site: domain, collection: rel.slice(0, i), items: [{ key: rel.slice(i + 1), value: d.value, ...(d.release_at ? { release_at: d.release_at } : {}) }] });
  }
  return undefined;
}
