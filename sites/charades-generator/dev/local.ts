// 读本地站的检查脚本共用：地址只收本机的；浏览器只连得到本机，页面往外发的请求记成问题（这个站不该请求任何站外地址）。
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser, type BrowserContext } from 'playwright';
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

const DIRECT = ['<-loopback>', 'localhost', '127.0.0.1', '[::1]'].join(';');
/**
 * 只连得到本机的 Chrome：只有 isLocalUrl 认的三个主机直连，其他地址都走一个什么都不转发的代理。
 * Chrome 默认还让链路本地地址（169.254.*、fe80::）和 *.localhost 绕过代理，<-loopback> 去掉这些例外。规则后写的优先，所以它放最前面。
 * 不用 context.route 拦：它看不到重定向之后的请求，本机地址返回站外跳转时会漏出去。
 */
export async function localChrome(args: string[] = []): Promise<Browser> {
  const wall = http.createServer((req) => req.destroy()).on('connect', (_, socket) => socket.destroy());
  await new Promise<void>((r) => wall.listen(0, '127.0.0.1', r));
  wall.unref();
  return chromium.launch({ channel: 'chrome', args: [`--proxy-server=http://127.0.0.1:${(wall.address() as AddressInfo).port}`, `--proxy-bypass-list=${DIRECT}`, ...args] });
}
/** 把页面想发的站外请求（包括跳转过去的）记成问题；拦住它们的是 localChrome */
export function stayLocal(ctx: BrowserContext, report: (problem: string) => void): void {
  ctx.on('request', (r) => { if (/^https?:/.test(r.url()) && !isLocalUrl(r.url())) report(`请求了站外地址 ${r.url()}`); });
}
