import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blufProblems,
  changelogProblems,
  configProblems,
  datesIn,
  firstParagraph,
  firstSentence,
  footnoteProblems,
  missingFacts,
  parseRobots,
  robotsAllows,
  isAccountUrl,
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

test('robots.txt：转义两个方向都认、Unicode 路径不出错、不以 / 开头的规则无效', () => {
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /%70ricing\n', 'CCBot', '/pricing'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /pricing\n', 'CCBot', '/%70ricing'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /💡\n', 'CCBot', '/%F0%9F%92%A1'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /%f0%9f%92%a1\n', 'CCBot', '/💡'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /a%2Fb\n', 'CCBot', '/a/b'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /%70ricing\nAllow: /pricing\n', 'CCBot', '/pricing'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: *\n', 'CCBot', '/'), true);
});

test('robots.txt：无效规则不结束这一组、空规则合法；无效爬虫名不算', () => {
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: invalid\nUser-agent: GPTBot\nDisallow: /\n', 'CCBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow:\nUser-agent: GPTBot\nDisallow: /\n', 'CCBot', '/'), true);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow:\nUser-agent: GPTBot\nDisallow: /\n', 'GPTBot', '/'), false);
  assert.equal(parseRobots('User-agent:\n').length, 0);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /not a URI\nUser-agent: GPTBot\nDisallow: /\n', 'CCBot', '/'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /a%20b\n', 'CCBot', '/a%20b'), false);
  assert.equal(robotsAllows('User-agent: CCBot\nDisallow: /a%20b\n', 'CCBot', '/'), true);
  assert.equal(parseRobots('User-agent: bad bot/1.0\nDisallow: /\n').length, 0);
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
  assert.deepEqual(missingFacts('<details><summary>Show prices</summary><p>$29 per month</p></details><details open><p>$9 per month</p></details>', ['Show prices', '$29 per month', '$9 per month']), ['$29 per month']);
});

test('geo.json：long_term 必填、路径站内、每页至少一条非空事实', () => {
  assert.deepEqual(configProblems({ long_term: false, pages: [{ path: '/', facts: ['x'] }] }), []);
  const bad = configProblems({ pages: [{ path: '/', facts: [' '] }, { path: '/pricing', facts: [] }, { path: 'https://x.com/', facts: ['a'] }] }).map((f) => f.where);
  assert.deepEqual(bad, ['long_term', 'pages[0].facts[0]', 'pages[1].facts', 'pages[2].path']);
  assert.deepEqual(configProblems({ long_term: true, pages: [{ path: '/pricing', facts: ['a'] }] }).map((f) => f.where), ['pages']);
  assert.deepEqual(configProblems({ long_term: true, pages: [{ path: '/', facts: ['a'] }, { path: '/\\example.net/pricing', facts: ['a'] }, { path: '//example.net/x', facts: ['a'] }, { path: '/pricing#plans', facts: ['a'] }] }).map((f) => f.where), ['pages[1].path', 'pages[2].path', 'pages[3].path']);
});

test('首段：H1 之后的第一个 <p>，省略 </p> 按规范分段；主区有两个 H1 也找得到', () => {
  assert.equal(firstParagraph('<main><h1>Solver</h1><p>Solves 6-letter ladders<p>More</p></main>'), 'Solves 6-letter ladders');
  assert.equal(firstParagraph('<main><header><h1>Tools</h1></header><article><h1>Solver</h1><p>Solves ladders in 1 second.</p></article></main>'), 'Solves ladders in 1 second.');
  assert.equal(firstParagraph('<main><h1>Acme</h1><aside><p>Subscribe to our newsletter.</p></aside><article><p>Acme solves ladders.</p></article></main>'), 'Acme solves ladders.');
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

test('sameAs：代表本站的 Schema.org Organization 才算（相对 @id 按页面地址解析），要平台账号页', () => {
  const ld = (o: unknown, open = '<script type="application/ld+json">') => `${open}${JSON.stringify(o)}</script>`;
  const home = 'https://example.com/';
  const org = (sameAs: unknown, extra: Record<string, unknown> = { url: 'https://example.com/' }) => ({ '@context': 'https://schema.org', '@type': 'Organization', ...extra, sameAs });
  assert.equal(sameAsProblems(ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite' }, { '@type': 'Organization', url: home, sameAs: ['https://github.com/acme'] }] }), home).length, 0);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme'), '<script type = "application/ld+json">'), 'https://www.example.com/').length, 0);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme', { '@id': '/#organization' })), home).length, 0);
  assert.equal(sameAsProblems(ld(org('https://acme.itch.io/')), home).length, 0);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme'), '<script data-type="application/ld+json">'), home).length, 1);
  assert.equal(sameAsProblems(`<!-- ${ld(org('https://github.com/acme'))} -->`, home).length, 1);
  assert.equal(sameAsProblems(ld(org('https://assets.example.com/logo.svg')), home).length, 1);
  assert.equal(sameAsProblems(ld(org('https://cdn.example.net/logo.svg')), home).length, 1);
  assert.equal(sameAsProblems(ld(org('https://github.com/acme/logo.png')), home).length, 1);
  assert.equal(sameAsProblems(ld(org('https://github.com/')), home).length, 1);
  assert.equal(sameAsProblems(ld({ '@context': 'https://schema.org', '@graph': [org([]), { '@type': 'Organization', url: 'https://other.org/', sameAs: 'https://github.com/other' }] }), home).length, 1);
  assert.equal(sameAsProblems(ld({ '@context': { '@vocab': 'https://example.org/vocab#' }, '@type': 'Organization', url: home, sameAs: 'https://github.com/acme' }), home).length, 1);
  assert.match(sameAsProblems(ld({ '@type': 'WebSite' }), home)[0].detail, /没有代表本站/);
  for (const u of ['https://github.com/acme/project', 'https://github.com/login', 'https://youtube.com/watch?v=example', 'https://www.youtube.com/', 'http://github.com/acme'])
    assert.equal(sameAsProblems(ld(org(u)), home).length, 1, u);
  assert.equal(sameAsProblems(ld({ '@context': { '@vocab': 'https://schema.org/', Organization: 'https://other.example/organization' }, '@type': 'Organization', '@id': '/#organization', sameAs: 'https://github.com/acme' }), home).length, 1);
  assert.equal(sameAsProblems(ld({ '@context': { '@vocab': 'https://schema.org/' }, '@type': 'Organization', '@id': '/#organization', sameAs: 'https://github.com/acme' }), home).length, 0);
});

test('官方账号页：按平台的账号路径认', () => {
  for (const u of ['https://github.com/acme', 'https://www.youtube.com/@acme', 'https://youtube.com/channel/UCabcdefghijklmnopqrstuv', 'https://x.com/acme', 'https://www.linkedin.com/company/acme', 'https://acme.itch.io/', 'https://bsky.app/profile/acme.bsky.social', 'https://www.youtube.com/@日本語公式', 'https://www.youtube.com/@acme.official', 'https://github.com/acme-labs'])
    assert.equal(isAccountUrl(u), true, u);
  for (const u of ['https://github.com/favicon.ico', 'https://github.com/acme.png', 'https://www.youtube.com/watch?v=abc', 'https://www.youtube.com/@a', 'https://facebook.com/favicon.ico', 'https://github.com/acme/project', 'https://x.com/home', 'https://www.linkedin.com/feed', 'https://acme.itch.io/game', 'https://example.org/acme'])
    assert.equal(isAccountUrl(u), false, u);
});

test('真实日期：不存在的日子不算', () => {
  assert.deepEqual(datesIn('2026-12-29, Dec 29, 2026, 29 December 2026, 2026年12月29日'), ['2026-12-29', 'Dec 29, 2026', '29 December 2026', '2026年12月29日']);
  assert.deepEqual(datesIn('2026-02-31 February 99, 2026 2026-13-01 Decoy 29, 2026'), []);
  assert.deepEqual(datesIn('Sept 3, 2026 and 3 Sep. 2026'), ['Sept 3, 2026', '3 Sep. 2026']);
});

test('/changelog：同站没跳走、200、可收录、H1 是更新日志、正文有带真实日期的记录', () => {
  const ok = { status: 200, url: 'https://example.com/changelog', requested: 'https://example.com/changelog', xRobots: '' };
  const entry = '<h1>Changelog</h1><h2>2026-12-29</h2><p>Added a dark mode toggle.</p>';
  assert.deepEqual(changelogProblems({ ...ok, html: entry }), []);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><ul><li><time datetime="2026-12-29">29 December</time> Added a dark mode toggle</li></ul>' }), []);
  assert.equal(changelogProblems({ ...ok, status: 404, html: '' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<meta content="noindex" name="robots">' + entry }).length, 1);
  assert.equal(changelogProblems({ ...ok, xRobots: 'noindex', html: entry }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<title>2026-12-29</title><h1>Home</h1>' }).length, 2);
  assert.equal(changelogProblems({ ...ok, url: 'https://example.com/', html: entry }).length, 1);
  assert.equal(changelogProblems({ ...ok, url: 'https://example.net/changelog', html: entry }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p>Coming soon</p><footer>Updated 2026-12-29 by the team</footer>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p><time hidden datetime="2026-12-29"></time>Added a dark mode toggle</p>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><h2>2026-02-31</h2><p>Added a dark mode toggle.</p>' }).length, 1);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p>2026-12-29 — Fixed typos.</p>' }), []);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><section><p>Coming soon</p><footer>Updated 2026-12-29 by the team</footer></section>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><section><h2>2026-12-29</h2></section><section><h2>About</h2><p>Find legal and contact information.</p></section>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><h2>2026-12-29</h2><h2>About</h2><p>Find legal and contact information.</p>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p>Decoy 29, 2026 Added dark mode.</p>' }).length, 1);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><dl><dt>2026-12-29</dt><dd>Added dark mode.</dd></dl>' }), []);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><article><h2>2026-12-29</h2><ul><li>Added dark mode.</li></ul></article>' }), []);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p><time datetime="2026-12-29">29 December</time></p>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p>2026-12-29 Coming soon.</p>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><p>Monday, December 29, 2026</p>' }).length, 1);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><ul><li><p>2026-12-29</p><p>Added dark mode.</p></li></ul>' }), []);
  assert.deepEqual(changelogProblems({ ...ok, html: '<h1>Changelog</h1><article><p><time datetime="2026-12-29">29 December</time></p><p>Fixed typos.</p></article>' }), []);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><ul><li><p>2026-12-29</p></li><li><p>Added dark mode.</p></li></ul>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><section><h2>2026-12-29</h2><h2>About</h2><p>Find legal and contact information.</p></section>' }).length, 1);
  assert.equal(changelogProblems({ ...ok, html: '<h1>Changelog</h1><section><article><h2>2026-12-29</h2></article><article><h2>About</h2><p>Find legal and contact information.</p></article></section>' }).length, 1);
});

type Mock = Record<string, { body: string; type?: string; to?: string }>;
async function withSite(pages: Mock, block: (ua: string) => boolean, run: () => Promise<void>) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string, init?: RequestInit) => {
    let url = new URL(u);
    const ua = String((init?.headers as Record<string, string>)['user-agent']);
    while (pages[url.pathname]?.to) url = new URL(pages[url.pathname].to!, url);
    const pg = pages[url.pathname];
    const res = new Response(pg?.body ?? '', { status: block(ua) ? 403 : pg ? 200 : 404, headers: { 'content-type': pg?.type ?? 'text/html; charset=utf-8' } });
    Object.defineProperty(res, 'url', { value: url.href });
    return res;
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = real;
  }
}

const SITE: Mock = {
  '/robots.txt': { body: 'User-agent: *\nAllow: /\n', type: 'text/plain' },
  '/': { body: '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","url":"https://example.com/","sameAs":"https://github.com/acme"}</script><main><h1>Acme</h1><p>Acme solves 6-letter ladders in 1 second.</p></main>' },
  '/pricing': { body: '<main><h1>Pricing</h1><p>Acme Pro costs $9/month.</p></main>' },
  '/changelog': { body: '<h1>Changelog</h1><p>2026-12-29 Added a dark mode toggle</p>' },
};
const CFG: GeoConfig = { long_term: true, pages: [{ path: '/', facts: ['Acme solves'] }, { path: '/pricing', facts: ['Acme Pro', '$9/month'] }] };
const brief = (fs: { where: string; detail: string }[]) => fs.map((f) => f.where + ' ' + f.detail.split('；')[0]);

test('整站：合规的站全过', async () => {
  await withSite(SITE, () => false, async () => assert.deepEqual(await runGeoCheck('https://example.com/', CFG, ['Acme']), []));
});

test('整站：CCBot 被禁价格页和 changelog、搜索爬虫被拦都要报', async () => {
  const robots = { body: 'User-agent: CCBot\nDisallow: /pricing\nDisallow: /changelog\nUser-agent: *\nAllow: /\n', type: 'text/plain' };
  await withSite({ ...SITE, '/robots.txt': robots }, (ua) => ua.includes('OAI-SearchBot'), async () =>
    assert.deepEqual(brief(await runGeoCheck('https://example.com/', CFG, ['Acme'])), ['首页（OAI-SearchBot） 返回 403', '/robots.txt 预训练爬虫 CCBot 被禁抓 /pricing、/changelog']),
  );
});

test('整站：跳转后的实际地址被禁、robots.txt 是 HTML 页都要报', async () => {
  const robots = { body: 'User-agent: CCBot\nDisallow: /plans\n\nUser-agent: *\nAllow: /\n', type: 'text/plain' };
  await withSite({ ...SITE, '/robots.txt': robots, '/pricing': { body: '', to: '/plans' }, '/plans': SITE['/pricing'] }, () => false, async () =>
    assert.deepEqual(brief(await runGeoCheck('https://example.com/', CFG, ['Acme'])), ['/robots.txt 预训练爬虫 CCBot 被禁抓 /plans']),
  );
  for (const type of ['text/plainbogus', 'text/html']) {
    await withSite({ ...SITE, '/robots.txt': { body: 'User-agent: *\nAllow: /\n', type } }, () => false, async () =>
      assert.match(brief(await runGeoCheck('https://example.com/', CFG, ['Acme']))[0], /回来的不是 robots 文件/),
    );
  }
  await withSite({ ...SITE, '/robots.txt': { body: 'User-agent:\n', type: 'text/plain; charset=utf-8' } }, () => false, async () =>
    assert.match(brief(await runGeoCheck('https://example.com/', CFG, ['Acme']))[0], /回来的不是 robots 文件/),
  );
  await withSite({ ...SITE, '/robots.txt': { body: '<!doctype html><title>Not found</title><p>404</p>' } }, () => false, async () =>
    assert.match(brief(await runGeoCheck('https://example.com/', CFG, ['Acme']))[0], /回来的不是 robots 文件/),
  );
});

test('整站：只对某个爬虫的跳转，按它的落地地址查 robots，跳到站外也报', async () => {
  const real = globalThis.fetch;
  const run = async (target: string, robots: string) => {
    globalThis.fetch = (async (u: string, init?: RequestInit) => {
      let url = new URL(u);
      const ua = String((init?.headers as Record<string, string>)['user-agent']);
      if (ua.includes('OAI-SearchBot') && url.pathname === '/') url = new URL(target, url);
      const pg = url.pathname === '/robots.txt' ? { body: robots, type: 'text/plain' } : url.hostname === 'example.com' ? (SITE[url.pathname] ?? { body: '<main><h1>En</h1><p>Acme solves.</p></main>' }) : { body: 'elsewhere' };
      const res = new Response(pg.body, { status: 200, headers: { 'content-type': pg.type ?? 'text/html' } });
      Object.defineProperty(res, 'url', { value: url.href });
      return res;
    }) as typeof fetch;
    return brief(await runGeoCheck('https://example.com/', CFG, ['Acme']));
  };
  try {
    assert.deepEqual(await run('/en', 'User-agent: OAI-SearchBot\nDisallow: /en\n\nUser-agent: *\nAllow: /\n'), ['/robots.txt 搜索索引爬虫 OAI-SearchBot 被禁抓 /en']);
    assert.deepEqual(await run('https://example.net/', 'User-agent: *\nAllow: /\n'), ['首页（OAI-SearchBot） 跳到了 https://example.net/']);
  } finally {
    globalThis.fetch = real;
  }
});
