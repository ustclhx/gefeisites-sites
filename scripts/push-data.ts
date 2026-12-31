// 发布之后推站内数据：node scripts/push-data.ts <域名> [--dry-run]
// 站内数据（data/<集合>/<键>.json，如搜索索引、词库）在引擎里没有草稿，写进去正式站立刻生效，所以只在发布成功后推。
// 推之前向引擎确认草稿都已发布、数据链到的页面访客打得开；没发布就拒绝，一项都不写。
import { pushData } from './lib/items.ts';
import { fingerprint } from './lib/layout.ts';
import { closedPages, prepare, unpublished } from './lib/push.ts';
import { writeBase } from './lib/sync.ts';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const domain = args.find((a) => !a.startsWith('--'));
if (!domain) {
  console.error('用法：node scripts/push-data.ts <域名> [--dry-run]（发布成功之后才用）');
  process.exit(2);
}
const p = await prepare(domain);
if (!p.data.length) {
  console.log('站内数据和引擎一致，没有要推的');
  process.exit(0);
}

function refuse(why: string, items: string[], todo: string): never {
  console.error(`没有推站内数据：${why}`);
  for (const i of items) console.error(`  ${i}`);
  console.error(todo);
  process.exit(1);
}
const again = `再运行 node scripts/push-data.ts ${domain}。`;
if (p.drafts.length || p.remove.length)
  refuse('仓库里还有没推到草稿的改动', [...p.drafts, ...p.remove.map((k) => `${k}（要删）`)], `先运行 node scripts/push.ts ${domain}，体检通过、站长同意后 publish，${again}`);
const pending = await unpublished(domain);
if (pending.length) refuse('引擎里还有没发布的改动，现在推会让正式站链到打不开的页面', pending, `先 check 体检，站长同意后 publish，${again}`);
const closed = closedPages(domain, p);
if (closed.length) refuse('数据里链到的这些页面访客还打不开（页面是草稿，或定时发布还没到点）', closed, `把页面设为 ready 并 publish，或等定时到点，${again}`);

for (const key of p.data) {
  if (dry) {
    console.log(`会推站内数据（正式站立刻生效）：${key}`);
    continue;
  }
  await pushData(domain, key, p.local.get(key));
  p.base[key] = fingerprint(p.local.get(key));
  writeBase(p.dir, p.base); // 每推一项就记一次：中途出错时，没推的不会记成已推
  console.log(`已推站内数据：${key}`);
}
console.log(dry ? '（只看不推）' : `推完 ${p.data.length} 项站内数据，正式站已经生效。`);
