// 生成这个站里由数据算出来的文件：site.json、pages/index.md、三个分类页、pages/about.md 里的联系邮箱、pages/privacy.md 里的托管说明、tools/charades/script.js。
// 站名和域名只写在 brand.json（联系邮箱由域名生成：hello@<域名>）：改了它重新跑一遍（node sites/charades-generator/build/build.ts）再推送即可；
// 图片里不写站名和域名，换名不用重做图。
// 模板、样式、条款和字体许可页是手写的，里面用 {{ site.name }} / {{ site.data.contact }}，不写死。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadCore, loadWords, pack, SITE, THEMES, TOOL_SRC, type Audience, type Entry, type Level, type Theme } from './load.ts';

export { SITE };
const read = (p: string) => readFileSync(join(SITE, p), 'utf8');
const readJson = <T>(p: string) => JSON.parse(read(p)) as T;

/** local_only：还在本地 Demo 阶段，通用的 push / pull 只肯对本机引擎动它（scripts/lib/local.ts）；上线时删掉这一项 */
export interface Brand { name: string; domain: string; copyright_year: string; local_only?: boolean }
export const brand = (): Brand => readJson<Brand>('brand.json');
export const contactOf = (b: Brand) => `hello@${b.domain}`;

interface Img { url: string; width: number; height: number }
/** dev/assets.ts 上传素材后写的 assets.json：图标和默认分享图（站点设置）、首页的两张示例图 */
export interface AssetsFile { settings?: Record<string, unknown>; shots?: Record<'headsup' | 'cards', Img> }
export const readAssets = (): AssetsFile => (existsSync(join(SITE, 'assets', 'assets.json')) ? readJson<AssetsFile>('assets/assets.json') : {});

type Faq = { q: string; a: string }[];
type Group = [title: string, theme: Theme | '', level: Level, count: number, aud?: Audience];
interface Landing { title: string; description: string; crumb: string; h1: string; aud: Audience | ''; theme: Theme | ''; faq: Faq; list: { aud: Audience | ''; groups: Group[] } }

export const SHOTS = {
  headsup: { alt: 'A phone held sideways in Heads Up mode showing the word Moonwalk between a blue Got it side and an orange Pass side', caption: 'What your friends see. The blue side is under your right hand.' },
  cards: { alt: 'The top rows of a printed sheet of charades cards, three to a row with dashed cutting lines, each with a theme and a word', caption: 'The top of a sample sheet. A full page has 12 cards in three columns.' },
} as const;

export const HOSTING = {
  preview: "This copy is a preview, so the computer it runs on handles those requests. They don't reach a hosting company.",
  live: 'Our hosting company, Cloudflare, handles those requests and uses them to deliver the site and block abuse.',
} as const;

export const BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'Applebot-Extended', 'Amazonbot', 'CCBot', 'meta-externalagent', 'cohere-ai', 'MistralAI-User'];

const page = (meta: Record<string, unknown>, body: string) => `---\n${JSON.stringify(meta, null, 2)}\n---\n${body.trim()}\n`;

/** 分类页的词表：按段取前 N 个不重复的词，直接写进页面，搜索引擎和不开脚本的人也读得到 */
function wordLists(l: Landing['list'], words: Entry[]): string {
  const used = new Set<string>();
  return l.groups
    .map(([title, theme, level, count, aud = l.aud]) => {
      const pick = words.filter((w) => (!theme || w.themes.includes(theme)) && w.levels.includes(level) && (!aud || w.audiences.includes(aud as Audience)) && !used.has(w.word));
      // 均匀地取，不全挤在词库开头
      const step = Math.max(1, Math.floor(pick.length / count));
      const out = pick.filter((_, i) => i % step === 0).slice(0, count);
      out.forEach((w) => used.add(w.word));
      return `### ${title}\n\n<ul class="words">\n${out.map((w) => `<li>${w.word.replace(/&/g, '&amp;')}</li>`).join('\n')}\n</ul>`;
    })
    .join('\n\n');
}

export function generate(assets: AssetsFile = readAssets(), b: Brand = brand()): Map<string, string> {
  const words = loadWords();
  const core = loadCore();
  const out = new Map<string, string>();
  const landing = readJson<Record<string, Landing>>('src/content/landing.json');
  const link = (path: string) => ({ path: `/${path}`, label: landing[path].h1 });
  const rules = { path: '/how-to-play', label: 'How to play charades' };

  const shot = (k: keyof typeof SHOTS) => {
    const im = assets.shots?.[k];
    return im ? `<figure class="shot"><img src="${im.url}" alt="${SHOTS[k].alt}" width="${im.width}" height="${im.height}" loading="lazy"><figcaption>${SHOTS[k].caption}</figcaption></figure>` : '';
  };
  out.set(
    'pages/index.md',
    page(
      {
        title: 'Charades Generator: Random Words, Timer & Cards',
        description: 'Free charades generator with 1,000+ words for kids, teens, and adults. Draw a random word, start the timer, keep score, play Heads Up, or print cards.',
        kind: 'tool',
        tool: 'charades',
        status: 'ready',
        content: {
          page: 'home',
          h1: 'Charades generator for game night',
          faq_title: 'Charades generator FAQ',
          faq: readJson<Faq>('src/content/home-faq.json'),
          more: [...Object.keys(landing).map(link), rules],
          tool_jsonld: { applicationCategory: 'GameApplication', name: 'Charades word generator' },
        },
      },
      read('src/content/home.md').replace(/%%shot:(\w+)%%/g, (_, k: keyof typeof SHOTS) => shot(k))
    )
  );
  for (const [key, l] of Object.entries(landing))
    out.set(
      `pages/${key}.md`,
      page(
        {
          title: l.title,
          description: l.description,
          kind: 'tool',
          tool: 'charades',
          status: 'ready',
          content: {
            page: key, trail: true, crumb: l.crumb, h1: l.h1, aud: l.aud, theme: l.theme,
            faq_title: `${l.crumb} questions`,
            faq: l.faq,
            more: [{ path: '/', label: 'All charades words' }, ...Object.keys(landing).filter((k) => k !== key).map(link), rules],
            tool_jsonld: 'off',
          },
        },
        read(`src/content/${key}.md`).replace('%%words%%', wordLists(l.list, words)).replace('%%pictures%%', String(words.filter((w) => w.picture).length))
      )
    );
  out.set('pages/about.md', read('src/content/about.md').replaceAll('{{contact}}', `[${contactOf(b)}](mailto:${contactOf(b)})`));
  // 页面请求交给谁处理：本机预览和正式托管只写适用的那一句，和 theme/legal.html 顶部的预览说明用同一个开关
  out.set('pages/privacy.md', read('src/content/privacy.md').replace('%%hosting%%', HOSTING[b.local_only ? 'preview' : 'live']));

  // ---- 工具脚本 ----
  const packed = JSON.stringify(pack(words, core));
  const bank = createHash('sha256').update(packed).digest('hex').slice(0, 8);
  out.set(
    'tools/charades/script.js',
    `/* Generated by build/build.ts from src/words/ and tools/charades/src/; do not edit by hand. */\n${['core.js', 'pdf.js'].map((f) => readFileSync(join(TOOL_SRC, f), 'utf8')).join('\n')}\nvar WORDS = ${packed};\nvar BANK = '${bank}';\n${readFileSync(join(TOOL_SRC, 'app.js'), 'utf8')}`
  );

  // ---- 站点设置 ----
  const count = (t: Theme) => words.filter((w) => w.themes.includes(t)).length;
  const facts = [
    '## Key facts',
    '',
    `- Free charades word generator that runs in the browser. No sign-up, no app, nothing to buy. ${words.length} words and titles.`,
    '- Filters that combine: players (Kids, Teens, Adults, Family), difficulty (Easy, Medium, Hard, Funny), and theme (Movies, Animals, Actions, Disney, Christmas, Halloween, Sports, Jobs).',
    '- No word repeats within a game. When a mix runs out, the page says so and offers to shuffle it.',
    '- Countdown of 30, 60, or 90 seconds with sounds, and a two-team scoreboard with editable team names. Each page saves its own game in the browser on the same device, not on a server.',
    '- Heads Up mode: hold the phone sideways on your forehead, tap with your right hand for a correct guess and with your left hand to pass. On a computer, the right and left arrow keys do the same.',
    '- Picture mode shows a large emoji with each word for children who cannot read yet. It uses only kid-friendly words whose emoji is clear on its own, so movies and Disney are text only.',
    '- Printable cards: a PDF of 24, 48, or 72 cards, 12 per page, on Letter or A4, made in the browser.',
  ].join('\n');
  const full = [
    `# ${b.name}`,
    '',
    '> A free charades generator with a timer, a scoreboard for two teams, a Heads Up mode, and printable cards.',
    '',
    facts,
    '',
    '## Words by theme',
    '',
    ...THEMES.map((t) => `- ${t[0].toUpperCase()}${t.slice(1)}: ${count(t)} words, for example ${words.filter((w) => w.themes[0] === t && w.audiences.includes('kids')).slice(0, 6).map((w) => w.word).join(', ')}.`),
    '',
    '## Rules of charades',
    '',
    '- Two teams. One player acts without speaking or pointing at objects, and their own team guesses before time runs out.',
    '- Each correct guess is one point. Teams take turns, and the highest score wins.',
    '- Common signals: crank a camera for a movie, open palms for a book, tug an ear for "sounds like," and hold up fingers for the number of words.',
    '',
    '## Common questions',
    '',
    ...readJson<Faq>('src/content/home-faq.json').flatMap((f) => [`### ${f.q}`, '', f.a, '']),
  ].join('\n');
  out.set(
    'site.json',
    `${JSON.stringify(
      {
        name: b.name,
        locale: 'en',
        type: '工具站',
        brief:
          '主词：首页 charades generator（次词 charades word generator、charades ideas、charades words）；kids charades、movie charades、christmas charades 由分类页承接。站型：纯前端派对工具（出词、倒计时、双队计分、Heads Up、打印卡片），免费、免登录、零大模型调用，靠广告。设计：体育馆记分牌（橙、湖蓝两块满幅队色夹着中间的词）。站名和域名只在 sites/charades-generator/brand.json。',
        settings: {
          inline_css: 'auto',
          stealth: 'strict',
          src_track: false,
          robots_extra: `${BOTS.map((n) => `User-agent: ${n}`).join('\n')}\nAllow: /`,
          llms_txt_extra: facts,
          llms_full_txt: full,
          data: { contact: contactOf(b), copyright_year: b.copyright_year, ...(b.local_only ? { preview: true } : {}) },
          ...(assets.settings ?? {}),
        },
      },
      null,
      2
    )}\n`
  );
  return out;
}

if (import.meta.main) {
  const files = generate();
  for (const [rel, text] of files) {
    const p = join(SITE, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  console.log(`生成 ${files.size} 个文件：${[...files.keys()].join('、')}`);
}
