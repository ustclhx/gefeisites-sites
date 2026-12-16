// 打印实测：用 Chrome 按打印样式把城市页存成 A4 和 Letter 的 PDF，数页数；顺带截一张打印版的图（首页「打印」一节的预览图）。
// 用法：node sites/ramadan-calendar/dev/print-check.ts [本地地址，默认 http://localhost:5330] [输出目录，默认 /tmp/ramadan-print]
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://localhost:5330';
const out = process.argv[3] || '/tmp/ramadan-print';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const results: string[] = [];
for (const city of ['new-york', 'london', 'sydney']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${base}/city/${city}`, { waitUntil: 'networkidle' });
  await page.emulateMedia({ media: 'print' });
  for (const format of ['A4', 'Letter'] as const) {
    const file = join(out, `${city}-${format}.pdf`);
    await page.pdf({ path: file, format, printBackground: true, preferCSSPageSize: true });
    const pages = (readFileSync(file, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    results.push(`${city} ${format}: ${pages} 页`);
  }
  if (city === 'new-york') {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.locator('.sheet').screenshot({ path: join(out, 'print-preview.png') });
  }
  await page.close();
}
await browser.close();
console.log(results.join('\n'));
