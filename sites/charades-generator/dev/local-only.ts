// 本地 Demo 的写入脚本（assets.ts、publish-local.ts）只许写本机引擎：在第一次写操作之前调用，不是本机地址就退出。
// 引擎地址读环境变量 GEFEISITES_ENGINE（scripts/lib/mcp.ts 被导入时已经把仓库根目录 .env 读进来了）。

export const isLocalEngine = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(url.trim());

export function requireLocalEngine(): string {
  const engine = process.env.GEFEISITES_ENGINE?.trim() || '';
  if (!isLocalEngine(engine)) {
    console.error('这个脚本只写本机引擎：把环境变量 GEFEISITES_ENGINE 设成 https://localhost:<端口> 再跑。');
    process.exit(2);
  }
  return engine;
}
