// 魅力测验站（sites/charisma-quiz）：站名域名只写一处、生成的文件和源头一致、计分（四种结果都能得到、平局规则、比例加起来 100）、结果链接能往返、SEO 长度和标题层级。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brand, generate, SITE } from '../sites/charisma-quiz/build/build.ts';
import { loadCore, loadQuiz, type Style } from '../sites/charisma-quiz/build/load.ts';
import { parsePage } from '../scripts/lib/layout.ts';

const root = join(import.meta.dirname, '..');
const rel = (p: string) => join('sites', 'charisma-quiz', p);
const core = loadCore();
const quiz = loadQuiz();
const N = quiz.questions.length;
/** 每题选「这个风格拿 3 分」的那一项 */
const pick = (s: Style) => quiz.questions.map((q) => q.options.findIndex((o) => o.w[s] === 3));

test('站名和域名只写在 brand.json：别的文件里不许写死', () => {
  const { name, domain } = brand();
  // site.json 由 build 从 brand.json 生成（下一条测试保证它和源头一致），所以也放行
  const allowed = new Set([rel('brand.json'), rel('site.json')]);
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const bad: string[] = [];
  for (const f of files) {
    if (allowed.has(f) || /\.(png|ico|jpe?g|webp)$/i.test(f)) continue;
    let text = '';
    try {
      text = readFileSync(join(root, f), 'utf8');
    } catch {
      continue;
    }
    // 站名区分大小写：主词「charisma quiz」「Charisma quiz」照常能写，只拦和 brand.json 里大小写完全一样的站名；域名不分大小写
    if (text.includes(name)) bad.push(`${f}：写死了站名「${name}」，改用模板里的 {{ site.name }}，或从 brand.json 读`);
    if (text.toLowerCase().includes(domain.toLowerCase())) bad.push(`${f}：写死了域名「${domain}」，改用 {{ site.domain }} / {{ site.url }}，或从 brand.json 读`);
  }
  assert.deepEqual(bad, []);
  const site = JSON.parse(readFileSync(join(SITE, 'site.json'), 'utf8'));
  assert.equal(site.name, name);
  assert.equal(site.settings.data.contact, brand().contact);
});

test('生成的文件和源头一致（改了 brand.json、quiz.json、src/ 或内容后要重跑 build）', () => {
  for (const [p, text] of generate()) assert.equal(readFileSync(join(SITE, p), 'utf8'), text, `${rel(p)} 过期了：运行 node sites/charisma-quiz/build/build.ts`);
});

test('题库：12～16 题，每题 3～4 个选项，每个选项正好给一个风格 3 分，每个风格在每题都有一个 3 分选项', () => {
  assert.ok(N >= 12 && N <= 16, `${N} 题`);
  assert.deepEqual([...quiz.tie_order].sort(), [...quiz.styles].sort());
  quiz.questions.forEach((q, i) => {
    assert.ok(q.options.length >= 3 && q.options.length <= 4, `第 ${i + 1} 题 ${q.options.length} 个选项`);
    for (const o of q.options) assert.equal(Object.values(o.w).filter((v) => v === 3).length, 1, `第 ${i + 1} 题「${o.t}」要正好一个 3 分`);
    for (const s of quiz.styles) assert.ok(q.options.some((o) => o.w[s] === 3), `第 ${i + 1} 题没有给 ${s} 3 分的选项`);
  });
  for (const s of quiz.styles) {
    const r = quiz.results[s];
    assert.equal(r.strengths.length, 3, `${s} 要 3 条优势`);
    assert.equal(r.tips.length, 3, `${s} 要 3 条建议`);
  }
});

test('计分：四种风格都能当主风格，也都能当第二风格', () => {
  for (const s of quiz.styles) assert.equal(core.score(quiz, pick(s)).primary, s, `每题都选 ${s} 应该得到 ${s}`);
  for (const a of quiz.styles)
    for (const b of quiz.styles) {
      if (a === b) continue;
      // 前 9 题选 a、后面选 b：a 为主、b 第二
      const answers = pick(a).map((x, i) => (i < 9 ? x : pick(b)[i]));
      const r = core.score(quiz, answers);
      assert.equal(r.primary, a);
      assert.equal(r.secondary, b, `${a} 为主时 ${b} 应该能当第二风格`);
    }
});

test('计分：平局按 tie_order 的先后定', () => {
  // 一题都不答：四个都是 0 分 → 名次就是 tie_order
  assert.deepEqual(core.score({ ...quiz, questions: [] }, []).order, quiz.tie_order);
  // 真实答案里找出主风格平局的组合：一半题选 x、一半题选 y，x、y 分数一样时主风格是 tie_order 里靠前的那个
  let found = 0;
  for (const x of quiz.styles)
    for (const y of quiz.styles) {
      if (x === y) continue;
      for (let cut = 0; cut <= N; cut++) {
        const answers = pick(x).map((v, i) => (i < cut ? v : pick(y)[i]));
        const r = core.score(quiz, answers);
        if (r.points[x] !== r.points[y] || r.points[x] !== Math.max(...Object.values(r.points))) continue;
        found++;
        const first = quiz.tie_order.indexOf(x) < quiz.tie_order.indexOf(y) ? x : y;
        assert.equal(r.primary, first, `${x} 和 ${y} 都是 ${r.points[x]} 分，应该是 ${first}`);
      }
    }
  assert.ok(found > 0, '题库里应该能凑出平局的答案，好验证平局规则');
  // 比例的零头也按先后分：分数 1 / 1 / 1 / 0 → 34 / 33 / 33 / 0，多出的 1 给 tie_order 里最靠前的
  const one = { ...quiz, questions: [{ q: '', options: [{ t: '', w: { warm: 1, focus: 1, authority: 1 } }] }] };
  assert.deepEqual(core.score(one, [0]).shares, { warm: 34, focus: 33, authority: 33, spark: 0 });
});

test('计分：四个比例都是整数，加起来正好 100（随机 2,000 组答案）', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let k = 0; k < 2000; k++) {
    const answers = quiz.questions.map((q) => Math.floor(rand() * q.options.length));
    const r = core.score(quiz, answers);
    const vals = Object.values(r.shares);
    assert.equal(vals.reduce((a, b) => a + b, 0), 100);
    for (const v of vals) assert.ok(Number.isInteger(v) && v >= 0);
    // 名次和分数一致：分数高的比例不会更低
    for (let i = 1; i < r.order.length; i++) assert.ok(r.points[r.order[i - 1]] >= r.points[r.order[i]] && r.shares[r.order[i - 1]] >= r.shares[r.order[i]]);
  }
});

test('结果链接 ?r=：编码后能原样解回答案（随机 2,000 组 + 全选第一项 + 全选最后一项），乱写的不认', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const sets = [quiz.questions.map(() => 0), quiz.questions.map((q) => q.options.length - 1)];
  for (let k = 0; k < 2000; k++) sets.push(quiz.questions.map((q) => Math.floor(rand() * q.options.length)));
  for (const a of sets) {
    const code = core.encode(quiz, a);
    assert.match(code, /^[0-9a-z]{2,9}$/, '链接参数要短、只有小写字母和数字');
    assert.deepEqual(core.decode(quiz, code), a);
    assert.deepEqual(core.decode(quiz, code.toUpperCase()), a, '大小写不敏感（有的聊天软件会改大小写）');
  }
  assert.equal(core.decode(quiz, ''), null);
  assert.equal(core.decode(quiz, 'zzzzzz'), null, '版本号不对');
  assert.equal(core.decode(quiz, `${quiz.version}${(4 ** N).toString(36)}`), null, '超出范围');
  assert.equal(core.decode(quiz, `${quiz.version}ab-c`), null);
  assert.throws(() => core.encode(quiz, [0, 1]), /one answer per question/);
});

const pagesDir = join(SITE, 'pages');
const pageFiles = (dir: string, pre = ''): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? pageFiles(join(dir, d.name), `${pre}${d.name}/`) : [`${pre}${d.name}`]));

test('SEO：标题 ≤60、描述 120～160、H1 ≤80；首页标题、描述、H1 带 charisma quiz，原型页带「<风格> charisma」', () => {
  for (const f of pageFiles(pagesDir)) {
    const { meta } = parsePage(readFileSync(join(pagesDir, f), 'utf8'));
    const title = String(meta.title).replace('{{ site.name }}', brand().name);
    const desc = String(meta.description);
    assert.ok(title.length <= 60, `${f} 标题 ${title.length} 字符`);
    assert.ok(desc.length <= 160 && desc.length >= 120, `${f} 描述 ${desc.length} 字符`);
    const content = meta.content as Record<string, unknown>;
    if (meta.kind === 'tool') assert.ok(String(content.h1).length <= 80, `${f} 的 H1 ${String(content.h1).length} 字符`);
  }
  const home = parsePage(readFileSync(join(pagesDir, 'index.md'), 'utf8')).meta;
  assert.match(String(home.title), /charisma quiz/i);
  assert.match(String(home.description), /charisma quiz/i);
  assert.match(String((home.content as { h1: string }).h1), /charisma quiz/i);
  for (const s of quiz.styles) {
    const m = parsePage(readFileSync(join(pagesDir, 'types', `${s}.md`), 'utf8')).meta;
    assert.match(String(m.title), new RegExp(`^${quiz.results[s].name} charisma`, 'i'));
    assert.match(String((m.content as { h1: string }).h1), new RegExp(`${quiz.results[s].name} charisma`, 'i'));
  }
});

test('SEO：标题层级不跳级（模板只有一个 H1，正文从 H2 开始；结果区的 H2、H3 也不跳）', () => {
  const levels = (html: string) => [...html.matchAll(/<h([1-6])[\s>]|^(#{1,6}) /gm)].map((m) => (m[1] ? Number(m[1]) : m[2].length));
  const noSkip = (ls: number[], where: string) => {
    for (let i = 1; i < ls.length; i++) assert.ok(ls[i] <= ls[i - 1] + 1, `${where}：h${ls[i - 1]} 之后直接 h${ls[i]}`);
  };
  for (const t of ['tool.html', 'page.html', 'legal.html', '404.html']) {
    const html = readFileSync(join(SITE, 'theme', t), 'utf8');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `theme/${t} 要正好一个 H1`);
    noSkip(levels(html), `theme/${t}`);
  }
  for (const t of ['layout.html', 'partials/header.html', 'partials/footer.html']) assert.equal(levels(readFileSync(join(SITE, 'theme', t), 'utf8')).length, 0, `theme/${t} 不放标题标签`);
  // 工具界面插在 H1 后面：自己的标题只能是 H2 / H3
  const app = readFileSync(join(SITE, 'tools/charisma-quiz/src/app.js'), 'utf8') + readFileSync(join(SITE, 'tools/charisma-quiz/index.html'), 'utf8');
  const appLevels = levels(app);
  assert.ok(!appLevels.includes(1) && appLevels.includes(2), '测验界面的题目和结果标题用 H2');
  assert.ok(appLevels.every((l) => l <= 3));
  for (const f of pageFiles(pagesDir)) {
    const { body } = parsePage(readFileSync(join(pagesDir, f), 'utf8'));
    const ls = levels(body);
    assert.ok(!ls.includes(1), `${f} 正文里不能再有 H1`);
    if (ls.length) assert.equal(ls[0], 2, `${f} 正文第一个标题要是 H2`);
    noSkip(ls, f);
  }
});

test('首页测验下方的指南（正文 + 常见问题）1,200–1,800 词', () => {
  const { meta, body } = parsePage(readFileSync(join(pagesDir, 'index.md'), 'utf8'));
  const faq = (meta.content as { faq: { q: string; a: string }[] }).faq.map((x) => `${x.q} ${x.a}`).join(' ');
  const words = `${body} ${faq}`.replace(/<[^>]+>|\|[\s-|]*\||\]\([^)]*\)/g, ' ').match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  assert.ok(words.length >= 1200 && words.length <= 1800, `指南 ${words.length} 词`);
});

test('声明：结果区和页脚都写明是娱乐自测、不是临床诊断、不涉及医疗或心理健康建议', () => {
  const app = readFileSync(join(SITE, 'tools/charisma-quiz/src/app.js'), 'utf8');
  const footer = readFileSync(join(SITE, 'theme/partials/footer.html'), 'utf8');
  for (const [where, text] of [['结果区', app], ['页脚', footer]] as const) {
    assert.match(text, /for fun/i, `${where}要写 for fun`);
    assert.match(text, /clinical diagnosis/i, `${where}要写 not a clinical diagnosis`);
    assert.match(text, /medical or mental health advice/i, `${where}要写不涉及医疗或心理健康建议`);
  }
});
