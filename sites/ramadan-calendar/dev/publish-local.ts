// 本地 Demo 一键更新：生成 → 推到本地引擎 → 在本地引擎发布（不推 IndexNow）。只认本机地址，不会推到线上引擎。
// 用法：GEFEISITES_ENGINE=https://localhost:8790 GEFEISITES_MCP_TOKEN=<本地引擎令牌> NODE_TLS_REJECT_UNAUTHORIZED=0 node sites/ramadan-calendar/dev/publish-local.ts
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../../../scripts/lib/mcp.ts';

const engine = process.env.GEFEISITES_ENGINE || '';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(engine)) {
  console.error(`只给本地引擎用：GEFEISITES_ENGINE 现在是「${engine}」，要是 https://localhost:<端口>`);
  process.exit(2);
}
const root = join(import.meta.dirname, '..', '..', '..');
const { domain } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'brand.json'), 'utf8')) as { domain: string };
execFileSync('node', [join(import.meta.dirname, '..', 'build', 'build.ts')], { stdio: 'inherit' });
execFileSync('node', [join(root, 'scripts', 'push.ts'), domain], { stdio: 'inherit', cwd: root });
const r = await call<{ published?: boolean; version?: number; findings?: { level: string; code: string; path?: string; message: string }[] }>('publish', { site: domain, note: 'local demo', skip_indexnow: true });
console.log(`本地发布：${r.published ? `第 ${r.version} 版` : '没发成'}`);
for (const f of r.findings || []) console.log(`  ${f.level} ${f.code} ${f.path ?? ''} ${f.message}`);
