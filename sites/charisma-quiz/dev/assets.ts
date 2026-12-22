// 只写本机引擎（不是本机地址就在第一次写之前退出）。把 assets/ 里的图标、分享图、原型页分享图和首页示例结果卡传到引擎，返回的地址写进 assets/assets.json（build.ts 读它写进 site.json 和页面）。
// 图由 dev/og.ts 生成。换了图、或者在新的本地引擎上建站时跑一次：GEFEISITES_ENGINE=https://localhost:<端口> GEFEISITES_MCP_TOKEN=… node sites/charisma-quiz/dev/assets.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { call } from '../../../scripts/lib/mcp.ts';
import { brand } from '../build/build.ts';
import { loadCore, loadQuiz, sampleAnswers } from '../build/load.ts';
import { requireLocalEngine } from './local-only.ts';

requireLocalEngine();

const dir = join(import.meta.dirname, '..', 'assets');
const { domain } = brand();
const quiz = loadQuiz();
const put = (file: string, note: string) =>
  call<{ url: string; width: number; height: number }>('asset_put', { site: domain, name: file, content_base64: readFileSync(join(dir, file)).toString('base64'), note });

const share = await put('share.png', '默认分享图：What’s your charisma style? + 4 种风格');
await call('brand_set', {
  site: domain,
  icon_svg: readFileSync(join(dir, 'icon.svg'), 'utf8'),
  share_asset: share.url,
  share_alt: 'What’s your charisma style? A free 2-minute quiz with four styles: Warm, Focus, Authority and Spark.',
});
const site = await call<{ site: { settings: Record<string, unknown> } }>('get_site', { site: domain });
const s = site.site.settings;
const types: Record<string, unknown> = {};
for (const k of quiz.styles) {
  const r = quiz.results[k];
  const img = await put(`og-${k}.png`, `${r.title} 原型页的分享图`);
  types[k] = { url: img.url, width: img.width, height: img.height, alt: `${r.title}: ${r.tagline}` };
}
const r = loadCore().score(quiz, sampleAnswers(quiz));
const sample = await put('result-card-sample.png', '首页示例图：浏览器画出的结果卡（Spark 为主、Warm 为辅）');
const out = {
  settings: { icon: s.icon, share_image: s.share_image },
  preview: {
    url: sample.url,
    width: sample.width,
    height: sample.height,
    alt: `Sample charisma quiz result card: ${quiz.results[r.primary].title} with ${/^[AEIOU]/.test(quiz.results[r.secondary].name) ? 'an' : 'a'} ${quiz.results[r.secondary].name} streak, with bars for ${r.order.map((k) => `${quiz.results[k].name} ${r.shares[k]}%`).join(', ')}`,
  },
  types,
};
writeFileSync(join(dir, 'assets.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log('图标、分享图、原型页分享图、示例结果卡已上传，地址写进 assets/assets.json；接着跑 dev/publish-local.ts');
