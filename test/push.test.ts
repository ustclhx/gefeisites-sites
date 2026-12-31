// 真的运行 push.ts / push-data.ts，引擎和正式站换成本机的假服务：站内数据没有草稿，确认发布之前一次 data_put 都不许调。
// 假引擎的回包照引擎源码的真实字段写（GeFeiSites src/core：tools.ts get_site / page_get，draftdiff.ts，webtools.ts listTools，store.ts toGame，sitedata.ts putData）。
import { describe, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fingerprint, serializePage } from '../scripts/lib/layout.ts';
import { enginePublishAt, pageUpsertArgs, pushItem } from '../scripts/lib/items.ts';
import { siteLinks } from '../scripts/lib/push.ts';

// 登记了链接字段的站（catalog 的 h）
const DOMAIN = 'nekoarcade.com';
const KEYS = ['data:catalog/en', 'data:catalog/ja'];
const BUILT = Date.parse('2026-12-20T00:00:00Z');
const FUTURE = Date.parse('2099-01-01T00:00:00Z');
type Obj = Record<string, any>;

interface Setup {
  /** 引擎里已有新页面、主题、游戏（草稿都推过了） */
  pushed?: boolean;
  /** 仓库页面的定时 */
  publishAt?: string;
  /** 引擎 page_get 的 published_at（毫秒） */
  publishedAt?: number;
  /** 改引擎某个工具的回包；times 是这个工具第几次被调 */
  reply?: Record<string, (r: any, times: number, args: Obj) => unknown>;
  /** 引擎里的数据被别处改过 / 多出一项 */
  engineData?: Obj;
  /** 数据里新加的链接，默认 /games/new */
  link?: unknown;
  /** 正式站：网址（域名 + 路径）→ 状态码、跳转目标，或 'drop' 断开；没列的是 404 */
  live?: Record<string, number | string>;
  collection?: string;
}

async function setup(t: TestContext, o: Setup = {}) {
  const root = mkdtempSync(join(tmpdir(), 'push-'));
  const dir = join(root, 'sites', DOMAIN);
  const put = (f: string, s: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); };
  const collection = o.collection ?? 'catalog';
  const site = { name: 'Example' };
  const oldData = { value: [{ h: '/' }] };
  const data = { value: [{ h: '/' }, { h: 'https://other.example/games/new' }, { h: 'link' in o ? o.link : '/games/new' }] };
  put('site.json', JSON.stringify(site));
  put('theme/style.css', 'new css');
  put('pages/games/new.md', serializePage({ title: 'New', kind: 'page', status: 'ready', ...(o.publishAt ? { publish_at: o.publishAt } : {}) }, 'new'));
  put('games/games.json', JSON.stringify([{ id: 'g1', title: 'New name' }]));
  for (const k of ['en', 'ja']) put(`data/${collection}/${k}.json`, JSON.stringify(data));
  // en 改过，ja 是新加的
  const base: Record<string, string> = { site: fingerprint(site), 'theme:style.css': fingerprint('old css'), 'game:g1': fingerprint({ id: 'g1', title: 'Old name' }), [`data:${collection}/en`]: fingerprint(oldData) };
  put('.sync.json', JSON.stringify(base));

  const page = {
    id: 'p_1', site_id: 's_1', path: '/games/new', kind: 'page', title: 'New', description: '', template: '', content: {}, body: 'new', game_id: '', tool: '',
    noindex: false, status: 'ready', published_at: o.publishedAt ?? BUILT, created_at: BUILT - 1000, updated_at: BUILT - 1000, content_updated_at: BUILT - 1000,
  };
  const pages = o.pushed ? [page] : [];
  const stored: Obj = { en: oldData, ...o.engineData };
  const tools: Record<string, (a: Obj) => unknown> = {
    get_site: () => ({
      site: { id: 's_1', domain: DOMAIN, ...site, status: 'live', live_version: 3, published_version: 3, settings: {}, updated_at: BUILT },
      theme: [{ path: 'style.css', bytes: 7, updated_at: BUILT - 1000 }],
      pages: pages.map(({ path, kind, title, status, template }) => ({ path, kind, title, status, template })),
      draft_revision: 30,
    }),
    version_diff: () => ({
      from: { version: 3, built_at: new Date(BUILT).toISOString() }, to: { version: 'draft', text: '现在的草稿' }, theme: [],
      pages: { added: [], changed: [], removed: [], counts: { added: 0, changed: 0, removed: 0 } }, settings_changed: false,
    }),
    draft_changes: () => ({ revision: 30, since_revision: 30, since: '线上 v3 发布之后（那时修订号 30）', count: 0, changes: [] }),
    theme_get: () => (o.pushed ? 'new css' : 'old css'),
    page_get: () => page,
    site_tool_list: () => ({ tools: [] }),
    game_list: () => [{ id: 'g1', site_id: 's_1', title: o.pushed ? 'New name' : 'Old name', iframe_url: '', meta: {}, sources: [], created_at: BUILT - 2000, updated_at: BUILT - 1000, used_by: [] }],
    data_get: (a) =>
      a.key ? { collection, key: a.key, ...stored[a.key], release_at: 0, updated_at: BUILT }
      : a.collection ? { collection, keys: Object.keys(stored).map((key) => ({ key, release_at: 0, bytes: 1, updated_at: BUILT })) }
      : { collections: [{ collection, items: 1, bytes: 1, updated_at: BUILT }] },
    data_put: (a) => ({ collection: a.collection, saved: a.items.length }),
    theme_put: () => ({}),
    page_upsert: () => ({}),
    game_upsert: () => ({ id: 'g1' }),
  };
  const live: Record<string, number | string> = { [`${DOMAIN}/`]: 200, [`${DOMAIN}/games/new`]: 200, ...o.live };
  const calls: { name: string; args: Obj }[] = [];
  const visits: string[] = [];
  const server = createServer(async (req, res) => {
    if (req.url!.startsWith('/live/')) {
      const u = req.url!.slice('/live/'.length);
      visits.push(u);
      const r = live[u] ?? 404;
      if (r === 'drop') return void req.socket.destroy();
      res.writeHead(typeof r === 'number' ? r : 301, typeof r === 'number' ? {} : { location: r });
      return void res.end('page');
    }
    let raw = '';
    for await (const c of req) raw += c;
    const { name, arguments: args } = JSON.parse(raw).params;
    calls.push({ name, args });
    let result: unknown;
    try {
      const fn = tools[name];
      if (!fn) throw new Error(`假引擎没有 ${name}`);
      const plain = fn(args);
      const r = o.reply?.[name] ? o.reply[name](plain, calls.filter((c) => c.name === name).length, args) : plain;
      result = { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] };
    } catch (e) {
      result = { isError: true, content: [{ type: 'text', text: String(e) }] };
    }
    res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }); });
  const fake = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // 脚本打开正式站的请求都转到假服务，测试不碰外网
  const preload = join(root, 'preload.mjs');
  writeFileSync(preload, `const real = fetch; globalThis.fetch = (u, o) => { const x = new URL(u); return real(x.origin === '${fake}' ? x : '${fake}/live/' + x.host + x.pathname + x.search, o); };`);
  const env = { ...process.env, GEFEISITES_ENGINE: fake, GEFEISITES_MCP_TOKEN: 'test', NODE_USE_ENV_PROXY: '' };
  const run = (script: string, ...args: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) =>
      execFile(process.execPath, ['--import', pathToFileURL(preload).href, join(import.meta.dirname, '..', 'scripts', script), DOMAIN, ...args], { cwd: root, env }, (e, stdout, stderr) => resolve({ code: e ? Number(e.code) : 0, out: stdout + stderr })));
  const writes = () => calls.filter((c) => /_(put|upsert|delete)$|^update_|^publish$/.test(c.name)).map((c) => c.name);
  const sync = () => JSON.parse(readFileSync(join(dir, '.sync.json'), 'utf8')) as Record<string, string>;
  return { run, calls, writes, visits, sync, base, data };
}

const with_ = (extra: Obj) => (r: Obj) => ({ ...r, ...extra });

describe('推草稿', { concurrency: 4 }, () => {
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
    assert.match(r.out, /站内数据没有草稿，写进去正式站立刻生效，发布成功后再推：\n {2}node scripts\/push-data\.ts nekoarcade\.com/);
  });

  test('只有站内数据改了也不写，照样提醒', async (t) => {
    const s = await setup(t, { pushed: true });
    const r = await s.run('push.ts');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(s.writes(), []);
    assert.deepEqual(s.sync(), s.base);
    assert.match(r.out, /push-data\.ts nekoarcade\.com/);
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

  test('pushItem 不收站内数据：推草稿的代码写不进正式站', async () => {
    await assert.rejects(pushItem(DOMAIN, 'data:catalog/en', { value: 1 }), /没有草稿/);
  });
});

const PENDING = /还有没发布的改动[\s\S]*publish/;
const UNSURE = /确认不了草稿是否都已发布[\s\S]*手动确认：用 list_versions/;
const CLOSED = /访客现在打不开/;
const change = { kind: 'page', path: '/old', op: 'delete', revision: 31, by: 'AI', at: BUILT + 1, at_iso: '' };
const NOTE = '线上 v3 是记修订号这个功能上线之前发布的';
const refused: [string, Setup, RegExp][] = [
  ['仓库里还有没推的草稿改动', { pushed: false }, /没推到草稿[\s\S]*先运行 node scripts\/push\.ts nekoarcade\.com/],
  // 还没发布
  ['站已下线', { reply: { get_site: (r) => ({ ...r, site: { ...r.site, status: 'off', live_version: 0 } }) } }, /不在线上[\s\S]*publish/],
  ['引擎说上次发布后又改过', { reply: { get_site: with_({ unpublished_changes: { last_change_at: '2026-12-31T00:00:00.000Z', hint: '' } }) } }, PENDING],
  ['删了页面没发布', { reply: { get_site: with_({ draft_revision: 31 }), draft_changes: with_({ revision: 31, count: 1, changes: [change] }) } }, /删除 page \/old[\s\S]*publish/],
  ['线上版本回滚过，草稿比线上新', { reply: { version_diff: (r) => ({ ...r, theme: [{ path: 'style.css', change: 'changed' }], pages: { ...r.pages, added: ['/games/new'], counts: { added: 1, changed: 0, removed: 0 } } }) } }, /主题文件 style\.css\n {2}页面新加 1 个：\/games\/new[\s\S]*publish/],
  ['改了站点设置没发布', { reply: { version_diff: with_({ settings_changed: true, settings_keys: ['languages'] }) } }, /站点设置 languages[\s\S]*publish/],
  // 对比仓库之后、确认发布时（第 2 次读）才有的改动
  ['改了在线工具没发布', { reply: { site_tool_list: (r, n) => (n % 2 ? r : { tools: [{ key: 'calc', title: 'Calc', js_bytes: 1, libs: [], pages: [], updated_at: BUILT + 1 }] }) } }, /在线工具 calc[\s\S]*publish/],
  ['改了游戏没发布', { reply: { game_list: (r) => [{ ...r[0], updated_at: BUILT + 1 }] } }, /游戏 New name[\s\S]*publish/],
  ['线上那版没记修订号、又有改动', { reply: { draft_changes: with_({ since_revision: 0, count: 1, changes: [{ ...change, op: 'put', revision: 30 }], note: NOTE }) } }, /又改过\n {2}线上 v3 是记修订号[\s\S]*publish/],
  // 拿不到可靠证据
  ['修订号比线上新，改动列表却是空的（引擎查询失败）', { reply: { get_site: with_({ draft_revision: 31 }), draft_changes: with_({ revision: 31 }) } }, UNSURE],
  ['缺修订号', { reply: { draft_changes: () => ({ count: 0, changes: [] }) } }, UNSURE],
  ['get_site 缺修订号', { reply: { get_site: with_({ draft_revision: undefined }) } }, UNSURE],
  ['两处的修订号不一样', { reply: { get_site: with_({ draft_revision: 29 }) } }, UNSURE],
  ['条数和列表对不上', { reply: { draft_changes: with_({ count: 1 }) } }, UNSURE],
  ['没有改动列表', { reply: { draft_changes: with_({ changes: null }) } }, UNSURE],
  ['版本号是字符串', { reply: { get_site: (r) => ({ ...r, site: { ...r.site, live_version: '3' } }) } }, UNSURE],
  ['unpublished_changes 是 false', { reply: { get_site: with_({ unpublished_changes: false }) } }, UNSURE],
  ['version_diff 读不到线上那版', { reply: { version_diff: () => { throw new Error('version_gone'); } } }, /version_gone[\s\S]*手动确认/],
  ['version_diff 比的不是线上那版', { reply: { version_diff: with_({ from: { version: 2, built_at: new Date(BUILT).toISOString() } }) } }, UNSURE],
  ['游戏没有修改时间', { reply: { game_list: (r) => [{ ...r[0], updated_at: undefined }] } }, UNSURE],
  // 链接访客打不开
  ['定时没到：仓库和引擎是同一个时间', { publishAt: '2099-01-01T08:00:00+08:00', publishedAt: FUTURE, live: { [`${DOMAIN}/games/new`]: 404 } }, CLOSED],
  ['首页打不开', { live: { [`${DOMAIN}/`]: 404 } }, CLOSED],
  ['链到已经删掉的页面', { link: '/deleted' }, /https:\/\/nekoarcade\.com\/deleted（返回 404）/],
  ['写全网址的本站链接也查', { link: 'https://www.nekoarcade.com/deleted' }, /www\.nekoarcade\.com\/deleted（返回 404）/],
  ['跳到别的网站', { live: { [`${DOMAIN}/games/new`]: 'https://other.example/games/new', 'other.example/games/new': 200 } }, /跳到了别的网站 other\.example/],
  ['来回跳', { live: { [`${DOMAIN}/games/new`]: '/games/new' } }, /跳转次数太多/],
  ['跳到打不开的页面', { live: { [`${DOMAIN}/games/new`]: '/gone' } }, /games\/new（返回 404）/],
  ['网络断开', { live: { [`${DOMAIN}/games/new`]: 'drop' } }, /games\/new（没连上/],
  ['相对路径（访客端不认）', { link: 'games/new' }, /点不开的链接写法[\s\S]*第 3 行的 h："games\/new"/],
  ['缺链接字段', { link: undefined }, /点不开的链接写法/],
  // 检查期间线上变了
  ['查链接时又发布了一版', { reply: { get_site: (r, n) => ({ ...r, site: { ...r.site, live_version: 3 + ((n + 1) % 3 === 1 ? 1 : 0) } }), version_diff: (r, _n, a) => ({ ...r, from: { ...r.from, version: a.from } }) } }, /又发布了一版/],
  ['查链接时又有人改了草稿', { reply: { game_list: (r, n) => (n % 3 === 0 ? [{ ...r[0], updated_at: BUILT + 1 }] : r) } }, PENDING],
];
describe('发布后推数据：拒绝，一项不写', { concurrency: 4 }, () => {
  for (const [name, o, msg] of refused)
    test(name, async (t) => {
      const s = await setup(t, { pushed: true, ...o });
      for (const args of [[], ['--dry-run']]) {
        const r = await s.run('push-data.ts', ...args);
        assert.equal(r.code, 1, r.out);
        assert.match(r.out, msg);
      }
      assert.deepEqual(s.writes(), []);
      assert.deepEqual(s.sync(), s.base);
    });

  test('定时没到、仓库没写定时：先停下让人拉回来', async (t) => {
    const s = await setup(t, { pushed: true, publishedAt: FUTURE });
    const r = await s.run('push-data.ts');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /page:\/games\/new\n[\s\S]*pull\.ts/);
    assert.deepEqual(s.writes(), []);
  });
});

describe('发布后推数据：放行', { concurrency: 4 }, () => {
  test('已发布时只推站内数据并记基线；外站链接不查，写之前再确认一次', async (t) => {
    const s = await setup(t, { pushed: true });
    const dry = await s.run('push-data.ts', '--dry-run');
    assert.equal(dry.code, 0, dry.out);
    assert.deepEqual(s.writes(), []);
    s.visits.length = s.calls.length = 0;
    const r = await s.run('push-data.ts');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(s.visits.sort(), [`${DOMAIN}/`, `${DOMAIN}/games/new`]);
    assert.deepEqual(s.writes(), ['data_put', 'data_put']);
    const names = s.calls.map((c) => c.name);
    assert.equal(names.filter((n) => n === 'version_diff').length, 2);
    assert.ok(names.lastIndexOf('version_diff') < names.indexOf('data_put'));
    assert.deepEqual(s.calls.filter((c) => c.name === 'data_put').map((c) => c.args), ['en', 'ja'].map((key) => ({ site: DOMAIN, collection: 'catalog', items: [{ key, value: s.data.value }] })));
    assert.deepEqual(s.sync(), { ...s.base, 'data:catalog/en': fingerprint(s.data), 'data:catalog/ja': fingerprint(s.data) });
  });

  const allowed: [string, Setup][] = [
    ['定时到点了：仓库的写法和引擎的毫秒是同一个时间，不算冲突', { publishAt: '2026-12-20T08:00:00+08:00', publishedAt: BUILT }],
    ['线上那版没记修订号、之后也没有改动', { reply: { get_site: with_({ draft_revision: 0 }), draft_changes: with_({ revision: 0, since_revision: 0, note: NOTE }) } }],
    ['修订号从 0 起、没有改动', { reply: { get_site: with_({ draft_revision: 0 }), draft_changes: with_({ revision: 0, since_revision: 0 }) } }],
    ['站内跳转后打得开', { live: { [`${DOMAIN}/games/new`]: `https://www.${DOMAIN}/games/new/`, [`www.${DOMAIN}/games/new/`]: 200 } }],
  ];
  for (const [name, o] of allowed)
    test(name, async (t) => {
      const s = await setup(t, { pushed: true, ...o });
      const r = await s.run('push-data.ts');
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(s.writes(), ['data_put', 'data_put']);
    });

  test('没登记链接字段的集合：不查链接，写明', async (t) => {
    const s = await setup(t, { pushed: true, collection: 'words', link: '/deleted' });
    const r = await s.run('push-data.ts');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /没登记链接字段，没查链接：data:words\/en、data:words\/ja/);
    assert.deepEqual(s.visits, []);
  });
});

describe('发布后推数据：没确认保存的不记进基线', { concurrency: 4 }, () => {
  const second: [string, (r: Obj) => unknown][] = [
    ['引擎报错', () => { throw new Error('boom'); }],
    ['saved 是 0', with_({ saved: 0 })],
    ['集合不对', with_({ collection: 'other' })],
    ['空回包', () => ({})],
  ];
  for (const [name, reply] of second)
    test(name, async (t) => {
      const s = await setup(t, { pushed: true, reply: { data_put: (r, n) => (n === 2 ? reply(r) : r) } });
      const r = await s.run('push-data.ts');
      assert.notEqual(r.code, 0);
      assert.deepEqual(s.sync(), { ...s.base, 'data:catalog/en': fingerprint(s.data) });
    });
});

describe('站内数据冲突：停下让人先拉', { concurrency: 4 }, () => {
  for (const script of ['push.ts', 'push-data.ts'])
    for (const [name, engineData, key] of [
      ['两边都改了', { en: { value: 'seo' } }, 'data:catalog/en'],
      ['引擎里多出来的', { extra: { value: 1 } }, 'data:catalog/extra'],
    ] as const)
      test(`${script}：${name}`, async (t) => {
        const s = await setup(t, { pushed: true, engineData });
        const r = await s.run(script);
        assert.equal(r.code, 1, r.out);
        assert.ok(r.out.includes(key));
        assert.match(r.out, /pull\.ts nekoarcade\.com/);
        assert.deepEqual(s.writes(), []);
      });
});

test('定时时间：认得出同一时间的不同写法；引擎自动记的首次发布时间不算定时', () => {
  const now = BUILT;
  assert.deepEqual(enginePublishAt(FUTURE, '2099-01-01T08:00:00+08:00', now), { publish_at: '2099-01-01T08:00:00+08:00' });
  assert.deepEqual(enginePublishAt(FUTURE, undefined, now), { publish_at: '2099-01-01T00:00:00.000Z' });
  assert.deepEqual(enginePublishAt(FUTURE, '2098-01-01', now), { publish_at: '2099-01-01T00:00:00.000Z' });
  assert.deepEqual(enginePublishAt(BUILT - 5, undefined, now), {});
  assert.deepEqual(enginePublishAt(BUILT - 5, 'now', now), { publish_at: 'now' });
  assert.deepEqual(enginePublishAt(0, undefined, now), {});
  // 仓库去掉定时后要真的取消，page_upsert 不传就保持原样
  assert.equal(pageUpsertArgs('x.com', '/a', { meta: {}, body: '' }).publish_at, 'now');
  assert.equal(pageUpsertArgs('x.com', '/a', { meta: { publish_at: '2099-01-01' }, body: '' }).publish_at, '2099-01-01');
});

test('只按登记的字段取链接，别的字段里像网址的文字不管', () => {
  assert.deepEqual(siteLinks(DOMAIN, 'data:catalog/en', { value: [{ h: '/a?x=1#top', c: '/_a/x.png' }] }), { urls: ['https://nekoarcade.com/a?x=1'], bad: [] });
  assert.equal(siteLinks('wordladdersolver.org', 'data:words/len3', { value: ['/a'] }), null);
});
