// 你比我猜站（sites/charades-generator）：站名域名只写一处、生成的文件和源头一致、词库去重和各分类条数、儿童组合没有不当词、
// 筛选和不重复抽词、计分状态存取、PDF（页数、张数、两种纸张、词不溢出）、SEO 长度和标题层级、本地写入脚本只认本机。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { brand, contactOf, generate, HOSTING, SHOTS, SITE } from '../sites/charades-generator/build/build.ts';
import { AUDIENCES, LEVELS, loadCore, loadPdf, loadWords, pack, parseWords, THEMES, type Filter } from '../sites/charades-generator/build/load.ts';
import { localChrome, stayLocal } from '../sites/charades-generator/dev/local.ts';
import { imagePages } from '../sites/charades-generator/dev/og.ts';
import { isLocalEngine } from '../scripts/lib/local.ts';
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
    if (text.toLowerCase().includes(name.toLowerCase())) bad.push(`${f}：写死了站名「${name}」，改用模板里的 {{ site.name }}，或从 brand.json 读`);
    if (text.toLowerCase().includes(domain.toLowerCase())) bad.push(`${f}：写死了域名「${domain}」，改用 {{ site.domain }} / {{ site.url }}，或从 brand.json 读`);
  }
  assert.deepEqual(bad, []);
});

// 引擎渲染出来的 canonical、sitemap、分享卡、面包屑由 dev/check-local.ts 对着 brand.json 查，换名后的由 dev/rename-check.ts 在本机引擎上演练
test('换站名和域名：只改 brand.json 重新生成，页面、设置、联系邮箱里旧站名旧域名零残留，图片里本来就不写', () => {
  const old = brand();
  const next = { ...old, name: 'Zeta Sample Site', domain: 'zeta-sample.example' };
  const out = [...generate(undefined, next), ...imagePages()];
  assert.deepEqual(out.filter(([, t]) => [old.name, old.domain].some((x) => t.toLowerCase().includes(x.toLowerCase()))).map(([f]) => f), [], '这些生成结果里还留着旧站名或旧域名');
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
    for (const aud of AUDIENCES) for (const level of LEVELS) assert.ok(n({ aud, level, theme }) >= 10, `${aud} + ${level} + ${theme} 只有 ${n({ aud, level, theme })} 条`);
  }
});

// 儿童词守卫：词和片名都先归一化（不分大小写、去掉标点和开头的 The）再比
const norm = (t: string) => t.toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const BANNED = new RegExp(`\\b(${[
  'alcohol\\w*', 'booze', 'liquor', 'beers?', 'wines?', 'champagne', 'whisk(?:e)?y', 'vodka', 'tequila', 'rum', 'gin', 'martini', 'margarita', 'cocktails?', 'bartender', 'bartending', 'sommelier', 'barfly', 'pub', 'drunk\\w*', 'tipsy', 'hangover', 'hungover', 'tailgating', 'shots', 'keg',
  'poker', 'casino', 'gambl\\w*', 'betting', 'smok\\w*', 'cigar\\w*', 'tobacco', 'vap(?:e|es|ing)', 'drugs?', 'weed', 'marijuana', 'cannabis', 'cocaine', 'heroin', 'stoned',
  'sex\\w*', 'nud(?:e|es|ity|ist)', 'naked', 'topless', 'kiss\\w*', 'making out', 'dating', 'one night stand', 'divorce', 'mistress', 'affair', 'pregnan\\w*', 'condom', 'lingerie', 'stripp?ers?', 'striptease', 'strip club', 'nipple', 'boobs?', 'butt', 'colonoscopy',
  'blood\\w*', 'gore', 'gory', 'kill\\w*', 'murder\\w*', 'corpse', 'suicide', 'guns?', 'gunfight', 'shooting', 'pistol', 'rifle', 'knife', 'stab\\w*', 'chainsaw', 'serial', 'tortur\\w*', 'execution', 'hanging a man',
  'damn', 'hell', 'crap', 'ass', 'bitch', 'bastard', 'ouija', 'exorci\\w*', 'bouncer', 'undertaker', 'brawl', 'tattoo', 'swiping', 'ghosted',
].join('|')})\\b`);
const ADULT_FILMS = ['The Godfather', 'Pulp Fiction', 'Fight Club', 'The Silence of the Lambs', 'Gladiator', 'Braveheart', 'Goodfellas', 'Fatal Attraction', 'The Matrix', 'The Terminator', 'Alien vs. Predator', 'The Exorcist', 'The Shining', 'Psycho', 'Scream', 'Carrie', 'Get Out', 'The Blair Witch Project', 'A Nightmare on Elm Street', "Rosemary's Baby", 'Die Hard', 'Bad Santa', 'Love Actually', 'The Hangover', 'Bridesmaids', 'Superbad', 'Anchorman', 'Pretty Woman', 'Taxi Driver', 'The Wolf of Wall Street', 'No Country for Old Men', 'Titanic', 'Twilight', 'The Hunger Games', 'A Quiet Place', 'Snakes on a Plane', 'Speed'];
const adultFilm = new Set(ADULT_FILMS.map(norm));
const unsuitable = (w: string) => BANNED.test(norm(w)) || adultFilm.has(norm(w));

test('儿童词守卫本身：该拦的拦住，不误伤', () => {
  for (const w of ['Alcohol', 'Drinking ALCOHOL', 'Wine-tasting', 'Bottle of rum', 'the exorcist', 'PULP FICTION', 'Godfather', 'Strip club', 'Bloody nose', 'Naked mole rat', 'Kissing booth']) assert.ok(unsuitable(w), `漏了「${w}」`);
  for (const w of ['Ginger ale', 'Racing Stripes', 'Speed skating', 'Hanging ornaments', 'Seashell', 'Skeleton', 'Classroom', 'Butterfly', 'Drumroll', 'Screaming on a roller coaster', 'Falling star', 'Public speaking']) assert.ok(!unsuitable(w), `误伤「${w}」`);
});

test('Kids、Family 和图标模式里没有不适合儿童的词', () => {
  const names = new Set(entries.map((e) => norm(e.word)));
  for (const f of ADULT_FILMS) assert.ok(names.has(norm(f)), `禁片名单里的「${f}」词库里没有，名单写错了`);
  const child = new Set([...core.pool(words, F({ aud: 'kids' })), ...core.pool(words, F({ aud: 'family' })), ...core.pool(words, F({ pic: true }))]);
  // 命中就把词移到 [… | a] 或 [… | ta] 段
  assert.deepEqual([...child].map((i) => words[i][0]).filter(unsuitable), []);
  // 标了 kids 的词 teens / adults / family 也都看得到，不会只出现在一个人群里
  for (const e of entries) {
    assert.equal(new Set(e.audiences).size, e.audiences.length, e.word);
    if (e.audiences.includes('kids')) assert.deepEqual([...e.audiences].sort(), [...AUDIENCES].sort(), e.word);
  }
});

test('词库写法：人群和主题重复、+ 前面没有 emoji 都不收', () => {
  for (const bad of ['[easy | kkkk]\nLion', '[easy | ktafk]\nLion', '[easy | ktaf | animals]\nLion', '[easy | ktaf | movies movies]\nLion']) assert.throws(() => parseWords('animals', bad), /段头写错了/, bad);
  assert.deepEqual(parseWords('animals', '[easy | ktaf]\nMosquito 🦟+!; Owl 🦉; Moth').map((e) => [e.word, e.emoji, e.picture, e.levels.length]), [['Mosquito', '🦟', true, 2], ['Owl', '🦉', false, 1], ['Moth', '', false, 1]]);
});

test('图标：片名和角色名只有文字；图标模式只出标了 + 的儿童词，而且没有两个词用同一个图', () => {
  const seen = new Map<string, string>();
  for (const e of entries) {
    if (e.themes.includes('movies') || e.themes.includes('disney')) assert.equal(e.emoji, '', `「${e.word}」是片名或角色名，不配图`);
    if (!e.picture) continue;
    assert.ok(e.emoji && e.audiences.includes('kids'), `「${e.word}」标了 +，但没有 emoji 或不是儿童词`);
    assert.ok(e.word.split(' ').length <= 4, `「${e.word}」太长，一张图说不清，去掉 +`);
    assert.ok(!seen.has(e.emoji), `「${e.word}」和「${seen.get(e.emoji)}」是同一个图，孩子分不清，去掉一个的 +`);
    seen.set(e.emoji, e.word);
  }
  assert.ok(seen.size >= 150, `图标模式只有 ${seen.size} 个词`);
  // 审查点过名的：图不等于词，不能回到图标模式
  for (const w of ['Playing hide and seek', 'Christmas card', 'Candy bag', 'Kitten playing with yarn', 'Pizza delivery driver', 'Architect', 'Corn maze', 'Losing a tooth', 'Moonwalk']) assert.ok(!entries.find((e) => e.word === w)!.picture, w);
});

/** 文案里举的示例词 → 读者照那一段的筛选必须抽得到。引号和斜体里的词都要在这里登记，不是词库里的写 null */
const EXAMPLES: Record<string, Record<string, [string, Partial<Filter>] | null>> = {
  'src/content/home.md': {
    'close enough': null,
    'failing a driving test': ['Failing a driving test', { aud: 'teens', level: 'funny' }],
    procrastinating: ['Procrastinating', { aud: 'adults', level: 'hard' }],
    'winning streak': ['Winning streak', { aud: 'adults', level: 'hard' }],
    'bobbing for apples': ['Bobbing for apples', { aud: 'family', theme: 'halloween' }],
    'penguin on a slippery floor': ['Penguin on a slippery floor', { aud: 'family' }],
  },
  'src/content/kids-charades.md': { teacher: ['Teacher', { aud: 'kids', theme: 'jobs' }], 'You are a teacher': null },
  'src/content/movie-charades.md': { the: null, of: null, 'sounds like': null, 'The Lion King': ['The Lion King', { aud: 'family', theme: 'movies' }], 'King Kong': ['King Kong', { aud: 'family', theme: 'movies' }] },
  'src/content/christmas-charades.md': {},
  'src/content/landing.json': {
    'Jaws, Frozen, King Kong, Up, Shrek': null, // 见下面的列举
  },
  'pages/how-to-play.md': { the: null },
};
test('文案里举的示例词，在它说的那组筛选里都抽得到', () => {
  const can = (word: string, f: Partial<Filter>) => core.pool(words, F(f)).some((i) => words[i][0] === word);
  for (const [file, known] of Object.entries(EXAMPLES)) {
    const text = readFileSync(join(SITE, file), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
    if (file.endsWith('.md'))
      for (const m of text.matchAll(/"([^"]+)"|(?<!\*)\*([^*\n]+)\*(?!\*)/g)) {
        const q = (m[1] ?? m[2]).replace(/[.,]$/, '');
        assert.ok(q in known, `${file} 里的「${q}」没登记：是示例词就写上它该在哪组筛选里抽到，不是就写 null`);
      }
    for (const [q, at] of Object.entries(known)) {
      assert.ok(text.includes(q), `${file} 里已经没有「${q}」，从登记里删掉`);
      if (at) assert.ok(can(...at), `${file} 举了「${at[0]}」，但按 ${JSON.stringify(at[1])} 抽不到`);
    }
  }
  const landing = readFileSync(join(SITE, 'src/content/landing.json'), 'utf8').toLowerCase();
  for (const w of ['Jaws', 'Frozen', 'King Kong', 'Up', 'Shrek']) assert.ok(can(w, { aud: 'family', theme: 'movies' }), w);
  for (const w of ['Santa Claus', 'Snowman', 'Reindeer', 'Gift wrapping', 'Snowball fight']) assert.ok(landing.includes(w.toLowerCase()) && can(w, { aud: 'family', theme: 'christmas', level: 'easy' }), w);
  assert.ok(can('Silent Night', { aud: 'family', theme: 'christmas' }));
  assert.ok(can('Moonwalk', { aud: 'family' }), '示例图里的词');
});

test('筛选：三项条件同时满足；选「全部」等于不筛', () => {
  for (const i of core.pool(words, F({ aud: 'teens', level: 'funny', theme: 'sports' }))) {
    const e = entries[i];
    assert.ok(e.audiences.includes('teens') && e.levels.includes('funny') && e.themes.includes('sports'), e.word);
  }
  assert.equal(core.pool(words, F()).length, words.length);
  for (const i of core.pool(words, F({ pic: true }))) assert.ok(entries[i].picture, entries[i].word);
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
  // Heads Up 也从这里拿词：不动记分板上的词，洗牌也不把它放回去
  const onBoard = core.draw(words, s, rand);
  const taken = core.take(words, s, rand);
  assert.ok(s.word === onBoard && taken !== onBoard && s.used.includes(taken));
  core.reshuffle(words, s);
  assert.ok(s.used.includes(onBoard) && !s.used.includes(taken));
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
  const back = core.load(core.save(s, 'b1'), 'b1', words)!;
  assert.deepEqual(back, { ...s, phase: 'pause' });
  const moved = core.load(core.save(s, 'b1'), 'b2', words)!;
  assert.deepEqual([moved.used, moved.word, moved.teams[1].s, moved.phase], [[], -1, 8, 'free'], '词库变了：比分留下，词的编号作废');
  assert.equal(core.load(null, 'b1', words), null);
  assert.equal(core.load('{oops', 'b1', words), null);
  const raw = (o: object) => core.load(JSON.stringify({ bank: 'b1', s: o }), 'b1', words)!;
  assert.deepEqual(raw({ teams: [{ n: 5, s: -4 }], turn: 9, used: [99999, 'x'], word: 1e9, len: 7, left: 1e9, phase: '?', f: { aud: 'x' } }), core.fresh());
  const all = core.fresh(); all.f.aud = '';
  assert.equal(core.load(core.save(all, 'b'), 'b', words)!.f.aud, '', '选了 All 要记住');
  // 筛选字段坏了：不报错，也不会留下空词池
  for (const bad of [{ toString: null }, 'constructor', '__proto__', 'hasOwnProperty', ['kids'], 1, null, true])
    for (const k of ['aud', 'level', 'theme']) assert.deepEqual(raw({ f: { [k]: bad } }), core.fresh(), `${k} = ${JSON.stringify(bad)}`);
  assert.deepEqual(raw({ f: 'x', teams: 'y', used: { length: 3 }, got: 4 }), core.fresh());
  assert.deepEqual(raw({ f: { aud: 'kids', theme: 'movies', pic: true } }).f, core.fresh().f, '没有词的组合回到默认');
  // 当前词要真的抽过、而且还在这组筛选里
  const lion = words.findIndex((w) => w[0] === 'Lion'), f = F({ aud: 'kids', theme: 'animals' });
  assert.equal(raw({ f, word: lion, used: [lion], phase: 'pause', left: 9 }).word, lion);
  assert.equal(raw({ f, word: lion, used: [], phase: 'pause', left: 9 }).word, -1, '没抽过');
  assert.equal(raw({ f: F({ aud: 'kids', theme: 'jobs' }), word: lion, used: [lion], phase: 'pause', left: 9 }).word, -1, '不在筛选里');
  // 还没开始的时候：数字就是选的时长；暂停和结束时保留剩余量
  for (const len of [30, 60, 90]) {
    for (const phase of ['free', 'ready']) assert.deepEqual([raw({ f, len, left: 7, phase })].map((x) => [x.phase, x.len, x.left]), [[phase, len, len]]);
    assert.deepEqual([raw({ f, len, left: 7, phase: 'pause' }).left, raw({ f, len, left: 7, phase: 'over' }).left, raw({ f, len, left: 'x', phase: 'pause' }).left], [7, 7, len]);
  }
  // 图标模式开启前的人群跟着存；值不对、或没开图标模式就不留
  const kidsPic = F({ aud: 'kids', pic: true });
  for (const before of ['', 'adults', 'family']) {
    const x = raw({ f: kidsPic, before });
    assert.equal(x.before, before);
    assert.equal(core.load(core.save(x, 'b1'), 'b1', words)!.before, before);
    assert.equal(core.newGame(x).before, before, '新的一局也记得');
  }
  for (const before of ['toString', 'x', 1, ['kids'], {}, undefined]) assert.equal(raw({ f: kidsPic, before }).before, null);
  assert.equal(raw({ f: F({ aud: 'adults' }), before: 'teens' }).before, null);
  // 剩余时间：不足一秒照原样，到 0 就是时间到，不会变回整轮
  assert.deepEqual([raw({ f, len: 60, left: 0.4, phase: 'run', used: [lion], word: lion })].map((x) => [x.phase, x.left]), [['pause', 0.4]]);
  for (const phase of ['run', 'pause', 'time']) {
    const x = raw({ f, len: 60, left: 0, phase, used: [lion], word: lion });
    assert.deepEqual([x.phase, x.left, x.word], ['time', 0, lion], phase);
  }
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
  assert.equal(levels(readFileSync(join(SITE, 'tools/charades/index.html'), 'utf8')).join(), '2', '工具里写死的只有打印弹窗一个 H2；点出来的由 dev/check-local.ts 查');
  const home = pages.find((p) => p.f === 'index.md')!.body;
  for (const s of Object.values(SHOTS)) assert.ok(home.includes(s.alt), '首页要有示例图');
});

test('结构化数据：首页不带面包屑，其他页都有名字可用', () => {
  for (const { f, meta } of pages) assert.equal(!!(meta.content as { crumb?: string }).crumb, f !== 'index.md', `${f} 的 content.crumb`);
});

test('字体自己放：不请求 Google，样式里的地址和文件内容对得上，许可证随文件带着、页面上也有全文', () => {
  const css = readFileSync(join(SITE, 'theme/style.css'), 'utf8'), layout = readFileSync(join(SITE, 'theme/layout.html'), 'utf8');
  for (const f of ['theme', 'tools/charades', 'tools/charades/src', 'pages', 'dev'].flatMap((d) => readdirSync(join(SITE, d), { withFileTypes: true }).filter((x) => x.isFile()).map((x) => join(d, x.name)))) assert.ok(!/fonts\.(googleapis|gstatic)\.com|Google Fonts/.test(readFileSync(join(SITE, f), 'utf8')), `${f} 还在用 Google Fonts`);
  const files = readdirSync(join(SITE, 'assets/fonts')).filter((x) => x.endsWith('.woff2'));
  assert.deepEqual([...css.matchAll(/url\("\/_a\/([^."]+)\./g)].map((m) => `${m[1]}.woff2`).sort(), files.sort());
  for (const f of files) {
    const url = `/_a/${f.replace('.woff2', '')}.${createHash('sha256').update(readFileSync(join(SITE, 'assets/fonts', f))).digest('hex').slice(0, 10)}.woff2`;
    assert.ok(css.includes(`url("${url}")`), `style.css 里 ${f} 的地址要是 ${url}（换了字体文件就要改）`);
    if (layout.includes(f.replace('.woff2', '.'))) assert.ok(layout.includes(url), 'layout.html 的预加载地址');
  }
  assert.match(css, /\/\*! Anton: Copyright 2020[^*]*Barlow: Copyright 2017/);
  const page = readFileSync(join(SITE, 'pages/font-licenses.md'), 'utf8');
  for (const n of ['anton', 'barlow']) assert.match(readFileSync(join(SITE, `assets/fonts/OFL-${n}.txt`), 'utf8'), /Copyright \d{4}[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
  for (const t of ['Copyright 2020 The Anton Project Authors', 'Copyright 2017 The Barlow Project Authors', 'THE FONT SOFTWARE IS PROVIDED "AS IS"']) assert.ok(page.includes(t), t);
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

/** 跑一个脚本（不挡住本进程里的模拟服务） */
const run = (file: string, args: string[], env: Record<string, string | undefined>, cwd = root) =>
  new Promise<{ status: number | null; err: string }>((done) => {
    const p = spawn('node', [file, ...args], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (status) => done({ status, err }));
  });
/** 回环上的模拟服务，记下收到的请求 */
async function mock(handler: http.RequestListener) {
  const seen: { url?: string; auth?: string }[] = [];
  const s = http.createServer((req, res) => { seen.push({ url: req.url, auth: req.headers.authorization }); handler(req, res); });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.closeAllConnections(); s.close(); } };
}

test('只在本地的站：自己的写入脚本、通用 push / pull、读本地站的脚本，地址不是本机时都在发请求之前退出', async () => {
  assert.ok(isLocalEngine('https://localhost:8799') && isLocalEngine('http://127.0.0.1:1/'));
  for (const u of ['https://localhost.example.com', 'http://localhost@evil.example', 'http://127.0.0.1.evil.example', '']) assert.ok(!isLocalEngine(u), u);
  assert.equal(brand().local_only, true, '还没上线就要有 local_only');
  const { domain } = brand(), dev = (f: string) => join(SITE, 'dev', f), remote = { GEFEISITES_ENGINE: 'https://engine.invalid', GEFEISITES_MCP_TOKEN: 'x' };
  const cases: [string, string[]][] = [
    ...['assets.ts', 'publish-local.ts', 'sync-base.ts', 'rename-check.ts'].map((f): [string, string[]] => [dev(f), []]),
    // 按域名、按目录名都拦；pull 混在别的站后面也拦
    ...[[domain], [domain, '--dry-run'], ['charades-generator']].map((a): [string, string[]] => [join(root, 'scripts/push.ts'), a]),
    ...[[domain], ['charades-generator'], ['wordladdersolver.org', domain]].map((a): [string, string[]] => [join(root, 'scripts/pull.ts'), a]),
    ...['check-local.ts', 'interact-check.ts', 'wordfreq.ts'].map((f): [string, string[]] => [dev(f), ['https://engine.invalid']]),
  ];
  await Promise.all(cases.map(async ([f, args]) => {
    const r = await run(f, args, remote);
    assert.equal(r.status, 2, `${f} ${args.join(' ')} 应该在发请求之前退出：${r.err}`);
    assert.match(r.err, /只许用本机引擎|只查本机/);
  }));
});

test('本机引擎：不跟跳转，只用这次明确给的令牌', async () => {
  const away = await mock((_, res) => res.end('{}'));
  const hop = await mock((_, res) => { res.writeHead(307, { location: `${away.url}/mcp` }); res.end(); });
  const plain = await mock((_, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ result: { content: [{ type: 'text', text: '[]' }] } })); });
  // 复制一份脚本到临时目录，旁边放一个带「正式令牌」的 .env，看它会不会被拿去用
  const dir = mkdtempSync(join(tmpdir(), 'charades-mcp-'));
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  writeFileSync(join(dir, '.env'), 'GEFEISITES_MCP_TOKEN=from-dotenv\n');
  writeFileSync(join(dir, 'go.ts'), "import { call } from './scripts/lib/mcp.ts';\nawait call('list_sites');\n");
  try {
    const bounced = await run(join(dir, 'go.ts'), [], { GEFEISITES_ENGINE: hop.url, GEFEISITES_MCP_TOKEN: 'given' }, dir);
    assert.notEqual(bounced.status, 0);
    assert.deepEqual([hop.seen.length, away.seen.length], [1, 0], '跳转要被拒，第二个地址一个请求也收不到');
    const bare = await run(join(dir, 'go.ts'), [], { GEFEISITES_ENGINE: plain.url, GEFEISITES_MCP_TOKEN: undefined }, dir);
    assert.notEqual(bare.status, 0);
    assert.match(bare.err, /明确给本地令牌/);
    assert.equal(plain.seen.length, 0);
    const ok = await run(join(dir, 'go.ts'), [], { GEFEISITES_ENGINE: plain.url, GEFEISITES_MCP_TOKEN: 'given' }, dir);
    assert.equal(ok.status, 0, ok.err);
    assert.equal(plain.seen[0].auth, 'Bearer given');
  } finally { for (const s of [away, hop, plain]) s.close(); }
});

test('本地一键发布：.env 里的令牌不算数，缺明确给的令牌时一个请求也不发、文件也不动；给了就一路用它', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'charades-publish-'));
  const site = join(dir, 'sites', 'charades-generator');
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(SITE, site, { recursive: true, filter: (f) => !f.endsWith('.sync.json') });
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  const calls: string[] = [], tokens = new Set<string | undefined>();
  const engine = await mock((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      const { name } = (JSON.parse(body) as { params: { name: string } }).params;
      calls.push(name); tokens.add(req.headers.authorization);
      const reply: Record<string, unknown> = { get_site: { site: JSON.parse(readFileSync(join(site, 'site.json'), 'utf8')), theme: [], pages: [] }, site_tool_list: [], game_list: [], data_get: { collections: [] }, publish: { published: true, version: 1 } };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(reply[name] ?? {}) }] } }));
    });
  });
  writeFileSync(join(dir, '.env'), `GEFEISITES_ENGINE=${engine.url}\nGEFEISITES_MCP_TOKEN=from-dotenv\n`);
  const script = join(site, 'tools/charades/script.js');
  rmSync(script);
  try {
    const cases = [[undefined, 'publish-local.ts'], ['', 'publish-local.ts'], [undefined, 'rename-check.ts'], [undefined, 'sync-base.ts'], [undefined, 'assets.ts']] as const;
    await Promise.all(cases.map(async ([GEFEISITES_MCP_TOKEN, f]) => {
      const r = await run(join(site, 'dev', f), [], { GEFEISITES_ENGINE: engine.url, GEFEISITES_MCP_TOKEN }, dir);
      assert.notEqual(r.status, 0, f);
      assert.match(r.err, /明确给本地令牌/, f);
    }));
    assert.equal(engine.seen.length, 0, '主进程和子进程都不许发请求');
    assert.ok(!existsSync(script), '还没开始生成文件');
    const ok = await run(join(site, 'dev/publish-local.ts'), [], { GEFEISITES_ENGINE: engine.url, GEFEISITES_MCP_TOKEN: 'given' }, dir);
    assert.equal(ok.status, 0, ok.err);
    assert.ok(calls.includes('page_upsert') && calls.at(-1) === 'publish', '子进程推了页面，最后发布');
    assert.deepEqual([...tokens], ['Bearer given']);
  } finally { engine.close(); }
});

test('检查用的浏览器只连得到三个回环主机：站外跳转和 Chrome 默认绕过代理的地址，一个请求也到不了', async () => {
  // 隔离：三个浏览器都把所有主机名和 IP 解析到 127.0.0.1，下面的「站外」全落在本机这个探针上，不会碰到真实地址
  const probe = await mock((_, res) => res.end('outside'));
  const port = new URL(probe.url).port;
  // 每种情况各有自己的落点；链路本地和 *.localhost 是 Chrome 默认绕过代理的
  const land: Record<string, string> = {
    '/literal': `http://192.0.2.1:${port}/literal`,
    '/once': `http://outside.test:${port}/once`,
    '/twice-mid': `http://outside.test:${port}/twice`,
    '/img.png': `http://outside.test:${port}/img.png`,
    '/link4': `http://169.254.77.77:${port}/link4`,
    '/link6': `http://[fe80::77]:${port}/link6`,
    '/sub': `http://sub.localhost:${port}/sub`,
  };
  const site = await mock((req, res) => {
    const to = req.url === '/twice' ? '/twice-mid' : land[req.url!];
    if (to) { res.writeHead(302, { location: to }); res.end(); return; }
    res.setHeader('content-type', 'text/html'); res.end('<title>ok</title><img src="/img.png">');
  });
  const wall = await mock((req) => req.destroy());
  const args = ['--host-resolver-rules=MAP * 127.0.0.1'];
  const chrome = (...a: string[]) => chromium.launch({ channel: 'chrome', args: [...a, ...args] });
  const [guarded, plain, defaults] = await Promise.all([localChrome(args), chrome('--no-proxy-server'), chrome(`--proxy-server=${wall.url}`)]);
  const reached = () => probe.seen.splice(0).map((x) => x.url!).filter((u) => u !== '/favicon.ico').sort();
  const tour = async (b: Browser, paths: string[]) => {
    const ctx = await b.newContext(), found: string[] = [];
    stayLocal(ctx, (t) => found.push(t));
    const p = await ctx.newPage();
    for (const path of paths) await p.goto(site.url + path, { waitUntil: 'networkidle' }).catch(() => {});
    await ctx.close();
    return found;
  };
  try {
    // 先用不属于任何人的文档专用地址确认 IP 也会改到探针，再试链路本地地址
    await tour(plain, ['/literal']);
    assert.deepEqual(reached(), ['/literal'], 'IP 没有改到本机探针，不能往下试');
    const all = ['/', '/once', '/twice', '/link4', '/link6', '/sub'];
    const landed = ['/img.png', '/link4', '/link6', '/once', '/sub', '/twice'];
    await tour(plain, all);
    assert.deepEqual(reached(), landed, '对照：普通 Chrome 每个落点都到得了');
    await tour(defaults, all);
    assert.deepEqual(reached(), ['/link4', '/link6', '/sub'], '对照：只设代理时，默认例外仍会直连');
    const found = await tour(guarded, all);
    assert.deepEqual(reached(), [], '检查用的浏览器一个都到不了');
    assert.deepEqual([...new Set(found)].filter((x) => !x.endsWith('/favicon.ico')).sort(), landed.map((u) => `请求了站外地址 ${land[u === '/twice' ? '/twice-mid' : u]}`).sort(), '每一个都要报出来');
    // 脚本接受的三个回环主机照常直连
    const p = await guarded.newPage();
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      await p.goto(`http://${host}:${new URL(site.url).port}/`);
      assert.equal(await p.title(), 'ok', host);
    }
  } finally { await Promise.all([guarded, plain, defaults].map((b) => b.close())); for (const s of [probe, site, wall]) s.close(); }
});

test('隐私页：本地预览和正式托管只写适用的那一句托管说明', () => {
  for (const [on, off, local_only] of [['preview', 'live', true], ['live', 'preview', false]] as const) {
    const out = generate(undefined, { ...brand(), local_only });
    const page = out.get('pages/privacy.md')!;
    assert.ok(page.includes(HOSTING[on]) && !page.includes(HOSTING[off]) && !page.includes('%%'));
    assert.equal(/Cloudflare/.test(page), !local_only);
    assert.equal(!!JSON.parse(out.get('site.json')!).settings.data.preview, local_only, '顶部的预览说明用同一个开关');
    assert.match(page, /short error report/); assert.match(page, /doesn't contact a font company/);
  }
});
