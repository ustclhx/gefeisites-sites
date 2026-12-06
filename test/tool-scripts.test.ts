// 每个站的在线工具脚本（tools/<key>/script.js）和主题脚本（theme/script.js）都要能被解析：
// 改界面文字时把带撇号的英文（Couldn't、That's）塞进单引号字符串会让整段脚本失效、工具打不开（2026-12-04 改 wordladdersolver 文字时出过）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { externalRoots } from '../scripts/lib/items.ts';

const root = join(import.meta.dirname, '..');
const files: string[] = [];
for (const r of [root, ...externalRoots(root)]) {
  const sites = join(r, 'sites');
  if (!existsSync(sites)) continue;
  for (const s of readdirSync(sites, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const theme = join(sites, s.name, 'theme', 'script.js');
    if (existsSync(theme)) files.push(theme);
    const tools = join(sites, s.name, 'tools');
    if (existsSync(tools)) for (const t of readdirSync(tools)) { const f = join(tools, t, 'script.js'); if (existsSync(f)) files.push(f); }
  }
}

for (const f of files)
  test(`脚本能解析：${f.slice(root.length + 1)}`, () => {
    // 引擎把工具脚本包成 (function(root){ … })(元素)，这里按同样方式只解析、不执行
    assert.doesNotThrow(() => new Function('root', readFileSync(f, 'utf8')), `${f} 有语法错误：字符串里的撇号要转义（'Couldn\\'t'）或改用双引号`);
  });
