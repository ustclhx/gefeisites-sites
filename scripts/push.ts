// 仓库 → 引擎的草稿：node scripts/push.ts <域名> [--dry-run]
// 改一个站分三步：1. 本脚本推草稿（预览能看到）→ 2. 体检通过、站长同意后，由 AI 用 publish 发布 → 3. 有站内数据改动时用 push-data.ts 推。
// 站内数据（data/）在引擎里没有草稿，写进去正式站立刻生效：本脚本只列出来，不推。
// 例外：站点设置里少数开关（暂停收款 pay_paused、暂停 AI ai_paused）引擎存了就生效，不等发布。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pushItem } from './lib/items.ts';
import { fingerprint } from './lib/layout.ts';
import { prepare } from './lib/push.ts';
import { writeBase } from './lib/sync.ts';
import { call } from './lib/mcp.ts';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const domain = args.find((a) => !a.startsWith('--'));
if (!domain) {
  console.error('用法：node scripts/push.ts <域名> [--dry-run]');
  process.exit(2);
}
const { dir, local, base, drafts, remove, data } = await prepare(domain);

/** 有站内数据改动时最后说一遍：列出键、为什么没推、发布后跑什么 */
function dataNotice() {
  if (!data.length) return;
  console.log(`\n站内数据有 ${data.length} 项改动，${dry ? '推草稿时不会推' : '这次没有推'}：`);
  for (const k of data) console.log(`  ${k}`);
  console.log(`站内数据没有草稿，写进去正式站立刻生效，发布成功后再推：\n  node scripts/push-data.ts ${domain}`);
}
if (!drafts.length && !remove.length) {
  console.log(data.length ? '没有要推到草稿的改动' : '仓库和引擎一致，没有要推的');
  dataNotice();
  process.exit(0);
}
// 站点设置先推，页面要用的游戏、工具在页面之前
const order = (k: string) => ['site', 'game:', 'tool:', 'theme:', 'page:'].findIndex((x) => k === x || k.startsWith(x));
drafts.sort((a, b) => order(a) - order(b));
for (const key of drafts) {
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
for (const key of remove) {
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
console.log(dry ? '（只看不推）' : `推完 ${drafts.length} 项、删掉 ${remove.length} 项。接着 preview 看效果、check 体检，站长同意后再 publish。`);
dataNotice();
