// 生成图片（Chrome 截图）：分享图 assets/share.png（1200×630）、首页示例图 assets/headsup.png（Heads Up 横屏示意）和 assets/cards.png（一页打印卡片）。
// 站名、域名都从 brand.json 读，词从词库取。用法：node sites/charades-generator/dev/og.ts；之后跑 dev/assets.ts 上传。
import { join } from 'node:path';
import { brand, SITE, type Brand } from '../build/build.ts';
import { loadWords } from '../build/load.ts';

const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Barlow:wght@400;600;700&display=swap">';
const INK = '#12181c', A = '#ff8b3d', B = '#2ec4d6';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** 和页面上那个火柴人同一种画法 */
const figure = (h: number) =>
  `<svg viewBox="0 0 200 240" height="${h}" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"><circle cx="100" cy="34" r="22" fill="${INK}" stroke="none"/><path d="M100 66V138M100 72L54 70 18 74M100 72L146 70 182 66M100 138L92 182 88 226M100 138L140 158 172 176"/></svg>`;
const shell = (body: string, css = '') => `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#fff;color:${INK};font-family:Barlow,sans-serif}.h{font-family:Anton,Impact,sans-serif}${css}</style></head><body>${body}</body></html>`;

/** 图片的 HTML（文件名 → 页面）。站名、域名只从传入的 brand 来。 */
export function imagePages(b: Brand): [string, string][] {
  const words = loadWords();
  const pick = ['Penguin on a slippery floor', 'Lion', 'Doing the dishes', 'Snowball fight', 'King Kong', 'Astronaut', 'Belly flop', 'Vampire', 'Eating spaghetti', 'Buzz Lightyear', 'Lifeguard', 'Kangaroo'].map((w) => {
    const e = words.find((x) => x.word === w);
    if (!e) throw new Error(`词库里没有示例词 ${w}`);
    return e;
  });
  const col = (color: string, score: number) => `<div style="background:${color};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:190px;line-height:1">${score}</span></div>`;
  return [
    [
      'share.png',
      shell(`<div style="display:grid;grid-template-columns:230px 1fr 230px;height:630px">${col(A, 7)}<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px">${figure(210)}<div class="h" style="font-size:78px;line-height:1.1;text-align:center">Charades<br>word generator</div><div style="font-weight:700;font-size:34px">${esc(b.domain)}</div></div>${col(B, 5)}</div>`),
    ],
    [
      'headsup.png',
      shell(`<div style="height:630px;background:#d0f1f5;display:flex;align-items:center;justify-content:center"><div style="width:1040px;height:500px;border-radius:64px;background:${INK};padding:20px"><div style="height:460px;border-radius:46px;overflow:hidden;background:#fff;display:grid;grid-template-columns:110px 1fr 110px">
<div style="background:${A};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:40px;writing-mode:vertical-rl;transform:rotate(180deg)">Pass</span></div>
<div style="display:flex;flex-direction:column;align-items:center;justify-content:center"><div class="h" style="font-size:64px;line-height:1">42</div><div class="h" style="font-size:176px;line-height:1.3">Moonwalk</div></div>
<div style="background:${B};display:flex;align-items:center;justify-content:center"><span class="h" style="font-size:40px;writing-mode:vertical-rl">Got it</span></div></div></div></div>`),
    ],
    [
      'cards.png',
      shell(
        `<div style="height:630px;background:#ffe2cd;display:flex;align-items:center;justify-content:center"><div style="background:#fff;width:1080px;height:560px;padding:20px;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(3,1fr)">${pick
          .map((w) => `<div class="c"><span>${w.themes[0][0].toUpperCase()}${w.themes[0].slice(1)}</span>${w.emoji ? `<i>${w.emoji}</i>` : ''}<b>${esc(w.word)}</b><small>${esc(b.name)}</small></div>`)
          .join('')}</div></div>`,
        `.c{outline:2px dashed #8b8b8b;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:10px 14px;text-align:center;font-family:Helvetica,Arial,sans-serif}.c span{font-size:15px;font-weight:700;color:#4c585f}.c i{font-style:normal;font-size:46px;line-height:1.1}.c b{font-size:25px;line-height:1.1}.c small{font-size:13px;color:#4c585f}`
      ),
    ],
  ];
}

if (import.meta.main) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [file, html] of imagePages(brand())) {
    await p.setContent(html, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(SITE, 'assets', file) });
    console.log(`assets/${file}`);
  }
  await browser.close();
}
