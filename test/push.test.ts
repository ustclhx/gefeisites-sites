// 真的运行 push.ts / push-data.ts，引擎换成本机的假 MCP 服务：站内数据没有草稿，发布前一次 data_put 都不许调。
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fingerprint, serializePage } from '../scripts/lib/layout.ts';
import { pushItem } from '../scripts/lib/items.ts';

const DOMAIN = 'example.com';
const KEYS = ['data:catalog/en', 'data:catalog/ja'];
type Args = Record<string, any>;
interface Page { title: string; status: string; body: string; publish_at?: string }
const newPage: Page = { title: 'New', status: 'ready', body: 'new' };

interface Setup {
  /** 引擎里已有新页面、主题、游戏（草稿都推过了） */
  pushed?: boolean;
  page?: Partial<Page>;
  live?: boolean;
  unpublished?: boolean;
  changes?: unknown;
  /** 引擎里的数据被别处改过 / 多出一项 */
  engineData?: Record<string, unknown>;
  /** 第几次 data_put 报错 */
  failDataPut?: number;
}

async function setup(t: TestContext, o: Setup = {}) {
  const root = mkdtempSync(join(tmpdir(), 'push-'));
  const dir = join(root, 'sites', DOMAIN);
  const put = (f: string, s: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); };
  const page = { ...newPage, ...o.page };
  const { body, ...meta } = page;
  const site = { name: 'Example' };
  const oldData = { value: [{ h: '/' }] };
  const data = { value: [{ h: '/' }, { h: '/games/new' }] };
  put('site.json', JSON.stringify(site));
  put('theme/style.css', 'new css');
  put('pages/games/new.md', serializePage(meta, body));
  put('games/games.json', JSON.stringify([{ id: 'g1', title: 'New name' }]));
  for (const k of ['en', 'ja']) put(`data/catalog/${k}.json`, JSON.stringify(data));
  // en 改过，ja 是新加的
  const base: Record<string, string> = { site: fingerprint(site), 'theme:style.css': fingerprint('old css'), 'game:g1': fingerprint({ id: 'g1', title: 'Old name' }), 'data:catalog/en': fingerprint(oldData) };
  put('.sync.json', JSON.stringify(base));

  const theme = o.pushed ? 'new css' : 'old css';
  const pages: Record<string, Page> = o.pushed ? { '/games/new': page } : {};
  const stored: Record<string, unknown> = { en: oldData, ...o.engineData };
  const calls: { name: string; args: Args }[] = [];
  let dataPuts = 0;
  const tools: Record<string, (a: Args) => unknown> = {
    get_site: () => ({
      site: { ...site, status: o.live === false ? 'draft' : 'live', live_version: o.live === false ? 0 : 3 },
      theme: [{ path: 'style.css' }],
      pages: Object.keys(pages).map((path) => ({ path })),
      ...(o.unpublished ? { unpublished_changes: { last_change_at: '2026-12-31T00:00:00.000Z' } } : {}),
    }),
    draft_changes: () => ({ changes: o.changes === undefined ? [] : o.changes }),
    theme_get: () => theme,
    page_get: (a) => pages[a.path],
    site_tool_list: () => [],
    game_list: () => [{ id: 'g1', title: o.pushed ? 'New name' : 'Old name' }],
    data_get: (a) => (a.key ? stored[a.key] : a.collection ? { keys: Object.keys(stored).map((key) => ({ key })) } : { collections: [{ collection: 'catalog' }] }),
    data_put: () => { if (++dataPuts === o.failDataPut) throw new Error('boom'); return {}; },
    theme_put: () => ({}),
    page_upsert: () => ({}),
    game_upsert: () => ({ id: 'g1' }),
  };
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const { name, arguments: args } = JSON.parse(raw).params;
    calls.push({ name, args });
    let result: unknown;
    try {
      const fn = tools[name];
      if (!fn) throw new Error(`假引擎没有 ${name}`);
      const r = fn(args);
      result = { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] };
    } catch (e) {
      result = { isError: true, content: [{ type: 'text', text: String(e) }] };
    }
    res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }); });
  const env = { ...process.env, GEFEISITES_ENGINE: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GEFEISITES_MCP_TOKEN: 'test' };
  const run = (script: string, ...args: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) =>
      execFile(process.execPath, [join(import.meta.dirname, '..', 'scripts', script), DOMAIN, ...args], { cwd: root, env }, (e, stdout, stderr) => resolve({ code: e ? Number(e.code) : 0, out: stdout + stderr })));
  const writes = () => calls.filter((c) => /_(put|upsert|delete)$|^update_|^publish$/.test(c.name)).map((c) => c.name);
  const sync = () => JSON.parse(readFileSync(join(dir, '.sync.json'), 'utf8')) as Record<string, string>;
  return { run, calls, writes, sync, base, data };
}

test('默认推送：站内数据一项不写、不进基线，其余照常推，并给出发布后的命令', async (t) => {
  const s = await setup(t);
  const r = await s.run('push.ts');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(s.writes(), ['game_upsert', 'theme_put', 'page_upsert']);
  const b = s.sync();
  assert.equal(b['data:catalog/en'], s.base['data:catalog/en'], '没推的保持上次的指纹');
  assert.ok(!('data:catalog/ja' in b));
  assert.equal(b['theme:style.css'], fingerprint('new css'));
  assert.ok(b['page:/games/new']);
  for (const k of KEYS) assert.ok(r.out.includes(k));
  assert.match(r.out, /站内数据没有草稿，写进去正式站立刻生效，发布成功后再推：\n {2}node scripts\/push-data\.ts example\.com/);
});

test('默认推送：只有站内数据改了也不写，照样提醒', async (t) => {
  const s = await setup(t, { pushed: true });
  const r = await s.run('push.ts');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(s.writes(), []);
  assert.deepEqual(s.sync(), s.base);
  assert.match(r.out, /push-data\.ts example\.com/);
});

test('--dry-run：站内数据单独列出，不混在会推的里面，什么都不写', async (t) => {
  const s = await setup(t);
  const r = await s.run('push.ts', '--dry-run');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(s.writes(), []);
  assert.deepEqual(s.sync(), s.base);
  assert.match(r.out, /会推：page:\/games\/new/);
  assert.doesNotMatch(r.out, /会推：data:/);
  assert.match(r.out, /站内数据有 2 项改动，推草稿时不会推：\n {2}data:catalog\/en\n {2}data:catalog\/ja/);
});

const refused: [string, Setup, RegExp][] = [
  ['仓库里还有没推的草稿改动', {}, /没推到草稿[\s\S]*先运行 node scripts\/push\.ts example\.com/],
  ['引擎说上次发布后又改过', { pushed: true, unpublished: true }, /没发布的改动[\s\S]*publish/],
  ['删了页面没发布（unpublished_changes 看不出来）', { pushed: true, changes: [{ kind: 'page', path: '/old', op: 'delete' }] }, /删除还没发布：page \/old[\s\S]*publish/],
  ['站不在线上', { pushed: true, live: false }, /不在线上[\s\S]*publish/],
  ['确认不了（返回里没有 changes）', { pushed: true, changes: null }, /确认不了/],
  ['链到的页面还是草稿', { pushed: true, page: { status: 'draft' } }, /打不开[\s\S]*\/games\/new/],
];
for (const [name, o, msg] of refused)
  test(`发布后推数据：${name}，拒绝且不写`, async (t) => {
    const s = await setup(t, o);
    for (const args of [[], ['--dry-run']]) {
      const r = await s.run('push-data.ts', ...args);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, msg);
    }
    assert.deepEqual(s.writes(), []);
    assert.deepEqual(s.sync(), s.base);
  });

test('发布后推数据：已发布时只推站内数据并记基线', async (t) => {
  const s = await setup(t, { pushed: true });
  const dry = await s.run('push-data.ts', '--dry-run');
  assert.equal(dry.code, 0, dry.out);
  assert.deepEqual(s.writes(), []);
  const r = await s.run('push-data.ts');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(s.writes(), ['data_put', 'data_put']);
  assert.deepEqual(s.calls.filter((c) => c.name === 'data_put').map((c) => c.args), ['en', 'ja'].map((key) => ({ site: DOMAIN, collection: 'catalog', items: [{ key, value: s.data.value }] })));
  assert.deepEqual(s.sync(), { ...s.base, 'data:catalog/en': fingerprint(s.data), 'data:catalog/ja': fingerprint(s.data) });
});

test('发布后推数据：中途出错，没推成的不记进基线', async (t) => {
  const s = await setup(t, { pushed: true, failDataPut: 2 });
  const r = await s.run('push-data.ts');
  assert.notEqual(r.code, 0);
  assert.deepEqual(s.sync(), { ...s.base, 'data:catalog/en': fingerprint(s.data) });
});

for (const script of ['push.ts', 'push-data.ts'])
  for (const [name, engineData, key] of [
    ['两边都改了', { en: { value: 'seo' } }, 'data:catalog/en'],
    ['引擎里多出来的', { extra: { value: 1 } }, 'data:catalog/extra'],
  ] as const)
    test(`${script}：站内数据${name}，停下让人先拉`, async (t) => {
      const s = await setup(t, { pushed: true, engineData });
      const r = await s.run(script);
      assert.equal(r.code, 1, r.out);
      assert.ok(r.out.includes(key));
      assert.match(r.out, /pull\.ts example\.com/);
      assert.deepEqual(s.writes(), []);
    });

test('pushItem 不收站内数据：推草稿的代码写不进正式站', async () => {
  await assert.rejects(pushItem(DOMAIN, 'data:catalog/en', { value: 1 }), /没有草稿/);
});

test('链到定时未到的页面算打不开；到点了、外站同名路径不算', async () => {
  const { closedPages } = await import('../scripts/lib/push.ts');
  const at = '2027-01-02T00:00:00Z';
  const pages = new Map([['page:/a', { meta: { status: 'ready', publish_at: at }, body: '' }]]);
  const check = (h: string, now: string) => closedPages(DOMAIN, { engine: pages, local: new Map<string, unknown>([...pages, ['data:c/k', { value: { h } }]]), data: ['data:c/k'] }, Date.parse(now));
  assert.deepEqual(check('/a?x=1', '2027-01-01T00:00:00Z'), ['/a']);
  assert.deepEqual(check('https://example.com/a/', '2027-01-01T00:00:00Z'), ['/a']);
  assert.deepEqual(check('https://other.com/a', '2027-01-01T00:00:00Z'), []);
  assert.deepEqual(check('/a', '2027-01-03T00:00:00Z'), []);
});
