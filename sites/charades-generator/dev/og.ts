// 生成图片（Chrome 截图）：分享图 assets/share.png（1200×630）、首页示例图 assets/headsup.png（Heads Up 横屏示意）和 assets/cards.png（一页打印卡片）。
// 图里不写站名和域名，换名不用重做；打印示例是真 PDF 的截图，页脚印的是 Sample。词从词库取。用法：node sites/charades-generator/dev/og.ts；之后跑 dev/assets.ts 上传。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SITE } from '../build/build.ts';
import { loadWords, THEMES, TOOL_SRC } from '../build/load.ts';

const face = (family: string, weight: number) => `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(SITE, 'assets', 'fonts', `${family.toLowerCase()}-${weight}.woff2`)).toString('base64')})}`;
const FONTS = `<style>${face('Anton', 400)}${face('Barlow', 700)}</style>`;
const INK = '#12181c', A = '#ff8b3d', B = '#2ec4d6';
/** 和页面上那个火柴人同一种画法 */
const figure = (h: number) =>
  `<svg viewBox="0 0 200 240" height="${h}" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"><circle cx="100" cy="34" r="22" fill="${INK}" stroke="none"/><path d="M100 66V138M100 72L54 70 18 74M100 72L146 70 182 66M100 138L92 182 88 226M100 138L140 158 172 176"/></svg>`;
const shell = (body: string, css = '') => `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#fff;color:${INK};font-family:Barlow,sans-serif}.h{font-family:Anton,Impact,sans-serif}${css}</style></head><body>${body}</body></html>`;

/** 打印示例图里露出来的前两排六个词：片名和角色名只有字，其他照词库带图 */
export const sampleCards = () => {
  const words = loadWords();
  return ['Lion', 'Wreck-It Ralph', 'Astronaut', 'Buzz Lightyear', 'Eating pizza', 'Snowball fight'].map((w) => {
    const e = words.find((x) => x.word === w);
    if (!e) throw new Error(`词库里没有示例词 ${w}`);
    const theme = THEMES.find((t) => e.themes.includes(t))!; // 一个词属于几个主题时，和页面印卡片一样取排在前面的
    return { word: e.word, label: theme[0].toUpperCase() + theme.slice(1), image: e.emoji || undefined };
  });
};

/** 图片的 HTML（文件名 → 页面）。sheet = 打印示例页的图（data: 地址） */
export function imagePages(sheet = ''): [string, string][] {
  const col = (color: string, score: number) => `<div style="background:${color};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:190px;line-height:1">${score}</span></div>`;
  return [
    [
      'share.png',
      shell(`<div style="display:grid;grid-template-columns:230px 1fr 230px;height:630px">${col(A, 7)}<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px">${figure(210)}<div class="h" style="font-size:78px;line-height:1.1;text-align:center">Charades<br>word generator</div><div style="font-weight:700;font-size:34px">Timer, scoreboard, and printable cards</div></div>${col(B, 5)}</div>`),
    ],
    [
      'headsup.png',
      shell(`<div style="height:630px;background:#d0f1f5;display:flex;align-items:center;justify-content:center"><div style="width:1040px;height:500px;border-radius:64px;background:${INK};padding:20px"><div style="height:460px;border-radius:46px;overflow:hidden;background:#fff;display:grid;grid-template-columns:110px 1fr 110px">
<div style="background:${B};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:40px;writing-mode:vertical-rl;transform:rotate(180deg)">Got it</span></div>
<div style="display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="h" style="font-size:64px;line-height:1">42</div><div class="h" style="font-size:176px;line-height:1.3">Moonwalk</div></div>
<div style="background:${A};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:40px;writing-mode:vertical-rl">Pass</span></div></div></div></div></div>`),
    ],
    // 裁在第二排下面那条虚线（纸高的一半）以外，六张卡露全，下面留白
    ['cards.png', shell(`<div style="height:630px;background:#ffe2cd;overflow:hidden;padding:30px 0 0 172px"><img src="${sheet}" style="display:block;width:856px"></div>`)],
  ];
}

if (import.meta.main) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  // 用工具自己的 PDF 代码排一页，再用 macOS 自带的 PDFKit 转成图
  const cards = sampleCards();
  const bytes = await p.evaluate(`(async () => {
    ${readFileSync(join(TOOL_SRC, 'pdf.js'), 'utf8')}
    const cards = ${JSON.stringify(cards)}, images = {};
    for (const c of cards) if (c.image) images[c.image] = await CharadesPdf.picture(c.image);
    return [...CharadesPdf.make({ paper: 'letter', site: 'Sample', title: 'Sample', cards, images })];
  })()`) as number[];
  const pdf = join(mkdtempSync(join(tmpdir(), 'charades-og-')), 'sheet.pdf');
  writeFileSync(pdf, Uint8Array.from(bytes));
  execFileSync('osascript', ['-l', 'JavaScript', join(import.meta.dirname, 'pdf-page.js'), pdf, `${pdf}.png`, '2120']);
  for (const [file, html] of imagePages(`data:image/png;base64,${readFileSync(`${pdf}.png`).toString('base64')}`)) {
    await p.setContent(html, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(SITE, 'assets', file) });
    console.log(`assets/${file}`);
  }
  await browser.close();
}
