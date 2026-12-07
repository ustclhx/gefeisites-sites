import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from '../scripts/lib/layout.ts';
import { plan } from '../scripts/lib/sync.ts';

test('引擎没被动过：推仓库的改动', () => {
  const base = { 'theme:style.css': fingerprint('old') };
  const p = plan(new Map([['theme:style.css', 'new']]), new Map([['theme:style.css', 'old']]), base);
  assert.deepEqual(p, { push: ['theme:style.css'], conflicts: [], engineOnly: [], remove: [] });
});

test('引擎被别处改过：算冲突，不推', () => {
  const base = { 'page:/': fingerprint('v1') };
  const p = plan(new Map([['page:/', 'mine']]), new Map([['page:/', 'seo-agent']]), base);
  assert.deepEqual(p.conflicts, ['page:/']);
  assert.deepEqual(p.push, []);
});

test('引擎里新增的条目要先拉回', () => {
  const p = plan(new Map(), new Map([['page:/new', 'x']]), {});
  assert.deepEqual(p.engineOnly, ['page:/new']);
});

test('一样的不推，仓库新建的推', () => {
  const p = plan(new Map([['a', 1], ['b', 2]]), new Map([['a', 1]]), {});
  assert.deepEqual(p.push, ['b']);
});

import { pullPlan } from '../scripts/lib/sync.ts';
import { pick } from '../scripts/lib/layout.ts';

test('拉取：仓库里没推的修改不被引擎旧内容覆盖', () => {
  const base = { 'page:/': fingerprint('v1') };
  const r = pullPlan(new Map([['page:/', 'my edit']]), new Map([['page:/', 'v1']]), base);
  assert.deepEqual(r, { take: [], both: [] });
});

test('拉取：引擎改了、仓库没动，拉回来', () => {
  const base = { site: fingerprint('a') };
  const r = pullPlan(new Map([['site', 'a']]), new Map([['site', 'b']]), base);
  assert.deepEqual(r.take, ['site']);
  assert.equal(base.site, fingerprint('b'));
});

test('拉取：两边都改了，不覆盖、列出来', () => {
  const r = pullPlan(new Map([['page:/', 'mine']]), new Map([['page:/', 'theirs']]), { 'page:/': fingerprint('v1') });
  assert.deepEqual(r.both, ['page:/']);
});

test('引擎补的默认值（空串、false、空对象）和没写一样', () => {
  assert.equal(fingerprint(pick({ title: 'T', template: '', noindex: false, content: {} }, ['title', 'template', 'noindex', 'content'])), fingerprint({ title: 'T' }));
});

test('仓库里删掉、引擎没被动过的主题文件和游戏：推送时删掉；被动过的或页面：当成引擎里的新东西', () => {
  const engine = new Map<string, unknown>([['theme:old.html', 'x'], ['game:g1', { t: 1 }], ['page:/old', 'p'], ['theme:edited.html', 'seo']]);
  const base = { 'theme:old.html': fingerprint('x'), 'game:g1': fingerprint({ t: 1 }), 'page:/old': fingerprint('p'), 'theme:edited.html': fingerprint('mine') };
  const p = plan(new Map(), engine, base);
  assert.deepEqual(p.remove.sort(), ['game:g1', 'theme:old.html']);
  assert.deepEqual(p.engineOnly.sort(), ['page:/old', 'theme:edited.html']);
});

test('引擎自己管的站点设置（访问统计）不参与比较', async () => {
  const { withoutEngineManaged } = await import('../scripts/lib/items.ts');
  assert.deepEqual(withoutEngineManaged({ name: 'x', settings: { comments: 'open', pvuv_site: 'abc', pvuv_ingest_token: '（已配置）' } }), { name: 'x', settings: { comments: 'open' } });
  assert.deepEqual(withoutEngineManaged({ name: 'x' }), { name: 'x' });
});

test('推页面时 noindex 总是显式传（false 也传），game_id 没写时传空串', async () => {
  const { pageUpsertArgs } = await import('../scripts/lib/items.ts');
  const { pick, PAGE_FIELDS } = await import('../scripts/lib/layout.ts');
  // 仓库页面写着 noindex: false，pick 会丢掉它；推的时候必须补回 false，否则引擎保持原来的 true
  const meta = pick({ title: 't', noindex: false }, PAGE_FIELDS);
  const a = pageUpsertArgs('x.com', '/a', { meta, body: 'b' });
  assert.equal(a.noindex, false);
  assert.equal(a.game_id, '');
  assert.equal(pageUpsertArgs('x.com', '/a', { meta: { noindex: true }, body: '' }).noindex, true);
});
