// 仓库 → 引擎：node scripts/push.ts <域名> [--dry-run]
// 只写到引擎的草稿（预览能看到），不发布。发布由 AI 在体检通过、站长同意后用 publish 做。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { engineItems, localItems, pushItem, siteDir } from './lib/items.ts';
import { fingerprint } from './lib/layout.ts';
import { plan, readBase, writeBase } from './lib/sync.ts';
import { call } from './lib/mcp.ts';
import { guardLocalOnly } from './lib/local.ts';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const domain = args.find((a) => !a.startsWith('--'));
if (!domain) {
  console.error('用法：node scripts/push.ts <域名> [--dry-run]');
  process.exit(2);
}
const dir = siteDir(process.cwd(), domain);
guardLocalOnly(dir);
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
if (!p.push.length && !p.remove.length) {
  console.log('仓库和引擎一致，没有要推的');
  process.exit(0);
}
// 站点设置先推，页面要用的游戏、工具在页面之前
const order = (k: string) => ['site', 'game:', 'tool:', 'data:', 'theme:', 'page:'].findIndex((x) => k === x || k.startsWith(x));
p.push.sort((a, b) => order(a) - order(b));
for (const key of p.push) {
  if (dry) {
    console.log(`会推：${key}`);
    continue;
  }
  const newId = await pushItem(domain, key, local.get(key));
  base[key] = fingerprint(local.get(key));
  if (newId) {
    // 新录的游戏：把引擎给的 id 写回 games.json，下次按 id 认
    const f = join(dir, 'games', 'games.json');
    if (existsSync(f)) {
      const title = key.slice('game:new:'.length);
      const games = (JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>[]).map((g) => (!g.id && g.title === title ? { id: newId, ...g } : g));
      writeFileSync(f, `${JSON.stringify(games, null, 2)}\n`);
      delete base[key];
      base[`game:${newId}`] = fingerprint({ id: newId, ...(local.get(key) as object) });
    }
  }
  writeBase(dir, base); // 每推一项就记一次，中途出错也不会让下次把已推的当成冲突
  console.log(`已推：${key}`);
}
// 仓库里删掉的主题文件和游戏：页面都推完（不再引用它们）之后再从引擎删
for (const key of p.remove) {
  if (dry) {
    console.log(`会删：${key}`);
    continue;
  }
  if (key.startsWith('theme:')) await call('theme_delete', { site: domain, path: key.slice(6) });
  else await call('game_delete', { site: domain, id: key.slice(5) });
  delete base[key];
  writeBase(dir, base);
  console.log(`已删：${key}`);
}
if (!dry) writeBase(dir, base);
console.log(dry ? '（只看不推）' : `推完 ${p.push.length} 项、删掉 ${p.remove.length} 项。接着 preview 看效果、check 体检，站长同意后再 publish。`);
