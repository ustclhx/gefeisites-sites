import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blufProblems,
  changelogProblems,
  configProblems,
  firstParagraph,
  firstSentence,
  footnoteProblems,
  missingFacts,
  robotsAllows,
  runGeoCheck,
  sameAsProblems,
  selfRankProblems,
  staticText,
  type GeoConfig,
} from '../shared/checks/geo-check.ts';

test('robots.txt：按名字取组、同名合并，没有才用 *', () => {
  const r = 'User-agent: *\nAllow: /\nDisallow: /_preview\n\nUser-agent: CCBot\nUser-agent: GPTBot\nDisallow: /\n';
  assert.equal(robotsAllows(r, 'CCBot', '/'), false);
  assert.equal(robotsAllows(r, 'gptbot', '/'), false);
  assert.equal(robotsAllows(r, 'ChatGPT-User', '/'), true);
  assert.equal(robotsAllows(r, 'ChatGPT-User', '/_preview/x'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /\n', 'OAI-SearchBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow:\n', 'CCBot', '/'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /\nUser-agent: ccbot\nAllow: /\n', 'CCBot', '/'), true);
  // Cloudflare 托管 robots.txt 加在前面的那一段
  assert.equal(robotsAllows('# managed\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n', 'CCBot', '/'), false);
});

test('robots.txt：最长匹配决定，一样长 Allow 赢；* 和 $ 通配', () => {
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /$\n', 'CCBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /$\n', 'CCBot', '/pricing'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /\nAllow: /$\n', 'CCBot', '/'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /\nAllow: /$\n', 'CCBot', '/pricing'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /\nAllow: /\n', 'CCBot', '/'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /*.php$\n', 'CCBot', '/a/b.php'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /pricing\n', 'CCBot', '/pricing?plan=pro'), false);
});

test('robots.txt：Sitemap 不拆组，CR / CRLF 换行都认', () => {
  assert.equal(robotsAllows('User-agent: CCBot\nSitemap: https://example.com/sitemap.xml\nUser-agent: GPTBot\nDisallow: /\n', 'CCBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\rDisallow: /\r', 'CCBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\r\nDisallow: /\r\n', 'CCBot', '/'), false);
});

test('静态文本：脚本、模板、隐藏内容、<title> 不算；行内相邻文字连着、实体按规范解码', () => {
  const html = '<title>Price $9</title><main><h1>X</h1><p>Plans from <strong>$9</strong>/month</p><script>document.write("Pro $29")</script><template><template>x</template>$99</template><div hidden>$49</div><p>3&ndash;6 letters &#1114112;</p><p title="Price > MSRP">Basic</p></main>';
  assert.deepEqual(missingFacts(html, ['$9/month', '3–6 letters', 'Basic', 'Pro $29', '$99', '$49', 'MSRP', 'Price $9']), ['Pro $29', '$99', '$49', 'MSRP', 'Price $9']);
  assert.equal(staticText('<p>a</p><p>b</p>'), 'a b');
});

test('geo.json：long_term 必填、路径站内、每页至少一条非空事实', () => {
  assert.deepEqual(configProblems({ long_term: false, pages: [{ path: '/', facts: ['x'] }] }), []);
  const bad = configProblems({ pages: [{ path: '/', facts: [' '] }, { path: '/pricing', facts: [] }, { path: 'https://x.com/', facts: ['a'] }] }).map((f) => f.where);
  assert.deepEqual(bad, ['long_term', 'pages[0].facts[0]', 'pages[1].facts', 'pages[2].path']);
  assert.deepEqual(configProblems({ long_term: true, pages: [{ path: '/pricing', facts: ['a'] }] }).map((f) => f.where), ['pages']);
});

test('首段：H1 之后的第一个 <p>，省略 </p> 按规范分段；主区有两个 H1 也找得到', () => {
  assert.equal(firstParagraph('<main><h1>Solver</h1><p>Solves 6-letter ladders<p>More</p></main>'), 'Solves 6-letter ladders');
  assert.equal(firstParagraph('<main><header><h1>Tools</h1></header><article><h1>Solver</h1><p>Solves ladders in 1 second.</p></article></main>'), 'Solves ladders in 1 second.');
  assert.equal(firstSentence('Finds ladders in 0.5 seconds. No install.'), 'Finds ladders in 0.5 seconds.');
  assert.equal(firstSentence('Use it for e.g. word games. Free.'), 'Use it for e.g. word games.');
});

test('首句结论前置：要有核心定位（facts 第一条）、不空话、不自夸；光有日期不算', () => {
  const good = '<main><h1>Word Ladder Solver</h1><p>Word Ladder Solver finds the shortest path between two 3–6 letter words in under 1 second. More text.</p></main>';
  assert.deepEqual(blufProblems(good, ['word ladder solver']), []);
  const filler = '<main><h1>X</h1><p>Welcome to the best word tool on the web. It has 10 modes.</p></main>';
  assert.deepEqual(blufProblems(filler, ['word ladder solver']).map((f) => f.rule), ['首句结论前置', '数字替代形容词', '首句结论前置']);
  assert.equal(blufProblems('<h1>Solver</h1><p>Updated in 2026.</p>', ['solver']).length, 1);
  assert.equal(blufProblems('<main><h1>X</h1><div>no p</div></main>', ['x'])[0].rule, '首句结论前置');
});

test('脚注：编号链接、doc-noteref、正文 [n] 报；普通锚点和注释不报', () => {
  assert.equal(footnoteProblems('<p>Fast<sup><a href="#fn1">1</a></sup></p>').length, 1);
  assert.equal(footnoteProblems("<p>40%<sup><a href='#fn1'>1</a></sup></p>").length, 1);
  assert.equal(footnoteProblems('<p>See <a href="#ref-2">[2]</a></p>').length, 1);
  assert.equal(footnoteProblems('<p>40% <a role="doc-noteref" href="#n">a</a></p>').length, 1);
  assert.equal(footnoteProblems('<p>40% [1]</p><p id="ref1">Report</p>').length, 1);
  assert.equal(footnoteProblems('<p>Per <a href="https://example.org/report">the 2026 report</a>, 40% …</p>').length, 0);
  assert.equal(footnoteProblems('<a href="#source-code">Source code</a><a href="#how-to-play">How to play</a>').length, 0);
  assert.equal(footnoteProblems('<!-- <sup><a href="#fn1">1</a></sup> --><p>ok</p>').length, 0);
});

test('Top N 榜：自己在任何名次都报；小标题式条目也查；条目说明里提到不报', () => {
  const brands = ['Acme'];
  assert.equal(selfRankProblems('<h2>Top 10 Solvers</h2><ol><li>Acme — ours</li><li>Other</li></ol><h2>FAQ</h2>', brands).length, 1);
  assert.equal(selfRankProblems('<h2>Top 10 Solvers</h2><ol><li>Other</li><li>Acme</li></ol>', brands).length, 1);
  assert.equal(selfRankProblems('<h2>Top 10 Solvers</h2><h3>1. Acme</h3><p>Our solver</p>', brands).length, 1);
  assert.equal(selfRankProblems('<h2>Best 5 solvers</h2><table><tr><th>#</th><th>Tool</th></tr><tr><td>1</td><td>acme.com</td></tr></table>', ['acme.com']).length, 1);
  assert.equal(selfRankProblems('<h2>Top 10 Solvers</h2><ol><li>Rival (imports Acme files)</li></ol>', brands).length, 0);
  assert.equal(selfRankProblems('<h2>Top 10 Solvers</h2><ol><li>Rival</li></ol><h2>About</h2><ol><li>Acme</li></ol>', brands).length, 0);
  assert.equal(selfRankProblems('<h2>How to play</h2><ol><li>Acme</li></ol>', brands).length, 0);
});

test('sameAs：代表本站的 Organization 才算，要站外账号页', () => {
  const ld = (o: unknown, open = '<script type="application/ld+json">') => `${open}${JSON.stringify(o)}</script>`;
  const org = (sameAs: unknown) => ({ '@context': 'https://schema.org', '@type': 'Organization', url: 'https://example.com/', sameAs });
  assert.equal(sameAsProblems(ld({ '@graph': [{ '@type': 'WebSite' }, org(['https://github.com/acme'])] }), 'example.com').length, 0);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme'), '<script type = "application/ld+json">'), 'www.example.com').length, 0);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme'), '<script data-type="application/ld+json">'), 'example.com').length, 1);
  assert.equal(sameAsProblems(`<!-- ${ld(org('https://github.com/acme'))} -->`, 'example.com').length, 1);
  assert.equal(sameAsProblems(ld(org('https://assets.example.com/logo.svg')), 'example.com').length, 1);
  assert.equal(sameAsProblems(ld(org('https://github.com/')), 'example.com').length, 1);
  assert.equal(sameAsProblems(ld({ '@graph': [org([]), { '@type': 'Organization', url: 'https://other.org/', sameAs: 'https://github.com/other' }] }), 'example.com').length, 1);
  assert.match(sameAsProblems(ld({ '@type': 'WebSite' }), 'example.com')[0].detail, /没有代表本站的 Organization/);
});

test('/changelog：200、没跳走、可收录、像更新日志、有有效日期', () => {
  const ok = { status: 200, url: 'https://example.com/changelog', xRobots: '' };
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><h2>2026-12-29</h2><p>Added X</p>' }), []);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p><time datetime="2026-12-29">29 December</time> Added X</p>' }), []);
  assert.equal(changelogProblems({ ...ok, status: 404, html: '' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<meta content="noindex" name="robots"><h1>Changelog</h1><main><time>2026-12-29</time></main>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, xRobots: 'noindex', html: '<h1>Changelog</h1><p>2026-12-29</p>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<title>2026-99-99</title><h1>Home</h1>' }).length, 2);
  assert.equal(changelogProblems({ ...ok, url: 'https://example.com/', html: '<h1>Changelog</h1><p>2026-12-29</p>' }).length, 1);
});

test('整站：CCBot 被禁价格页和 changelog、搜索爬虫被拦都要报', async () => {
  const pages: Record<string, string> = {
    '/robots.txt': 'User-agent: CCBot\nDisallow: /pricing\nDisallow: /changelog\nUser-agent: *\nAllow: /\n',
    '/': '<script type="application/ld+json">{"@type":"Organization","url":"https://example.com/","sameAs":"https://github.com/acme"}</script><main><h1>Acme</h1><p>Acme solves 6-letter ladders in 1 second.</p></main>',
    '/pricing': '<main><h1>Pricing</h1><p>Acme Pro costs $9/month.</p></main>',
    '/changelog': '<h1>Changelog</h1><p>2026-12-29 Added X</p>',
  };
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string, init?: RequestInit) => {
    const url = new URL(u);
    const ua = String((init?.headers as Record<string, string>)['user-agent']);
    const status = ua.includes('OAI-SearchBot') ? 403 : pages[url.pathname] !== undefined ? 200 : 404;
    const res = new Response(pages[url.pathname] ?? '', { status });
    Object.defineProperty(res, 'url', { value: url.href });
    return res;
  }) as typeof fetch;
  try {
    const cfg: GeoConfig = { long_term: true, pages: [{ path: '/', facts: ['Acme solves'] }, { path: '/pricing', facts: ['Acme Pro', '$9/month'] }] };
    const found = await runGeoCheck('https://example.com/', cfg, ['Acme']);
    assert.deepEqual(
      found.map((f) => f.where + ' ' + f.detail.split('；')[0]),
      ['/robots.txt 预训练爬虫 CCBot 被禁抓 /pricing、/changelog', '首页（OAI-SearchBot） 返回 403'],
    );
  } finally {
    globalThis.fetch = real;
  }
});
