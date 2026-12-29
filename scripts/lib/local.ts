// 只在本地 Demo 阶段的站（brand.json 里 local_only: true）：通用的 push / pull 和这个站自己的脚本，都只许对本机引擎动手。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/.test(url.trim());
/** 引擎地址只认到端口为止，不带路径 */
export const isLocalEngine = (url: string) => isLocalUrl(url) && /^https?:\/\/[^/]+\/?$/.test(url.trim());

export function requireLocalEngine(): string {
  const engine = process.env.GEFEISITES_ENGINE?.trim() || '';
  if (!isLocalEngine(engine)) {
    console.error('只许用本机引擎：把环境变量 GEFEISITES_ENGINE 设成 https://localhost:<端口> 再跑。');
    process.exit(2);
  }
  return engine;
}

/** 通用脚本发第一个请求之前调用：站点目录标了 local_only 就要求本机引擎 */
export function guardLocalOnly(dir: string): void {
  const f = join(dir, 'brand.json');
  if (!existsSync(f) || !(JSON.parse(readFileSync(f, 'utf8')) as { local_only?: boolean }).local_only) return;
  console.error(`${dir} 还在本地 Demo 阶段（brand.json 的 local_only）。`);
  requireLocalEngine();
}
