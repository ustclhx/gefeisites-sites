// 你比我猜站（sites/charades-generator）：站名域名只写一处、生成的文件和源头一致、词库去重和各分类条数、儿童组合没有不当词、
// 筛选和不重复抽词、计分状态存取、PDF（页数、张数、两种纸张、词不溢出）、SEO 长度和标题层级、本地写入脚本只认本机。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brand, contactOf, generate, SHOTS, SITE } from '../sites/charades-generator/build/build.ts';
import { AUDIENCES, LEVELS, loadCore, loadPdf, loadWords, pack, THEMES, type Filter } from '../sites/charades-generator/build/load.ts';
import { imagePages } from '../sites/charades-generator/dev/og.ts';
import { isLocalEngine } from '../sites/charades-generator/dev/local-only.ts';
import { parsePage } from '../scripts/lib/layout.ts';

const root = join(import.meta.dirname, '..');
const rel = (p: string) => join('sites', 'charades-generator', p);
const core = loadCore();
const pdf = loadPdf();
const entries = loadWords();
const words = pack(entries, core);
const F = (f: Partial<Filter> = {}): Filter => ({ aud: '', level: '', theme: '', pic: false, ...f });
/** 确定性随机数（mulberry32） */
const rng = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pages = readdirSync(join(SITE, 'pages')).map((f) => ({ f, ...parsePage(readFileSync(join(SITE, 'pages', f), 'utf8')) }));

test('站名和域名只写在 brand.json：手写的文件里不许写死', () => {
  const { name, domain } = brand();
  const allowed = new Set([rel('brand.json'), ...[...generate().keys()].map(rel)]);
  const bad: string[] = [];
  for (const f of execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)) {
    if (allowed.has(f) || /\.(png|ico|jpe?g|webp|pdf)$/i.test(f)) continue;
    let text = '';
    try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; } // 已从工作区删掉、还没提交的文件
    if (text.includes(name)) bad.push(`${f}：写死了站名「${name}」，改用模板里的 {{ site.name }}，或从 brand.json 读`);
    if (text.toLowerCase().includes(domain.toLowerCase())) bad.push(`${f}：写死了域名「${domain}」，改用 {{ site.domain }} / {{ site.url }}，或从 brand.json 读`);
  }
  assert.deepEqual(bad, []);
});

test('换站名和域名：只改 brand.json 重新生成，页面、设置、联系邮箱、图片里旧站名旧域名零残留', () => {
  const old = brand();
  const next = { ...old, name: 'Zeta Sample Site', domain: 'zeta-sample.example' };
  const out = [...generate(undefined, next), ...imagePages(next)];
  assert.deepEqual(out.filter(([, t]) => t.includes(old.name) || t.toLowerCase().includes(old.domain)).map(([f]) => f), [], '这些生成结果里还留着旧站名或旧域名');
  const site = JSON.parse(generate(undefined, next).get('site.json')!);
  assert.equal(site.name, next.name);
  assert.equal(site.settings.data.contact, contactOf(next));
});

test('生成的文件和源头一致（改了 brand.json、词库、src/ 后要重跑 build）', () => {
  for (const [p, text] of generate()) assert.equal(readFileSync(join(SITE, p), 'utf8'), text, `${rel(p)} 过期了：运行 node sites/charades-generator/build/build.ts`);
});

test('词库：至少 800 条，不重复，只用 PDF 标准字体能印的字符，emoji 是 Unicode 标准字符且够老', () => {
  assert.ok(entries.length >= 800, `只有 ${entries.length} 条`);
  const seen = new Set<string>();
  for (const e of entries) {
    const k = e.word.toLowerCase();
    assert.ok(!seen.has(k), `重复：${e.word}`);
    seen.add(k);
    assert.match(e.word, /^[A-Za-z0-9][ -~]*$/, `「${e.word}」里有印不出来的字符，或者 emoji 没认出来`);
    if (e.emoji) assert.match(e.emoji, new RegExp('^\\p{RGI_Emoji}$', 'v'), `${e.word} 的 emoji 不是标准字符`);
    // Emoji 15 以后新加的（老手机显示成方块）
    assert.ok(!/[\u{1FAE8}\u{1FA75}-\u{1FA77}\u{1FACE}\u{1FACF}\u{1FABC}\u{1FABD}\u{1FABF}\u{1FADA}\u{1FADB}\u{1FA87}\u{1FA88}\u{1FAAD}\u{1FAAF}\u{1FAE9}\u{1FAC6}\u{1FABE}\u{1FADC}\u{1FA89}\u{1FA8F}\u{1FADF}]/u.test(e.emoji), `${e.word} 的 emoji 太新`);
  }
});

test('词库：每个分类和每种三项组合都有足够的词', () => {
  const n = (f: Partial<Filter>) => core.pool(words, F(f)).length;
  for (const aud of AUDIENCES) assert.ok(n({ aud }) >= 700, `${aud} 只有 ${n({ aud })} 条`);
  for (const level of LEVELS) assert.ok(n({ level }) >= 200, `${level} 只有 ${n({ level })} 条`);
  for (const theme of THEMES) {
    assert.ok(n({ theme }) >= 100, `${theme} 只有 ${n({ theme })} 条`);
    assert.ok(n({ theme, pic: true }) >= 20, `图标模式的 ${theme} 只有 ${n({ theme, pic: true })} 条`);
    for (const aud of AUDIENCES) for (const level of LEVELS) assert.ok(n({ aud, level, theme }) >= 10, `${aud} + ${level} + ${theme} 只有 ${n({ aud, level, theme })} 条`);
  }
});

test('Kids、Family 和图标模式里没有不适合儿童的词', () => {
  const banned =
    /\b(beers?|wine|whisk(e)?y|vodka|cocktails?|bartender|sommelier|drunk|hangover|tailgating|poker|casino|gambl\w*|smok\w*|cigar\w*|vap(e|ing)|drugs?|weed|sex\w*|nude|naked|kiss\w*|dating|divorce|mistress|affair|stripp?ers?|striptease|blood|bloody|gore|kill\w*|murder\w*|corpse|suicide|guns?|pistol|rifle|knife|chainsaw|serial|torture|colonoscopy|nipple|damn|hell|crap|ouija|exorci\w*|bouncer|undertaker|brawl|tattoo|swiping|ghosted)\b/i;
  const adultFilms = ['The Godfather', 'Pulp Fiction', 'Fight Club', 'The Silence of the Lambs', 'Gladiator', 'Braveheart', 'Goodfellas', 'Fatal Attraction', 'The Matrix', 'The Terminator', 'Alien vs. Predator', 'The Exorcist', 'The Shining', 'Psycho', 'Scream', 'Carrie', 'Get Out', 'The Blair Witch Project', 'A Nightmare on Elm Street', "Rosemary's Baby", 'Die Hard', 'Bad Santa', 'Love Actually', 'The Hangover', 'Bridesmaids', 'Superbad', 'Anchorman', 'Pretty Woman', 'Taxi Driver', 'The Wolf of Wall Street', 'No Country for Old Men', 'Titanic', 'Twilight', 'The Hunger Games', 'A Quiet Place', 'Snakes on a Plane', 'Speed'];
  const names = new Set(entries.map((e) => e.word));
  for (const f of adultFilms) assert.ok(names.has(f), `禁片名单里的「${f}」词库里没有，名单写错了`);
  const child = new Set([...core.pool(words, F({ aud: 'kids' })), ...core.pool(words, F({ aud: 'family' })), ...core.pool(words, F({ pic: true }))]);
  const bad = [...child].map((i) => words[i][0]).filter((w) => banned.test(w) || adultFilms.includes(w));
  // 「Kissing」之类只许在成人段；命中就把词移到 [… | a] 或 [… | ta] 段
  assert.deepEqual(bad, []);
  // 标了 kids 的词 teens / adults / family 也都看得到，不会只出现在一个人群里
  for (const e of entries) if (e.audiences.includes('kids')) assert.equal(e.audiences.length, 4, e.word);
});

test('筛选：三项条件同时满足；选「全部」等于不筛；图标模式只出带 emoji 的儿童词', () => {
  for (const i of core.pool(words, F({ aud: 'teens', level: 'funny', theme: 'sports' }))) {
    const e = entries[i];
    assert.ok(e.audiences.includes('teens') && e.levels.includes('funny') && e.themes.includes('sports'), e.word);
  }
  assert.equal(core.pool(words, F()).length, words.length);
  for (const i of core.pool(words, F({ pic: true }))) assert.ok(entries[i].emoji && entries[i].audiences.includes('kids'), entries[i].word);
});

test('抽词：一局里不重复，抽完返回 -1，重新洗牌只放回当前这组', () => {
  const s = core.fresh();
  s.f = F({ aud: 'kids', level: 'hard', theme: 'animals' });
  const total = core.pool(words, s.f).length;
  const rand = rng(3);
  const seen = new Set<number>();
  for (let i = 0; i < total; i++) seen.add(core.draw(words, s, rand));
  assert.equal(seen.size, total);
  assert.ok(!seen.has(-1));
  assert.equal(core.draw(words, s, rand), -1);
  s.f = F({ theme: 'jobs' });
  const other = core.draw(words, s, rand);
  s.f = F({ aud: 'kids', level: 'hard', theme: 'animals' });
  core.reshuffle(words, s);
  assert.equal(core.left(words, s).length, total);
  assert.deepEqual(s.used, [other], '别的组合抽过的词仍算用过');
});

test('一局：答对加分、重开退回本轮的分、换队、手动加减不低于 0、新的一局清空', () => {
  const s = core.fresh();
  core.start(s);
  core.draw(words, s, rng(1)); core.got(s);
  core.draw(words, s, rng(2)); core.pass(s);
  core.draw(words, s, rng(3)); core.got(s);
  assert.deepEqual([s.teams[0].s, s.got.length, s.passed.length], [2, 2, 1]);
  core.restart(s);
  assert.deepEqual([s.teams[0].s, s.got.length, s.left], [0, 0, 60]);
  core.adjust(s, 0, -1);
  assert.equal(s.teams[0].s, 0);
  core.adjust(s, 0, 1);
  core.nextTurn(s);
  assert.deepEqual([s.turn, s.phase], [1, 'ready']);
  assert.equal(core.winner(s), 0);
  s.teams[1].n = 'Blue';
  const n = core.newGame(s);
  assert.deepEqual([n.teams[0].s, n.turn, n.used.length, n.teams[1].n], [0, 0, 0, 'Blue']);
  assert.equal(core.winner(n), -1);
});

test('存取：刷新后原样恢复，计时中的一轮变成暂停；坏数据和换了词库都不会出错', () => {
  const s = core.fresh();
  s.f = F({ aud: 'adults', theme: 'movies' }); s.len = 90; s.teams[0].n = 'Couch'; s.teams[1].s = 7; s.turn = 1;
  core.start(s); core.draw(words, s, rng(5)); core.got(s); s.left = 41;
  const back = core.load(core.save(s, 'b1'), 'b1', words.length)!;
  assert.deepEqual(back, { ...s, phase: 'pause' });
  const moved = core.load(core.save(s, 'b1'), 'b2', words.length)!;
  assert.deepEqual([moved.used, moved.word, moved.teams[1].s, moved.phase], [[], -1, 8, 'free'], '词库变了：比分留下，词的编号作废');
  assert.equal(core.load(null, 'b1', 9), null);
  assert.equal(core.load('{oops', 'b1', 9), null);
  const odd = core.load(JSON.stringify({ bank: 'b1', s: { teams: [{ n: 5, s: -4 }], turn: 9, used: [99999, 'x'], word: 1e9, len: 7, left: 1e9, phase: '?', f: { aud: 'x' } } }), 'b1', words.length)!;
  assert.deepEqual(odd, core.fresh());
  const all = core.fresh(); all.f.aud = '';
  assert.equal(core.load(core.save(all, 'b'), 'b', 9)!.f.aud, '', '选了 All 要记住');
});

const read = (b: Uint8Array) => Buffer.from(b).toString('latin1');
test('PDF：24 / 48 / 72 张、两种纸张，页数、张数、纸张大小、词和交叉引用表都对', () => {
  for (const paper of ['letter', 'a4'] as const)
    for (const n of [24, 48, 72, 5]) {
      const cards = core.sample(words, F(), n, rng(n)).map((i) => ({ word: words[i][0], label: 'Movies' }));
      const t = read(pdf.make({ paper, site: 'Sample', title: 'T', cards }));
      assert.ok(t.startsWith('%PDF-1.4') && t.endsWith('%%EOF\n'));
      const [w, h] = pdf.PAPER[paper];
      assert.equal(t.split(`/MediaBox [0 0 ${w} ${h}]`).length - 1, Math.ceil(n / 12), '页数');
      assert.equal(t.split('(Movies) Tj').length - 1, n, '张数');
      assert.equal(t.split('(Sample) Tj').length - 1, n, '每张都有站名');
      assert.match(t, /\[5 4\] 0 d/, '虚线');
      const xref = Number(/startxref\n(\d+)/.exec(t)![1]);
      assert.ok(t.slice(xref).startsWith('xref'));
      [...t.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((m, i) => assert.ok(t.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`), `第 ${i + 1} 个对象的位置`));
      // 每个流的长度和实际一致
      for (const m of t.matchAll(/\/Length (\d+) >>\nstream\n/g)) assert.equal(t.slice(m.index + m[0].length + Number(m[1]), m.index + m[0].length + Number(m[1]) + 10), '\nendstream');
    }
});

test('PDF：词库里每个词都排得进卡片，带不带图、两种纸张都不溢出；括号照样能印；图片写成带透明的小图', () => {
  for (const paper of ['letter', 'a4'] as const) {
    const [w, h] = pdf.PAPER[paper];
    const boxW = (w - pdf.MARGIN * 2) / pdf.COLS - pdf.PAD * 2, boxH = (h - pdf.MARGIN * 2) / 4 - pdf.PAD * 2 - 30 - 62;
    for (const e of entries) {
      const r = pdf.fit(e.word, boxW, boxH);
      assert.ok(r.size >= 14, `${e.word} 只剩 ${r.size} 号字`);
      assert.equal(r.lines.join(' '), e.word);
      for (const l of r.lines) assert.ok(pdf.width(l, r.size) <= boxW, `${e.word} 太宽`);
    }
  }
  const px = { w: 2, h: 2, rgb: new Uint8Array(12), alpha: new Uint8Array(4), flate: false };
  const t = read(pdf.make({ paper: 'a4', site: 'S', title: 'T', cards: [{ word: 'Up (2009)', label: 'L', image: 'x' }], images: { x: px } }));
  assert.ok(t.includes('(Up \\(2009\\)) Tj'));
  assert.match(t, /\/SMask 6 0 R/);
  assert.match(t, /\/I0 Do/);
});

test('SEO：标题 ≤60、描述 120～160、H1 ≤80；首页带 Charades Generator，分类页带自己的词', () => {
  for (const { f, meta } of pages) {
    const c = meta.content as { h1?: string };
    assert.ok(String(meta.title).length <= 60, `${f} 标题 ${String(meta.title).length} 字符`);
    const d = String(meta.description).length;
    assert.ok(d >= 120 && d <= 160, `${f} 描述 ${d} 字符`);
    if (meta.kind === 'tool') assert.ok(c.h1 && c.h1.length <= 80, `${f} 的 H1`);
    const key = f === 'index.md' ? 'charades generator' : meta.kind === 'tool' ? f.slice(0, -3).replace('-', ' ') : '';
    if (key) for (const t of [meta.title, meta.description, c.h1]) assert.ok(String(t).toLowerCase().includes(key), `${f}：「${t}」里没有 ${key}`);
  }
  assert.ok(String(pages.find((p) => p.f === 'index.md')!.meta.title).includes('Charades Generator'));
});

test('SEO：每种模板正好一个 H1，正文从 H2 开始，标题不跳级；图片都有 alt 和宽高', () => {
  const levels = (t: string) => [...t.matchAll(/<h([1-6])[\s>]|^(#{1,6}) /gm)].map((m) => (m[1] ? Number(m[1]) : m[2].length));
  const steps = (ls: number[], where: string) => ls.forEach((l, i) => assert.ok(!i || l <= ls[i - 1] + 1, `${where}：h${ls[i - 1]} 之后直接 h${l}`));
  for (const t of ['tool.html', 'page.html', 'legal.html', '404.html']) {
    const ls = levels(readFileSync(join(SITE, 'theme', t), 'utf8'));
    assert.equal(ls.filter((l) => l === 1).length, 1, t);
    steps(ls, t);
  }
  for (const { f, body } of pages) {
    const ls = levels(body);
    assert.equal(ls[0], 2, `${f} 正文第一个标题要是 H2`);
    assert.ok(!ls.includes(1), f);
    steps(ls, f);
    for (const m of body.matchAll(/<img [^>]*>/g)) assert.match(m[0], /alt="[^"]{10,}" width="\d+" height="\d+"/);
  }
  assert.equal(levels(readFileSync(join(SITE, 'tools/charades/index.html'), 'utf8')).join(), '2', '工具里只有打印弹窗一个 H2');
  const home = pages.find((p) => p.f === 'index.md')!.body;
  for (const s of Object.values(SHOTS)) assert.ok(home.includes(s.alt), '首页要有示例图');
});

test('首页工具下方 1,200–1,800 词，主词占比 2.5%–3.5%，次词都出现', () => {
  const home = pages.find((p) => p.f === 'index.md')!;
  const c = home.meta.content as { faq: { q: string; a: string }[]; faq_title: string };
  const text = `${home.body} ${c.faq_title} ${c.faq.map((x) => `${x.q} ${x.a}`).join(' ')}`.replace(/<[^>]+>|\|[\s-|]*\||\]\([^)]*\)/g, ' ').toLowerCase();
  const n = (text.match(/[a-z][a-z'’-]*/g) || []).length;
  assert.ok(n >= 1200 && n <= 1800, `${n} 词`);
  const density = ((text.match(/charades generator/g) || []).length * 200) / n;
  assert.ok(density >= 2.5 && density <= 3.5, `主词占比 ${density.toFixed(2)}%`);
  for (const k of ['charades word generator', 'charades ideas', 'charades words']) assert.ok(text.includes(k), `没有出现 ${k}`);
});

test('广告占位：最多两个、高度写死、Heads Up 界面里没有；本阶段不带广告代码', () => {
  const tpl = readFileSync(join(SITE, 'theme/tool.html'), 'utf8');
  assert.equal((tpl.match(/class="ad"/g) || []).length, 2);
  assert.match(readFileSync(join(SITE, 'theme/style.css'), 'utf8'), /\.ad \{[^}]*[^-]height: \d+px/);
  const tool = readFileSync(join(SITE, 'tools/charades/index.html'), 'utf8');
  assert.ok(!/class="ad"/.test(tool));
  for (const t of [tpl, tool, readFileSync(join(SITE, 'theme/layout.html'), 'utf8')]) assert.ok(!/googlesyndication|adsbygoogle/.test(t));
});

test('本地 Demo 的写入脚本：引擎不是本机地址时，在发任何请求之前退出', () => {
  assert.ok(isLocalEngine('https://localhost:8799') && isLocalEngine('http://127.0.0.1:1/'));
  assert.ok(!isLocalEngine('https://localhost.example.com') && !isLocalEngine(''));
  for (const f of ['assets.ts', 'publish-local.ts', 'sync-base.ts']) {
    const r = spawnSync('node', [join(SITE, 'dev', f)], { cwd: root, encoding: 'utf8', env: { ...process.env, GEFEISITES_ENGINE: 'https://engine.invalid', GEFEISITES_MCP_TOKEN: 'x' } });
    assert.equal(r.status, 2, `${f} 应该在写之前退出：${r.stderr}`);
    assert.match(r.stderr, /只写本机引擎/);
  }
});
