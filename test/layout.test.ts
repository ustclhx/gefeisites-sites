import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint, pageFile, pagePath, parsePage, serializePage } from '../scripts/lib/layout.ts';

test('页面路径和文件名互相转换', () => {
  for (const [p, f] of [['/', 'index.md'], ['/about', 'about.md'], ['/blog/how-to-play', 'blog/how-to-play.md']]) {
    assert.equal(pageFile(p), f);
    assert.equal(pagePath(f), p);
  }
});

test('页面文件写出再读回不变', () => {
  const meta = { title: 'T', kind: 'page', content: { faq: [{ q: 'a', a: 'b' }] } };
  const body = '# Hi\n\n---\n\ntext\n';
  assert.deepEqual(parsePage(serializePage(meta, body)), { meta, body });
});

test('指纹不受键顺序影响', () => {
  assert.equal(fingerprint({ a: 1, b: { c: 2, d: 3 } }), fingerprint({ b: { d: 3, c: 2 }, a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
});
