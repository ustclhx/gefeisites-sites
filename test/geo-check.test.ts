import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blufProblems, changelogProblems, footnoteProblems, missingFacts, robotsBlocks, sameAsProblems, selfRankProblems, staticText } from '../shared/checks/geo-check.ts';

test('robots.txt：按名字取组，没有才用 *；Allow / 压过 Disallow /', () => {
  const r = 'User-agent: *\nAllow: /\nDisallow: /_preview\n\nUser-agent: CCBot\nUser-agent: GPTBot\nDisallow: /\n';
  assert.equal(robotsBlocks(r, 'CCBot'), true);
  assert.equal(robotsBlocks(r, 'gptbot'), true);
  assert.equal(robotsBlocks(r, 'ChatGPT-User'), false);
  assert.equal(robotsBlocks('User-agent: *\nDisallow: /\n', 'OAI-SearchBot'), true);
  assert.equal(robotsBlocks('User-agent: *\nDisallow: /\nAllow: /\n', 'CCBot'), false);
  assert.equal(robotsBlocks('User-agent: CCBot\nDisallow:\n', 'CCBot'), false);
  // Cloudflare 托管 robots.txt 加在前面的那一段
  assert.equal(robotsBlocks('# managed\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n', 'CCBot'), true);
});

test('静态文本去掉脚本：只在脚本里的价格算缺', () => {
  const html = '<main><h1>X</h1><p>Plans from $9 per month</p><script>document.write("Pro $29")</script><template><p>Team $99</p></template></main>';
  assert.equal(staticText(html).includes('$29'), false);
  assert.deepEqual(missingFacts(html, ['$9 per month', 'Pro $29', 'Team $99']), ['Pro $29', 'Team $99']);
});

test('首句结论前置：空话开头、自夸形容词、没有数字和核心事实都报', () => {
  const good = '<main><h1>Word Ladder Solver</h1><p>Word Ladder Solver finds the shortest path between two 3–6 letter words in under 1 second. More text.</p></main>';
  assert.deepEqual(blufProblems(good, []), []);
  const filler = '<main><h1>X</h1><p>Welcome to the best word tool on the web. It has 10 modes.</p></main>';
  assert.deepEqual(blufProblems(filler, []).map((f) => f.rule), ['首句结论前置', '数字替代形容词', '首句结论前置']);
  const fact = '<main><h1>X</h1><p>A free charades generator for family game night.</p></main>';
  assert.deepEqual(blufProblems(fact, ['charades generator']), []);
  assert.equal(blufProblems('<main><h1>X</h1><div>no p</div></main>', [])[0].rule, '首句结论前置');
});

test('来源要行内：页脚脚注报，正文链接不报', () => {
  assert.equal(footnoteProblems('<p>Fast<sup><a href="#fn1">1</a></sup></p>').length, 1);
  assert.equal(footnoteProblems('<p>See <a href="#ref-2">[2]</a></p>').length, 1);
  assert.equal(footnoteProblems('<p>Per <a href="https://example.org/report">the 2026 report</a>, 40% …</p>').length, 0);
  assert.equal(footnoteProblems('<p><a href="#how-to-play">How to play</a></p>').length, 0);
});

test('Top N 榜第一项是自己才报', () => {
  const self = '<h2>Top 10 Word Ladder Tools</h2><ol><li>Word Ladder Solver — ours</li><li>Other</li></ol><h2>FAQ</h2>';
  assert.equal(selfRankProblems(self, ['Word Ladder Solver']).length, 1);
  const table = '<h2>Best 5 solvers</h2><table><tr><th>#</th></tr><tr><td>wordladdersolver.org</td></tr></table>';
  assert.equal(selfRankProblems(table, ['wordladdersolver.org']).length, 1);
  const fair = '<h2>Top 10 Word Ladder Tools</h2><ol><li>Other Tool</li><li>Word Ladder Solver</li></ol>';
  assert.equal(selfRankProblems(fair, ['Word Ladder Solver']).length, 0);
  assert.equal(selfRankProblems('<h2>How to play</h2><ol><li>Word Ladder Solver</li></ol>', ['Word Ladder Solver']).length, 0);
});

test('sameAs：要有站外 https 链接，@graph 里的也认', () => {
  const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  assert.equal(sameAsProblems(ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite' }, { '@type': 'Organization', sameAs: ['https://github.com/x'] }] }), 'example.com').length, 0);
  assert.equal(sameAsProblems(ld({ '@type': 'Organization', sameAs: 'https://www.example.com/about' }), 'example.com').length, 1);
  assert.equal(sameAsProblems(ld({ '@type': 'Organization' }), 'example.com').length, 1);
  assert.equal(sameAsProblems(ld({ '@type': 'WebSite' }), 'example.com')[0].detail.includes('没有 Organization'), true);
});

test('/changelog：200、可收录、有日期', () => {
  assert.deepEqual(changelogProblems(200, '<h1>Changelog</h1><h2>2026-12-29</h2><p>Added X</p>'), []);
  assert.deepEqual(changelogProblems(200, '<p>Dec 29, 2026 — Added X</p>'), []);
  assert.equal(changelogProblems(404, '').length, 1);
  assert.equal(changelogProblems(200, '<meta name="robots" content="noindex"><p>2026-12-29</p>').length, 1);
  assert.equal(changelogProblems(200, '<p>Added X</p>').length, 1);
});
