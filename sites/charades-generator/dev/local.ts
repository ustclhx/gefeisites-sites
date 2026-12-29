// 读本地站的检查脚本共用：地址只收本机的；浏览器里页面往外发的请求一律拦下并记成问题（这个站不该请求任何站外地址）。
import type { BrowserContext } from 'playwright';
import { isLocalEngine, isLocalUrl } from '../../../scripts/lib/local.ts';

export function localBase(arg = 'http://localhost:5451'): string {
  if (!isLocalEngine(arg)) {
    console.error(`这个脚本只查本机的 Demo，不访问 ${arg}`);
    process.exit(2);
  }
  return arg.replace(/\/$/, '');
}
/** 不跟跳转：本机地址返回外部跳转时，请求也留在本机 */
export const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { redirect: 'manual', headers });

export async function stayLocal(ctx: BrowserContext, report: (problem: string) => void): Promise<void> {
  await ctx.route((u) => /^https?:$/.test(u.protocol) && !isLocalUrl(u.href), (route) => {
    report(`请求了站外地址 ${route.request().url()}`);
    return route.abort();
  });
}
