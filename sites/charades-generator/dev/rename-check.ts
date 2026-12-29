// 换名演练：把整个站换成另一个站名和域名，推到本机引擎里一个专门的草稿站（不发布），读引擎渲染出来的页面，
// 核对 canonical、sitemap、分享卡、面包屑、联系邮箱都换了，旧站名和旧域名一处不剩。
// 用法（环境变量同 publish-local.ts）：node sites/charades-generator/dev/rename-check.ts
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { engineItems } from '../../../scripts/lib/items.ts';
import { fingerprint } from '../../../scripts/lib/layout.ts';
import { requireLocalEngine } from '../../../scripts/lib/local.ts';
import { call } from '../../../scripts/lib/mcp.ts';
import { writeBase } from '../../../scripts/lib/sync.ts';
import { brand, contactOf, generate, SITE } from '../build/build.ts';

const engine = requireLocalEngine();
const old = brand();
const next = { ...old, name: 'Zeta Sample Site', domain: 'charadesgenerator.example' };
if (!(await call<{ domain: string }[]>('list_sites')).some((s) => s.domain === next.domain)) await call('create_site', { domain: next.domain, name: next.name, locale: 'en', type: '工具站' });

const root = mkdtempSync(join(tmpdir(), 'charades-rename-'));
const dir = join(root, 'sites', next.domain);
cpSync(SITE, dir, { recursive: true, filter: (f) => !f.endsWith('.sync.json') });
for (const [f, text] of [...generate(undefined, next), ['brand.json', JSON.stringify(next)]]) {
  mkdirSync(dirname(join(dir, f)), { recursive: true });
  writeFileSync(join(dir, f), text);
}
writeBase(dir, Object.fromEntries([...(await engineItems(next.domain))].map(([k, v]) => [k, fingerprint(v)])));
execFileSync('node', [join(import.meta.dirname, '..', '..', '..', 'scripts', 'push.ts'), next.domain], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, GEFEISITES_ENGINE: engine } });

const problems: string[] = [];
const pages = ['/', '/kids-charades', '/movie-charades', '/christmas-charades', '/how-to-play', '/about', '/privacy', '/terms', '/font-licenses'];
for (const path of [...pages, '/sitemap.xml', '/llms.txt']) {
  const r = await call<{ html?: string; content?: string }>('preview', { site: next.domain, path, full: true });
  const html = r.html ?? r.content ?? '';
  if (!html) problems.push(`${path}：没有内容`);
  for (const s of [old.name, old.domain]) if (html.toLowerCase().includes(s.toLowerCase())) problems.push(`${path}：还有旧的「${s}」：${html.slice(Math.max(0, html.toLowerCase().indexOf(s.toLowerCase()) - 60)).slice(0, 120)}`);
  const own = `https://${next.domain}${path}`;
  const need = path === '/sitemap.xml' ? pages.filter((p) => p !== '/font-licenses').map((p) => `<loc>https://${next.domain}${p}</loc>`)
    : path === '/llms.txt' ? [next.name]
    : [`<meta property="og:url" content="${own}"`, `<meta property="og:site_name" content="${next.name}"`,
      ...(path === '/font-licenses' ? [] : [`<link rel="canonical" href="${own}"`]),
      ...(path === '/' ? [] : [`"item":"https://${next.domain}/"`, `"item":"${own}"`]),
      ...(path === '/about' ? [contactOf(next)] : [])];
  for (const n of need) if (!html.includes(n)) problems.push(`${path}：没有 ${n}`);
}
console.log(problems.length ? problems.join('\n') : `换名演练通过：${pages.length} 页加 sitemap、llms.txt，旧站名旧域名零残留`);
process.exit(problems.length ? 1 : 0);
