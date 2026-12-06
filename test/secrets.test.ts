import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets } from '../scripts/check-secrets.ts';

// 拼出来的假令牌，避免这个测试文件自己被检查拦下
const fake = (prefix: string) => prefix + 'x'.repeat(24);

test('拦下引擎和查词令牌', () => {
  assert.equal(findSecrets('a.ts', `const t = "${fake('gfs' + '_')}"`).length, 1);
  assert.equal(findSecrets('a.md', fake('wc' + '_mcp_')).length, 1);
});

test('拦下 .env 文件，放过 .env.example', () => {
  assert.equal(findSecrets('.env', '').length, 1);
  assert.equal(findSecrets('sites/x/.env.local', '').length, 1);
  assert.equal(findSecrets('.env.example', 'GEFEISITES_MCP_TOKEN=').length, 0);
});

test('普通代码不误报', () => {
  assert.deepEqual(findSecrets('a.ts', "const token = process.env.GEFEISITES_MCP_TOKEN;"), []);
});
