// 刚在本地引擎建好站时跑一次：把引擎给的初始站点设置记成同步基线，push 才不会把它当成「引擎里被别处改过」。
// 用法（环境变量同 publish-local.ts）：node sites/charades-generator/dev/sync-base.ts
import { join } from 'node:path';
import { engineItems } from '../../../scripts/lib/items.ts';
import { fingerprint } from '../../../scripts/lib/layout.ts';
import { writeBase } from '../../../scripts/lib/sync.ts';
import { brand, SITE } from '../build/build.ts';
import { requireLocalEngine } from '../../../scripts/lib/local.ts';

requireLocalEngine();
const items = await engineItems(brand().domain);
writeBase(join(SITE), Object.fromEntries([...items].map(([k, v]) => [k, fingerprint(v)])));
console.log(`记下 ${items.size} 项`);
