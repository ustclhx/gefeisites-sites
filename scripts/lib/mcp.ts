import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isLocalEngine } from './local.ts';

// 仓库根目录的 .env（不提交）：别的仓库按 ../gefeisites-sites 引用这个文件时也读同一份
const givenToken = process.env.GEFEISITES_MCP_TOKEN?.trim(); // 读 .env 之前就有的，才是这次运行明确给的
const envFile = new URL('../../.env', import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** 引擎地址：环境变量 GEFEISITES_ENGINE（或仓库根目录 .env 里的同名一行），不写死在仓库里 */
function engine(): string {
  const e = process.env.GEFEISITES_ENGINE?.trim();
  if (!e) throw new Error('没有引擎地址：设环境变量 GEFEISITES_ENGINE，或在仓库根目录的 .env 里写一行 GEFEISITES_ENGINE=<引擎地址>（.env.example 有样子）');
  return e.replace(/\/+$/, '');
}
const KEYCHAIN_SERVICE = 'gefeisites-mcp-token';

/**
 * MCP 令牌：本机引擎只用这次运行明确给的 GEFEISITES_MCP_TOKEN，不碰 .env 和钥匙串里的正式令牌。
 * 其他引擎：先看环境变量 GEFEISITES_MCP_TOKEN，没有就从 macOS 钥匙串条目 gefeisites-mcp-token 取。不打印、不落盘。
 */
export function token(): string {
  if (isLocalEngine(engine())) {
    if (givenToken) return givenToken;
    throw new Error('本机引擎要在环境变量 GEFEISITES_MCP_TOKEN 里明确给本地令牌，不会去取 .env 或钥匙串里的正式令牌');
  }
  const fromEnv = process.env.GEFEISITES_MCP_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  try {
    const t = execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (t) return t;
  } catch {
    /* 落到下面的报错 */
  }
  throw new Error(`没有 MCP 令牌：设环境变量 GEFEISITES_MCP_TOKEN，或在 macOS 钥匙串里放一条服务名为 ${KEYCHAIN_SERVICE} 的通用密码`);
}

let seq = 0;

/** 调引擎的一个 MCP 工具，返回解析后的结果（JSON 解析不了就返回原文）。工具报错时抛出。 */
export async function call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${engine()}/mcp`, {
    method: 'POST',
    // 本机引擎不跟跳转：回环端口上要是别的服务，请求和令牌也不会被带到外面
    redirect: isLocalEngine(engine()) ? 'error' : 'follow',
    headers: {
      authorization: `Bearer ${token()}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      // Cloudflare 会拦默认的脚本 UA
      'user-agent': 'gefeisites-sites-scripts/1.0',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } }),
  });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const j = (await res.json()) as { error?: { message: string }; result?: { isError?: boolean; content?: { type: string; text: string }[] } };
  if (j.error) throw new Error(`${name}: ${j.error.message}`);
  const text = (j.result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  if (j.result?.isError) throw new Error(`${name}: ${text}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}
