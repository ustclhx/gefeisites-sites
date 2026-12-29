// 引擎 → 仓库：node scripts/pull.ts [域名…]（不写域名 = 引擎上的全部网站）
// 只把「引擎里自上次同步后变了」的条目写回仓库，仓库里还没推的修改不覆盖；两边都改了的列出来让人合并。
// 写完用 git diff 看引擎里改了什么，确认后提交。
import { call } from './lib/mcp.ts';
import { engineItems, localItems, siteDir, writeLocal, type Items } from './lib/items.ts';
import { guardLocalOnly } from './lib/local.ts';
import { pullPlan, readBase, writeBase } from './lib/sync.ts';

const root = process.cwd();
const asked = process.argv.slice(2);
for (const domain of asked) guardLocalOnly(siteDir(root, domain));
const domains = asked.length ? asked : (await call<{ domain: string }[]>('list_sites')).map((s) => s.domain);
if (!domains.length) console.log('引擎上还没有网站');
let conflicted = false;
for (const domain of domains) {
  const dir = siteDir(root, domain);
  guardLocalOnly(dir);
  const engine = await engineItems(domain);
  const local = localItems(dir);
  const base = readBase(dir);
  const plan = pullPlan(local, engine, base);
  const take: Items = new Map(plan.take.map((k) => [k, engine.get(k)]));
  const both = plan.both;
  // 游戏合在一个 games.json 里：有一个要拉就整份按引擎写
  if ([...take.keys()].some((k) => k.startsWith('game:'))) for (const [k, v] of engine) if (k.startsWith('game:')) take.set(k, v);
  writeLocal(dir, take);
  writeBase(dir, base);
  console.log(`${domain}：拉回 ${take.size} 项${take.size ? `（${[...take.keys()].join('、')}）` : ''}`);
  if (both.length) {
    conflicted = true;
    console.error(`${domain}：这几项引擎里和仓库里都改了，没有覆盖，请对照引擎（page_get / theme_get）手动合并后再推：\n  ${both.join('\n  ')}`);
  }
}
if (conflicted) process.exit(1);
