// 合并前检查：仓库里不许有令牌、不许有 .env 文件。node scripts/check-secrets.ts
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** 已知的令牌前缀：引擎 MCP（gfs_）、seo.web.cafe（wc_mcp_）、PVUV、Cloudflare 这类长串 */
export const SECRET_PATTERNS: [string, RegExp][] = [
  ['GeFeiSites MCP 令牌', /gfs_[A-Za-z0-9_-]{16,}/],
  ['seo.web.cafe 令牌', /wc_mcp_[A-Za-z0-9_-]{8,}/],
  ['带令牌的地址', /[?&](token|key|secret)=[A-Za-z0-9_-]{16,}/i],
  ['Bearer 令牌', /Bearer\s+[A-Za-z0-9_.-]{20,}/],
];

export function findSecrets(file: string, text: string): string[] {
  const out: string[] = [];
  if (/(^|\/)\.env(\..*)?$/.test(file) && !file.endsWith('.env.example')) out.push(`${file}：.env 文件不能进仓库（令牌放钥匙串或环境变量）`);
  text.split('\n').forEach((line, i) => {
    for (const [name, re] of SECRET_PATTERNS) if (re.test(line)) out.push(`${file}:${i + 1}：像是${name}，令牌不能进仓库，删掉后改从钥匙串或环境变量读`);
  });
  return out;
}

if (import.meta.main) {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const problems = files.flatMap((f) => {
    if (f.startsWith('test/fixtures/')) return [];
    let text = '';
    try {
      text = readFileSync(f, 'utf8');
    } catch {
      return [];
    }
    return findSecrets(f, text);
  });
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`没有发现令牌（查了 ${files.length} 个文件）`);
}
