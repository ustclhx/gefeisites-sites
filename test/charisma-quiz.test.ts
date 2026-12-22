// 魅力测验站（sites/charisma-quiz）：站名域名只写一处（换名换域名后零残留）、生成的文件和源头一致、计分（四种结果都能得到、平局规则、比例加起来 100）、
// 结果链接只带展示数据、答题流程的自动前进不会把人拉回去、结果条刻度和对比度、本地写入脚本只认本机、文案规则、SEO 长度和标题层级。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brand, contactOf, generate, SITE } from '../sites/charisma-quiz/build/build.ts';
import { loadCore, loadQuiz, type Style } from '../sites/charisma-quiz/build/load.ts';
import { ogPages } from '../sites/charisma-quiz/dev/og.ts';
import { isLocalEngine } from '../sites/charisma-quiz/dev/local-only.ts';
import { parsePage } from '../scripts/lib/layout.ts';

const root = join(import.meta.dirname, '..');
const rel = (p: string) => join('sites', 'charisma-quiz', p);
const core = loadCore();
const quiz = loadQuiz();
const N = quiz.questions.length;
/** 每题选「这个风格拿 3 分」的那一项 */
const pick = (s: Style) => quiz.questions.map((q) => q.options.findIndex((o) => o.w[s] === 3));
/** 能精确保留 32 位整数的确定性随机数（mulberry32），抽样测试用 */
const mulberry32 = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('站名和域名只写在 brand.json：手写的文件里不许写死', () => {
  const { name, domain } = brand();
  // 生成的文件由下一条测试保证和源头一致，换名换域名后零残留由再下一条测试保证
  const allowed = new Set([rel('brand.json'), ...[...generate().keys()].map(rel)]);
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
});

test('换站名和域名：只改 brand.json 重新生成，页面、设置、联系邮箱、分享图里旧站名旧域名零残留', () => {
  const old = brand();
  const next = { ...old, name: 'Zeta Sample Site', domain: 'zeta-sample.example' };
  const out = [...generate(undefined, next)].map(([f, t]) => [f, t] as const).concat(ogPages(next).map(([f, html]) => [`assets/${f}（dev/og.ts 生成的页面）`, html] as const));
  const left = out.filter(([, t]) => t.includes(old.name) || t.toLowerCase().includes(old.domain.toLowerCase())).map(([f]) => f);
  assert.deepEqual(left, [], '这些生成结果里还留着旧站名或旧域名');
  const site = JSON.parse(new Map(generate(undefined, next)).get('site.json')!);
  assert.equal(site.name, next.name);
  assert.equal(site.settings.data.contact, `hello@${next.domain}`, '联系邮箱由域名生成（法务页和关于页的联系链接用它）');
  assert.ok(ogPages(next).every(([, html]) => html.includes(next.domain)), '分享图底部写新域名');
  // 规范链接（canonical）和结果卡上的网址由引擎按站点域名生成、浏览器从规范链接读，仓库里不写域名（上一条测试守着）
  assert.equal(JSON.parse(readFileSync(join(SITE, 'site.json'), 'utf8')).settings.data.contact, contactOf(old));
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
  const rand = mulberry32(7);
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

test('结果码（#r= 和本机保存的上次结果）：只带名次和四项百分比，不带逐题答案；能原样还原显示的内容，乱写的、越界的不认', () => {
  const rand = mulberry32(11);
  const sets = [quiz.questions.map(() => 0), quiz.questions.map((q) => q.options.length - 1)];
  for (let k = 0; k < 2000; k++) sets.push(quiz.questions.map((q) => Math.floor(rand() * q.options.length)));
  const byCode = new Map<string, string>();
  let same = 0;
  for (const a of sets) {
    const r = core.score(quiz, a);
    const code = core.encode(quiz, r);
    assert.match(code, /^[0-9a-z]{2,7}$/, '链接参数要短、只有小写字母和数字');
    const shown = core.decode(quiz, code);
    assert.deepEqual(shown, { order: r.order, primary: r.primary, secondary: r.secondary, shares: r.shares }, '还原的正好是结果页显示的内容');
    assert.deepEqual(Object.keys(shown!).sort(), ['order', 'primary', 'secondary', 'shares'], '还原出来的东西里没有答案');
    assert.deepEqual(core.decode(quiz, code.toUpperCase()), shown, '大小写不敏感（有的聊天软件会改大小写）');
    const prev = byCode.get(code);
    if (prev !== undefined && prev !== a.join('')) same++;
    byCode.set(code, a.join(''));
  }
  assert.ok(same > 0, '码里没有逐题答案，不同的答案常会得到同一个码（极端结果仍可能只对应一套答案，隐私页如实写明）');
  assert.throws(() => core.encode(quiz, quiz.questions.map(() => 0) as never), '只收计分结果，不收答案');
  assert.equal(core.decode(quiz, ''), null);
  assert.equal(core.decode(quiz, '1xh57p'), null, '旧版（带答案的）链接不再认');
  assert.equal(core.decode(quiz, `${quiz.version}${(24 * 101 ** 3).toString(36)}`), null, '超出范围');
  // 名次和比例对不上（第二名比第一名高）
  assert.equal(core.decode(quiz, `${quiz.version}${(0 * 101 ** 3 + 60 * 101 ** 2 + 0 * 101 + 0).toString(36)}`), null);
  assert.equal(core.decode(quiz, `${quiz.version}ab-c`), null);
  // 页面上：地址栏、分享链接和本机保存都只用这个码，码只由计分结果生成
  const app = readFileSync(join(SITE, 'tools/charisma-quiz/src/app.js'), 'utf8');
  assert.deepEqual(app.match(/core\.encode\([^)]*\)\)?/g), ['core.encode(quiz, core.score(quiz, answers))'], 'app.js 只能在答完时用计分结果生成结果码');
  assert.match(app, /'\/types\/' \+ primary \+ '#r='/, '分享链接的结果码放在 # 片段里');
  assert.doesNotMatch(app, /searchParams|\?r=|location\.search/, '结果码不进查询参数（查询参数会随请求发给服务器）');
});

test('结果码只认这套题真实能出现的结果：精确枚举出所有可达的分数组合，不在其中的码一律无效', () => {
  const codes = new Set(Object.keys(core.possible(quiz)));
  assert.equal(codes.size, core.reachable(quiz).length, '每一种可达的分数组合对应一个码');
  // 每一种真实可能出现的分数都能解开，且解出的和计分一致
  for (const { points } of core.reachable(quiz)) {
    const order = core.ranking(quiz, points);
    const shares = core.shares(quiz, points, order);
    assert.deepEqual(core.decode(quiz, core.encode(quiz, { order, shares }))?.shares, shares);
  }
  // 格式合法、各项也都在单项范围内，但没有任何一套答案能得到：Warm 76 / Focus 22 / Authority 2 / Spark 0（审查举的例子）
  assert.equal(core.decode(quiz, '24tbk'), null, '76/22/2/0 不可达');
  assert.equal(core.decode(quiz, `${quiz.version}0`), null, 'Warm 100/0/0/0 不可达');
  // 随机抽格式合法的码：认的必须正好是可达集合里的
  const rnd = mulberry32(3);
  let accepted = 0;
  for (let i = 0; i < 20000; i++) {
    const code = `${quiz.version}${Math.floor(rnd() * 24 * 101 ** 3).toString(36)}`;
    const shown = core.decode(quiz, code);
    assert.equal(shown !== null, codes.has(code), code);
    if (shown) accepted++;
  }
  assert.ok(accepted < 100, `随机码绝大多数应无效（认了 ${accepted} 个）`);
  // 页面脚本不另带白名单，浏览器用同一份 core.js 现算
  assert.doesNotMatch(readFileSync(join(SITE, 'tools/charisma-quiz/script.js'), 'utf8'), /"bounds"|"codes"/);
});

test('答题流程：点选后的自动前进只对那一题有效；返回、下一题、重测、出结果都会取消它', () => {
  const timers = new Map<number, () => void>();
  let id = 0;
  const finished: number[][] = [];
  const f = core.flow(N, {
    render: () => {},
    finish: (a) => finished.push(a),
    later: (fn) => (timers.set(++id, fn), id),
    cancel: (t) => timers.delete(t as number),
  });
  const flush = () => {
    const fns = [...timers.values()];
    timers.clear();
    fns.forEach((fn) => fn());
  };
  f.begin();
  f.choose(1, true);
  flush();
  assert.equal(f.at(), 1, '点选后自动到下一题');
  // 点了选项马上按返回：回到上一题，等自动前进的时间过了也不会被拉回去
  f.choose(2, true);
  f.back();
  flush();
  assert.equal(f.at(), 0, '点选后立刻返回，不能被旧的自动前进拉回第 2 题');
  assert.equal(f.answer(1), 2, '返回不丢第 2 题的答案');
  // 同一题连点两次：只前进一题，答案是最后点的
  f.choose(3, true);
  f.choose(0, true);
  flush();
  assert.equal(f.at(), 1, '同一题连点两次只前进一题');
  assert.equal(f.answer(0), 0);
  // 点选后马上按 Next：只前进一题
  f.choose(1, true);
  f.next();
  flush();
  assert.equal(f.at(), 2, '点选后马上按 Next，自动前进不再多跳一题');
  // 点选后马上重测：从第 1 题重新开始，不会被拉到第 2 题
  f.choose(1, true);
  f.begin();
  flush();
  assert.equal(f.at(), 0);
  assert.equal(f.answer(0), undefined, '重测清空答案');
  // 出结果时停掉（结果页上不该再有跳题）
  f.choose(1, true);
  f.stop();
  flush();
  assert.equal(f.at(), 0);
  // 答完最后一题只出一次结果
  for (let i = 0; i < N; i++) {
    f.choose(0, true);
    flush();
  }
  assert.equal(finished.length, 1);
  assert.equal(finished[0].length, N);
});

test('结果条：网页和结果卡都按 0–100% 画，0% 没有长度；浅色和深色下填充色和轨道的对比度至少 3:1', () => {
  const css = readFileSync(join(SITE, 'theme/style.css'), 'utf8');
  const app = readFileSync(join(SITE, 'tools/charisma-quiz/src/app.js'), 'utf8');
  const card = readFileSync(join(SITE, 'tools/charisma-quiz/src/card.js'), 'utf8');
  assert.match(app, /class="cq-fill" style="width:' \+ r\.shares\[s\] \+ '%"/, '网页上的条宽就是百分比');
  assert.doesNotMatch(css.match(/\.cq-fill \{[^}]*\}/)![0], /min-width/, '.cq-fill 不能有最小宽度（0% 要是 0）');
  assert.doesNotMatch(css.match(/\.cq-bar span \{[^}]*\}/)![0], /min-width/);
  assert.match(card, /\(bw \* r\.shares\[s\]\) \/ 100/, '结果卡的条宽按 100% 比例');
  assert.match(card, /if \(r\.shares\[s\] > 0\)/, '结果卡上 0% 不画色块');
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
  const light = vars(css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))));
  const darkStart = css.indexOf(':root {', css.indexOf('prefers-color-scheme: dark'));
  const dark = vars(css.slice(darkStart, css.indexOf('}', darkStart)));
  for (const [scheme, v] of [['浅色', light], ['深色', dark]] as const)
    for (const fill of ['coral', 'violet']) assert.ok(ratio(v[fill], v.track) >= 3, `${scheme}：--${fill} 和 --track 对比度 ${ratio(v[fill], v.track).toFixed(2)}，要 ≥ 3`);
  // 结果卡（固定深色）
  for (const [a, b] of [['#ff7a66', '#3b3163'], ['#a993ff', '#3b3163']]) assert.ok(ratio(a, b) >= 3, `结果卡 ${a} / ${b}`);
});

test('本地 Demo 的写入脚本：引擎不是本机地址时，在发任何请求之前退出', () => {
  assert.ok(isLocalEngine('https://localhost:8798') && isLocalEngine('http://127.0.0.1:8787/') && isLocalEngine('https://[::1]:8798'));
  assert.ok(!isLocalEngine('https://engine.example.com') && !isLocalEngine('https://localhost.example.com') && !isLocalEngine(''));
  for (const script of ['dev/assets.ts', 'dev/publish-local.ts']) {
    const r = spawnSync('node', [join(SITE, script)], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
      // 不可达的地址：万一真发请求会报连接错误（退出码 1），而不是 2
      env: { ...process.env, GEFEISITES_ENGINE: 'https://engine.invalid', GEFEISITES_MCP_TOKEN: 'test-only' },
    });
    assert.equal(r.status, 2, `${script} 应该在第一次写之前以 2 退出：${r.stderr}`);
    assert.match(r.stderr, /GEFEISITES_ENGINE/, '报错里写明要改哪个设置');
    assert.doesNotMatch(r.stderr, /engine\.invalid/, '报错只说要改的设置，不回显当前值');
  }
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

test('计分分布：精确枚举全部答案组合（每题每个选项等可能），四种结果都能到达，每种主风格至少占 15%', () => {
  const count = Object.fromEntries(quiz.styles.map((s) => [s, 0])) as Record<Style, number>;
  let total = 0;
  for (const { points, count: n } of core.reachable(quiz)) {
    count[core.ranking(quiz, points)[0]] += n;
    total += n;
  }
  assert.equal(total, quiz.questions.reduce((a, q) => a * q.options.length, 1), '枚举覆盖了全部组合');
  for (const s of quiz.styles) assert.ok(count[s] / total >= 0.15, `${s} 只占 ${((count[s] * 100) / total).toFixed(2)}%`);
});

/** 访客看得到的手写文案：页面正文、内容源、题库、模板、测验脚本 */
const copyFiles = () => [
  ...pageFiles(pagesDir).map((f) => join('pages', f)),
  'src/content/home-guide.md',
  'src/content/home-faq.json',
  'src/content/types.json',
  ...readdirSync(join(SITE, 'src/content/types')).map((f) => join('src/content/types', f)),
  'tools/charisma-quiz/quiz.json',
  'tools/charisma-quiz/index.html',
  'tools/charisma-quiz/src/app.js',
  ...['tool.html', 'page.html', 'legal.html', '404.html', 'partials/header.html', 'partials/footer.html'].map((f) => join('theme', f)),
];

test('文案：页面正文里不写 {{ }}（引擎只在标题和描述里替换变量，正文会原样显示）', () => {
  for (const f of pageFiles(pagesDir)) {
    const { body } = parsePage(readFileSync(join(pagesDir, f), 'utf8'));
    assert.doesNotMatch(body, /\{\{/, `${f} 正文里有 {{ }}：引擎不会替换，访客会看到原文。改成「this site」这类说法，或挪进模板`);
  }
});

test('文案：全站用美式英语（不用英式词）', () => {
  const british = ['keen', 'holiday', 'straight away', 'any more', 'colour', 'favourite', 'organise', 'realise', 'recognise', 'apologise', 'behaviour', 'centre', 'whilst', 'cosy', 'programme', 'travelling', 'cancelled', 'wellbeing', 'judgement', 'practise', 'mum', 'fortnight', 'queue'];
  const bad: string[] = [];
  for (const f of copyFiles()) {
    const text = readFileSync(join(SITE, f), 'utf8').toLowerCase();
    for (const w of british) if (new RegExp(`\\b${w}\\b`).test(text)) bad.push(`${f}：「${w}」`);
  }
  assert.deepEqual(bad, [], '换成美式说法（vacation、right away、anymore、color、favorite、well-being……）');
});

test('文案：原型页正文不照搬结果页的优势和建议（不许有连续 6 个词相同）', () => {
  const words = (t: string) => t.toLowerCase().replace(/[“”"*]/g, '').match(/[a-z0-9']+/g) || [];
  const grams = (t: string) => {
    const w = words(t);
    return new Set(w.slice(0, Math.max(0, w.length - 5)).map((_, i) => w.slice(i, i + 6).join(' ')));
  };
  for (const s of quiz.styles) {
    const body = grams(readFileSync(join(SITE, 'src/content/types', `${s}.md`), 'utf8'));
    for (const line of [...quiz.results[s].strengths, ...quiz.results[s].tips]) {
      const hit = [...grams(line)].find((g) => body.has(g));
      assert.equal(hit, undefined, `src/content/types/${s}.md 照搬了结果页的「${line}」（「${hit}」）：原型页写展开的不同内容`);
    }
  }
});
