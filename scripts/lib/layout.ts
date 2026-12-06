import { createHash } from 'node:crypto';

/** 页面写进仓库的字段（时间戳之类引擎自己记的不存）。 */
export const PAGE_FIELDS = ['title', 'description', 'kind', 'status', 'template', 'game_id', 'tool', 'noindex', 'content', 'publish_at'] as const;
export const SITE_FIELDS = ['name', 'locale', 'type', 'brief', 'settings'] as const;
export const GAME_FIELDS = ['id', 'title', 'iframe_url', 'cover_url', 'source', 'meta'] as const;

/** 页面路径 → pages/ 下的文件名：/ → index.md，/blog/x → blog/x.md */
export function pageFile(path: string): string {
  if (!path.startsWith('/')) throw new Error(`页面路径要以 / 开头：${path}`);
  if (path === '/') return 'index.md';
  return `${path.slice(1).replace(/\/$/, '')}.md`;
}

/** pages/ 下的文件名 → 页面路径 */
export function pagePath(file: string): string {
  const f = file.replace(/\\/g, '/');
  if (!f.endsWith('.md')) throw new Error(`页面文件要以 .md 结尾：${file}`);
  if (f === 'index.md') return '/';
  return `/${f.slice(0, -3)}`;
}

/** 页面文件：开头一段 JSON 写标题、描述等，--- 之后是 Markdown 正文。 */
export function serializePage(meta: Record<string, unknown>, body: string): string {
  return `---\n${JSON.stringify(meta, null, 2)}\n---\n${body}`;
}

export function parsePage(text: string): { meta: Record<string, unknown>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  return { meta: JSON.parse(m[1]) as Record<string, unknown>, body: text.slice(m[0].length) };
}

/** 引擎读回来会把没填的字段补成默认值（""、false、{}）：和没写当成一回事，免得每次都误报成引擎里有改动 */
function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null || v === '' || v === false) return true;
  return typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0;
}

export function pick<T extends Record<string, unknown>>(o: T, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (!isEmpty(o[k])) out[k] = o[k];
  return out;
}

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}

/** 内容指纹：键的顺序不影响结果。 */
export function fingerprint(v: unknown): string {
  return createHash('sha256').update(JSON.stringify(stable(v)) ?? 'undefined').digest('hex').slice(0, 16);
}
