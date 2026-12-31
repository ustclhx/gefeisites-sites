// 发布之后推站内数据：node scripts/push-data.ts <域名> [--dry-run]
// 站内数据（data/<集合>/<键>.json，如搜索索引、词库）在引擎里没有草稿，写进去正式站立刻生效，所以只在发布成功后推。
// 推之前向引擎确认草稿都已发布，并逐个打开数据里链到的正式站网址；没发布、打不开、确认不了都拒绝，一项都不写。
// 已知限制：最后一次确认完到写进去之间的极短时间里，如果有人回滚或发布，查不出来（发布由一个人控制，接受这个限制）。
import { pushData } from './lib/items.ts';
import { fingerprint } from './lib/layout.ts';
import { checkPublished, closedLinks, prepare, siteLinks } from './lib/push.ts';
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
async function mustBePublished(): Promise<number> {
  const r = await checkPublished(domain!);
  if (r.unsure)
    refuse('确认不了草稿是否都已发布', [r.unsure], `过几分钟${again}还是这样就手动确认：用 list_versions 看线上是哪一版，用 version_diff（from 填那一版，to 填 draft）和 draft_changes 看还有没有没发布的改动；有就体检后 publish，两边对不上就请引擎维护的人查。`);
  if (r.pending.length) refuse('引擎里还有没发布的改动，现在推会让正式站链到打不开的页面', r.pending, `先 check 体检，站长同意后 publish，${again}`);
  return r.version;
}
const version = await mustBePublished();

const links = p.data.map((key) => ({ key, found: siteLinks(domain, key, p.local.get(key)) }));
const unchecked = links.filter((l) => !l.found).map((l) => l.key);
if (unchecked.length) console.log(`没登记链接字段，没查链接：${unchecked.join('、')}`);
const bad = links.flatMap((l) => l.found?.bad ?? []);
if (bad.length) refuse('数据里有访客点不开的链接写法', bad, `改好数据，${again}`);
const urls = links.flatMap((l) => l.found?.urls ?? []);
const closed = await closedLinks(domain, urls);
if (closed.length) refuse('数据里链到的这些网址，访客现在打不开', closed, `页面没发布的先 publish，定时的等到点，删掉的从数据里去掉，没连上的过一会儿，${again}`);
if (urls.length) console.log(`数据里链到的 ${new Set(urls).size} 个本站网址都打得开`);

// 查链接要一会儿：写之前再确认一次，线上还是同一版、也没有新改动
if ((await mustBePublished()) !== version) refuse('刚才检查的时候又发布了一版', [], again.replace('再', '重新'));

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
