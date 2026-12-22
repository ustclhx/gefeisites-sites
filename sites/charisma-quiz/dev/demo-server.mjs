// 本地 Demo：起一个本地引擎（wrangler dev --local，只用本机模拟的 D1 / KV / R2），再在 http://localhost:<端口> 上把访客请求转给它。
// 引擎按域名认站、对非 localhost 的 http 请求一律 301 到 https，所以引擎用 https 监听，这里转发时把 Host 换成站点域名（读 brand.json）。
// 用法：node demo-server.mjs --engine <GeFeiSites 工作区> [--port 5378] [--engine-port 8798]
// 停：kill <这个进程的 PID>（会一起停掉它起的引擎）。
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { join } from 'node:path';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const engineDir = arg('engine');
if (!engineDir) {
  console.error('要 --engine <GeFeiSites 工作区目录>');
  process.exit(2);
}
const port = Number(arg('port', '5378'));
const enginePort = Number(arg('engine-port', '8798'));
const { domain } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'brand.json'), 'utf8'));

const engine = spawn(
  join(engineDir, 'node_modules', '.bin', 'wrangler'),
  ['dev', '--local', '--local-protocol', 'https', '--ip', '127.0.0.1', '--port', String(enginePort), '--persist-to', '.wrangler/state'],
  { cwd: engineDir, stdio: 'inherit', detached: true }
);
const stop = () => {
  try {
    process.kill(-engine.pid, 'SIGTERM'); // 引擎和它的子进程在同一个进程组里
  } catch {}
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
engine.on('exit', (c) => {
  console.error(`引擎退出了（${c}）`);
  process.exit(1);
});

const local = `http://localhost:${port}`;
http
  .createServer((req, res) => {
    const up = https.request(
      { host: '127.0.0.1', port: enginePort, path: req.url, method: req.method, headers: { ...req.headers, host: domain }, rejectUnauthorized: false, servername: 'localhost' },
      (r) => {
        const h = { ...r.headers };
        // 引擎给出的绝对跳转地址换回本地地址
        if (h.location) h.location = String(h.location).replace(new RegExp(`^https?://(www\\.)?${domain.replace(/\./g, '\\.')}`), local);
        res.writeHead(r.statusCode || 502, h);
        r.pipe(res);
      }
    );
    up.on('error', (e) => {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`本地引擎还没起来或出错了：${e.message}`);
    });
    req.pipe(up);
  })
  .listen(port, '127.0.0.1', () => console.log(`Demo: ${local}  →  本地引擎 https://127.0.0.1:${enginePort}（Host: ${domain}）`));
