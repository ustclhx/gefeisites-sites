// 生成这个站里由数据算出来的文件：site.json、pages/index.md、pages/types/*.md、tools/charisma-quiz/script.js。
// 站名和域名只写在 brand.json（联系邮箱由域名生成：hello@<域名>）：改了它重新跑一遍（node sites/charisma-quiz/build/build.ts）再推送即可；
// 图片里的站名和域名另走 dev/og.ts 重新生成、dev/assets.ts 上传。
// 模板、样式、法务页是手写的，里面用 {{ site.name }} / {{ site.domain }}，不写死。
// 题库、计分、结果文案只写在 tools/charisma-quiz/quiz.json；原型说明页的正文在 src/content/。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { APP_FILE, CARD_FILE, CORE_FILE, loadQuiz, type Style } from './load.ts';

export const SITE = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(SITE, p), 'utf8');
const readJson = <T>(p: string) => JSON.parse(read(p)) as T;

export interface Brand {
  name: string;
  domain: string;
  copyright_year: string;
}
export const brand = (): Brand => readJson<Brand>('brand.json');
/** 联系邮箱：由域名生成，不单独配置 */
export const contactOf = (b: Brand) => `hello@${b.domain}`;

interface Img {
  url: string;
  width: number;
  height: number;
  alt: string;
}
/** dev/assets.ts 上传素材后写的 assets.json：图标、默认分享图（站点设置）、首页预览图、每个原型页的分享图 */
export interface AssetsFile {
  settings?: Record<string, unknown>;
  preview?: Img;
  types?: Partial<Record<Style, Img>>;
}
export function readAssets(): AssetsFile {
  const f = join(SITE, 'assets', 'assets.json');
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as AssetsFile) : {};
}

interface TypeCopy {
  title: string;
  description: string;
  h1: string;
  lede: string;
  faq: { q: string; a: string }[];
}

function page(meta: Record<string, unknown>, body: string): string {
  return `---\n${JSON.stringify(meta, null, 2)}\n---\n${body.trim()}\n`;
}

export const BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'Applebot-Extended', 'Amazonbot', 'CCBot', 'meta-externalagent', 'cohere-ai', 'MistralAI-User'];

export function generate(assets: AssetsFile = readAssets(), b: Brand = brand()): Map<string, string> {
  const quiz = loadQuiz();
  const out = new Map<string, string>();
  const types = readJson<Record<Style, TypeCopy>>('src/content/types.json');
  const card = (k: Style) => ({ key: k, name: quiz.results[k].name, title: quiz.results[k].title, tagline: quiz.results[k].tagline });

  // ---- 首页 ----
  const guide = read('src/content/home-guide.md');
  out.set(
    'pages/index.md',
    page(
      {
        title: 'Charisma quiz: find your charisma style in 2 minutes',
        description: 'Take a free 2-minute charisma quiz, no sign-up needed. Find your charisma style (Warm, Focus, Authority, or Spark), your strengths, and what to watch out for.',
        kind: 'tool',
        tool: 'charisma-quiz',
        status: 'ready',
        content: {
          page: 'home',
          crumb: 'Charisma quiz',
          kicker: 'Free charisma style quiz',
          h1: "The 2-minute charisma quiz: what's your style?",
          lede: 'Pick your gut reaction to 14 everyday moments to see your main charisma style, your 4-part mix, and a few simple habits to sharpen it.',
          styles: quiz.styles.map(card),
          styles_title: 'Explore each charisma style',
          styles_cols: 2,
          faq_title: 'Charisma quiz FAQ',
          faq: readJson<{ q: string; a: string }[]>('src/content/home-faq.json'),
          ...(assets.preview
            ? { preview: { ...assets.preview, caption: 'Example result card showing a main style, a second style, and the full 4-style mix, ready to save or send.' } }
            : {}),
          tool_jsonld: { applicationCategory: 'EntertainmentApplication', name: 'Charisma style quiz' },
        },
      },
      guide
    )
  );

  // ---- 原型说明页 ----
  quiz.styles.forEach((k, i) => {
    const t = types[k];
    if (!t) throw new Error(`src/content/types.json 缺 ${k}`);
    const img = assets.types?.[k];
    out.set(
      `pages/types/${k}.md`,
      page(
        {
          title: t.title,
          description: t.description,
          kind: 'tool',
          tool: 'charisma-quiz',
          status: 'ready',
          content: {
            page: k,
            trail: true,
            crumb: quiz.results[k].title,
            glyph: k,
            kicker: `Charisma style ${i + 1} of ${quiz.styles.length}`,
            h1: t.h1,
            lede: t.lede,
            styles: quiz.styles.filter((s) => s !== k).map(card),
            styles_title: 'The other charisma styles',
            styles_cols: 3,
            faq_title: `${quiz.results[k].title}: common questions`,
            faq: t.faq,
            ...(img ? { image: img.url, image_alt: img.alt } : {}),
            tool_jsonld: 'off',
          },
        },
        read(`src/content/types/${k}.md`)
      )
    );
  });

  // ---- 工具脚本 ----
  out.set(
    'tools/charisma-quiz/script.js',
    `/* Charisma style quiz. Generated by build/build.ts from tools/charisma-quiz/quiz.json, src/core.js, src/card.js and src/app.js; do not edit by hand. */
${readFileSync(CORE_FILE, 'utf8')}
${readFileSync(CARD_FILE, 'utf8')}
var QUIZ = ${JSON.stringify(quiz)};
${readFileSync(APP_FILE, 'utf8')}`
  );

  // ---- 站点设置 ----
  const styleLine = (k: Style) => `- **${quiz.results[k].title}** (/types/${k}): ${quiz.results[k].tagline} ${quiz.results[k].summary.split('. ')[0]}.`;
  const keyFacts = [
    '## Key facts',
    '',
    `- Free charisma style quiz: ${quiz.questions.length} everyday situations, about 2 minutes, no sign-up. Answers are scored in the browser and are not sent to the server.`,
    '- A shared result link carries the result (the ranking of the four styles and their percentages, not the individual answers) after the # in the address (#r= code), which browsers leave out of page requests. The link opens the main style\'s page (/types/<style>), so the server receives that page address and can tell which style page was opened; the full ranking and percentages stay in the browser. Whoever receives the link sees that result. The last result is also saved on the visitor\'s device.',
    `- Four charisma styles: ${quiz.styles.map((k) => quiz.results[k].name).join(', ')}. They are a simplified take on the presence, power, and warmth view of charisma (Warm = warmth, Focus = presence, Authority = power, Spark = energy and ideas).`,
    '- The result shows a main style, a second style, and a percentage mix of all four that adds up to 100%. Ties are broken in a fixed order: Warm, Focus, Authority, Spark.',
    '- Results can be shared as a link or as a result card image (1200×630 PNG) made in the browser.',
    '- Entertainment and self-reflection only: not a psychological assessment or clinical diagnosis, and not medical or mental health advice.',
  ].join('\n');
  const full = [
    `# ${b.name}`,
    '',
    `> A free, two-minute charisma quiz that shows your charisma style (${quiz.styles.map((k) => quiz.results[k].name).join(', ')}), your mix of all four, what to watch out for, and practical habits to try.`,
    '',
    keyFacts,
    '',
    '## The four charisma styles',
    '',
    ...quiz.styles.map(styleLine),
    '',
    '## How scoring works',
    '',
    quiz.scoring,
    '',
    '## Where each style shines',
    '',
    ...quiz.styles.flatMap((k) => [`### ${quiz.results[k].title}`, '', ...quiz.results[k].strengths.map((s) => `- ${s}`), '', 'Try this next:', '', ...quiz.results[k].tips.map((s) => `- ${s}`), '']),
  ].join('\n');
  const a = assets.settings ?? {};
  out.set(
    'site.json',
    `${JSON.stringify(
      {
        name: b.name,
        locale: 'en',
        type: '工具站',
        brief:
          '主词：首页 charisma quiz（次词 charisma style quiz，2026-11 月搜 9,900，比主词还大；types of charisma、authority charisma 由原型页承接）。站型：纯前端测验，14 道情境题在访客浏览器里计分，4 种魅力风格（Warm / Focus / Authority / Spark），免费、免登录、零大模型调用，靠广告。风险：娱乐性自测，全站写明不是心理诊断。设计：杂志人格测验页（丁香纸 + 茄紫 + 紫色胶囊按钮 + 一处珊瑚色），T3 步骤式。站名和域名只在 sites/charisma-quiz/brand.json。',
        settings: {
          inline_css: 'auto',
          stealth: 'strict',
          robots_extra: `${BOTS.map((n) => `User-agent: ${n}`).join('\n')}\nAllow: /`,
          llms_txt_extra: keyFacts,
          llms_full_txt: full,
          data: { contact: contactOf(b), copyright_year: b.copyright_year },
          ...a,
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
