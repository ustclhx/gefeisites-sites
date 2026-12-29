// 词库统计：各分类条数、每种组合最少有几条、重复词、没配 emoji 的比例。用法：node sites/charades-generator/dev/stats.ts
import { AUDIENCES, LEVELS, loadCore, loadWords, pack, THEMES } from '../build/load.ts';
const w = loadWords();
const core = loadCore();
const p = pack(w, core);
const n = (f: object) => core.pool(p, { aud: '', level: '', theme: '', pic: false, ...f }).length;
console.log(`共 ${w.length} 条，带 emoji ${w.filter((x) => x.emoji).length} 条，儿童图标模式可用 ${n({ pic: true })} 条`);
console.log(`人群：${AUDIENCES.map((a) => `${a} ${n({ aud: a })}`).join('、')}`);
console.log(`难度：${LEVELS.map((a) => `${a} ${n({ level: a })}`).join('、')}`);
console.log(`主题：${THEMES.map((a) => `${a} ${n({ theme: a })}`).join('、')}`);
console.log(`图标模式按主题：${THEMES.map((a) => `${a} ${n({ theme: a, pic: true })}`).join('、')}`);
const combos = AUDIENCES.flatMap((aud) => LEVELS.flatMap((level) => THEMES.map((theme) => ({ k: `${aud}+${level}+${theme}`, n: n({ aud, level, theme }) })))).sort((a, b) => a.n - b.n);
console.log(`三项组合 ${combos.length} 种，最少的：${combos.slice(0, 12).map((c) => `${c.k} ${c.n}`).join('、')}`);
const seen = new Map<string, number>();
for (const x of w) seen.set(x.word.toLowerCase(), (seen.get(x.word.toLowerCase()) || 0) + 1);
const dup = [...seen].filter(([, c]) => c > 1);
if (dup.length) console.log(`重复：${dup.map(([k]) => k).join('、')}`);
