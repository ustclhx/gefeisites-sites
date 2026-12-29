// 只写本机引擎（不是本机地址就在第一次写之前退出）。把 assets/ 里的图标、分享图和两张首页示例图传到引擎，返回的地址写进 assets/assets.json（build.ts 读它）。
// 图由 dev/og.ts 生成。换了图、或者在新的本地引擎上建站时跑一次（环境变量同 publish-local.ts）：node sites/charades-generator/dev/assets.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../../../scripts/lib/mcp.ts';
import { brand, SITE } from '../build/build.ts';
import { requireLocalEngine } from './local-only.ts';

requireLocalEngine();
const dir = join(SITE, 'assets');
const { domain } = brand();
const put = (file: string, note: string) =>
  call<{ url: string; width: number; height: number }>('asset_put', { site: domain, name: file, content_base64: readFileSync(join(dir, file)).toString('base64'), note });

const share = await put('share.png', '默认分享图：记分牌 + 火柴人');
await call('brand_set', { site: domain, icon_svg: readFileSync(join(dir, 'icon.svg'), 'utf8'), share_asset: share.url, share_alt: 'Charades word generator with a scoreboard for two teams' });
const { icon, share_image } = (await call<{ site: { settings: Record<string, unknown> } }>('get_site', { site: domain })).site.settings;
const shots: Record<string, unknown> = {};
for (const [k, note] of [['headsup', '首页示例图：Heads Up 横屏'], ['cards', '首页示例图：打印卡片']]) {
  const { url, width, height } = await put(`${k}.png`, note);
  shots[k] = { url, width, height };
}
writeFileSync(join(dir, 'assets.json'), `${JSON.stringify({ settings: { icon, share_image }, shots }, null, 2)}\n`);
console.log('图标、分享图、示例图已上传，地址写进 assets/assets.json；接着跑 dev/publish-local.ts');
