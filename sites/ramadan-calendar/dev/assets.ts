// 把 assets/ 里的图标、分享图和打印预览图传到引擎，返回的地址写进 assets/assets.json（build.ts 读它写进 site.json 和首页）。
// 换了图、或者在新的引擎上建站时跑一次：GEFEISITES_ENGINE=… GEFEISITES_MCP_TOKEN=… node sites/ramadan-calendar/dev/assets.ts
// 打印预览图由 dev/print-check.ts 生成（/tmp/ramadan-print/print-preview.png），确认后复制到 assets/。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../../../scripts/lib/mcp.ts';

const dir = join(import.meta.dirname, '..', 'assets');
const { domain } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'brand.json'), 'utf8')) as { domain: string };

await call('brand_set', {
  site: domain,
  icon_svg: readFileSync(join(dir, 'icon.svg'), 'utf8'),
  share_svg: readFileSync(join(dir, 'share.svg'), 'utf8'),
  share_alt: 'Ramadan 2027 Suhoor and Iftar times for your city: a 30-day table you can print or add to your calendar, under a crescent moon.',
});
const site = await call<{ site: { settings: Record<string, unknown> } }>('get_site', { site: domain });
const s = site.site.settings;
const preview = await call<{ url: string; width: number; height: number }>('asset_put', {
  site: domain,
  name: 'ramadan-2027-printable-timetable.png',
  content_base64: readFileSync(join(dir, 'print-preview.png')).toString('base64'),
  note: '首页「打印」一节：纽约 30 天时间表的打印版截图',
});
const out = {
  settings: { icon: s.icon, share_image: s.share_image, ...(s.share_alt ? { share_alt: s.share_alt } : {}) },
  preview: {
    url: preview.url,
    width: preview.width,
    height: preview.height,
    alt: 'Printed Ramadan 2027 timetable for New York: 30 rows with Suhoor ends (Fajr), Iftar (Maghrib), fast length, sunrise, Dhuhr, Asr and Isha',
  },
};
writeFileSync(join(dir, 'assets.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log('图标、分享图、预览图已上传，地址写进 assets/assets.json；接着跑 build 再推送');
