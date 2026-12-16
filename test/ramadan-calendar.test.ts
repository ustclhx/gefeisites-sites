// Ramadan 斋月站（sites/ramadan-calendar）：站名域名只写一处、生成的文件和源头一致、.ics 合法、算出来的时刻和参考实现对得上、SEO 长度和标题层级。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ICAL from 'ical.js';
import { brand, generate, SITE } from '../sites/ramadan-calendar/build/build.ts';
import { loadCore } from '../sites/ramadan-calendar/build/load.ts';
import { parsePage } from '../scripts/lib/layout.ts';

const root = join(import.meta.dirname, '..');
const rel = (p: string) => join('sites', 'ramadan-calendar', p);
const core = loadCore();

test('站名和域名只写在 brand.json：别的文件里不许写死', () => {
  const { name, domain } = brand();
  // site.json 由 build 从 brand.json 生成（下一条测试保证它和源头一致），所以也放行
  const allowed = new Set([rel('brand.json'), rel('site.json')]);
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const bad: string[] = [];
  for (const f of files) {
    if (allowed.has(f) || /\.(png|ico|jpe?g|webp)$/i.test(f)) continue;
    let text = '';
    try {
      text = readFileSync(join(root, f), 'utf8');
    } catch {
      continue;
    }
    // 站名区分大小写（「Ramadan 2027 calendar」这种小写的主词说法照常能写）；域名不分大小写
    if (text.includes(name)) bad.push(`${f}：写死了站名「${name}」，改用模板里的 {{ site.name }}，或从 brand.json 读`);
    if (text.toLowerCase().includes(domain.toLowerCase())) bad.push(`${f}：写死了域名「${domain}」，改用 {{ site.domain }} / {{ site.url }}，或从 brand.json 读`);
  }
  assert.deepEqual(bad, []);
  assert.equal(JSON.parse(readFileSync(join(SITE, 'site.json'), 'utf8')).name, name);
});

test('生成的文件和源头一致（改了 brand.json、src/ 或内容后要重跑 build）', () => {
  for (const [p, text] of generate()) assert.equal(readFileSync(join(SITE, p), 'utf8'), text, `${rel(p)} 过期了：运行 node sites/ramadan-calendar/build/build.ts`);
});

// PrayTimes.js 2.5 参考实现（praytimes.org）2027-02-08 的结果，sites/ramadan-calendar/dev/compare.ts 可以重算
const REFERENCE = [
  { tz: 'America/New_York', lat: 40.7143, lon: -74.006, method: 'isna', madhab: 'shafi', times: { fajr: '05:42', sunrise: '06:59', dhuhr: '12:10', asr: '14:58', maghrib: '17:22', isha: '18:39' } },
  { tz: 'America/New_York', lat: 40.7143, lon: -74.006, method: 'isna', madhab: 'hanafi', times: { asr: '15:40' } },
  { tz: 'Europe/London', lat: 51.5085, lon: -0.1257, method: 'mwl', madhab: 'shafi', times: { fajr: '05:34', sunrise: '07:28', dhuhr: '12:15', asr: '14:35', maghrib: '17:02', isha: '18:50' } },
  { tz: 'Europe/London', lat: 51.5085, lon: -0.1257, method: 'mwl', madhab: 'hanafi', times: { asr: '15:13' } },
] as const;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

test('2027-02-08 纽约、伦敦的时刻和 PrayTimes 参考实现相差不超过 2 分钟', () => {
  for (const r of REFERENCE) {
    const day1 = core.timetable(r, r.method, r.madhab)[0];
    for (const [k, want] of Object.entries(r.times)) {
      const got = core.formatTime(day1[k as keyof typeof day1] as Date, r.tz, false);
      assert.ok(Math.abs(mins(got) - mins(want)) <= 2, `${r.tz} ${r.method} ${r.madhab} ${k}：算出 ${got}，参考 ${want}`);
    }
  }
});

test('30 天从 2027-02-08 开始；Umm al-Qura 斋月里宵礼是昏礼后 120 分钟；时刻按城市时区显示', () => {
  const rows = core.timetable({ lat: 21.4266, lon: 39.8256 }, 'ummalqura', 'shafi');
  assert.equal(rows.length, 30);
  assert.deepEqual(rows[0].date, { y: 2027, m: 1, d: 8 });
  assert.deepEqual(rows[29].date, { y: 2027, m: 2, d: 9 });
  for (const r of rows) assert.equal(Math.round((r.isha.getTime() - r.maghrib.getTime()) / 60000), 120);
  const ny = core.timetable({ lat: 40.7143, lon: -74.006 }, 'isna', 'shafi')[0];
  assert.equal(core.formatTime(ny.maghrib, 'America/New_York', true), '5:22 PM');
  assert.equal(core.formatTime(ny.maghrib, 'Europe/London', false), '22:22');
  assert.equal(new Date(core.zonedMidnight({ y: 2027, m: 1, d: 8 }, 'America/New_York')).toISOString(), '2027-02-08T05:00:00.000Z');
  assert.equal(new Date(core.zonedMidnight({ y: 2027, m: 1, d: 8 }, 'Australia/Sydney')).toISOString(), '2027-02-07T13:00:00.000Z');
});

test('.ics 合法：CRLF、每行不超过 75 字节、UID 不重复、带 DTSTAMP 和提醒，日历库能解析', () => {
  const rows = core.timetable({ lat: 50.9333, lon: 6.95 }, 'mwl', 'shafi');
  const text = core.buildIcs({ rows, cityName: 'Düsseldorf, Nordrhein-Westfalen, Germany — a long place name to force folding of several lines', cityId: 'dusseldorf', method: 'mwl', madhab: 'shafi', host: 'example.test', siteName: 'Test, Site; Name', now: new Date('2026-12-16T00:00:00Z') });
  assert.ok(text.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(text), '换行必须是 CRLF');
  const lines = text.split('\r\n').slice(0, -1);
  for (const l of lines) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, `超过 75 字节：${l}`);
  const unfolded = text.replace(/\r\n /g, '');
  assert.match(unfolded, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/Test\\, Site\\; Name\/\//);
  const uids = [...unfolded.matchAll(/^UID:(.+)$/gm)].map((m) => m[1].trim());
  assert.equal(uids.length, 60);
  assert.equal(new Set(uids).size, 60);
  assert.equal((unfolded.match(/^DTSTAMP:20261216T000000Z\r$/gm) || []).length, 60);
  assert.equal((unfolded.match(/^BEGIN:VALARM\r$/gm) || []).length, 60);
  assert.match(unfolded, /LOCATION:Düsseldorf\\, Nordrhein-Westfalen\\, Germany — a long place name/);

  const comp = new ICAL.Component(ICAL.parse(text));
  const events = comp.getAllSubcomponents('vevent');
  assert.equal(events.length, 60);
  const first = new ICAL.Event(events[0]);
  assert.equal(first.summary, 'Suhoor ends (Fajr) – day 1');
  assert.equal(first.endDate.toJSDate().getTime(), rows[0].fajr.getTime());
  assert.equal(events[0].getFirstSubcomponent('valarm')?.getFirstPropertyValue('trigger')?.toString(), '-PT15M');
  const iftar = new ICAL.Event(events[1]);
  assert.equal(iftar.startDate.toJSDate().getTime(), rows[0].maghrib.getTime());
});

test('折行按字节切，不会把多字节字符切开', () => {
  const line = `DESCRIPTION:${'ü'.repeat(100)}`;
  const folded = core.foldLine(line);
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

const pagesDir = join(SITE, 'pages');
const pageFiles = (dir: string, pre = ''): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? pageFiles(join(dir, d.name), `${pre}${d.name}/`) : [`${pre}${d.name}`]));

test('SEO：标题 ≤60、描述 ≤160、H1 ≤80；首页和城市页的标题带 Ramadan 2027', () => {
  for (const f of pageFiles(pagesDir)) {
    const { meta } = parsePage(readFileSync(join(pagesDir, f), 'utf8'));
    const title = String(meta.title).replace('{{ site.name }}', brand().name);
    assert.ok(title.length <= 60, `${f} 标题 ${title.length} 字符`);
    assert.ok(String(meta.description).length <= 160 && String(meta.description).length >= 100, `${f} 描述 ${String(meta.description).length} 字符`);
    const content = meta.content as Record<string, unknown>;
    if (meta.kind === 'tool') {
      assert.match(title, /Ramadan 2027/, `${f} 标题要含 Ramadan 2027`);
      assert.match(String(meta.description), /Ramadan 2027/i);
      assert.ok(String(content.h1).length <= 80 && /Ramadan 2027/.test(String(content.h1)), `${f} 的 H1`);
    }
  }
});

test('SEO：标题层级不跳级（模板只有一个 H1，正文从 H2 开始）', () => {
  const levels = (html: string) => [...html.matchAll(/<h([1-6])[\s>]|^(#{1,6}) /gm)].map((m) => (m[1] ? Number(m[1]) : m[2].length));
  const noSkip = (ls: number[], where: string) => {
    for (let i = 1; i < ls.length; i++) assert.ok(ls[i] <= ls[i - 1] + 1, `${where}：h${ls[i - 1]} 之后直接 h${ls[i]}`);
  };
  for (const t of ['tool.html', 'page.html', 'legal.html', '404.html']) {
    const html = readFileSync(join(SITE, 'theme', t), 'utf8');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `theme/${t} 要正好一个 H1`);
    noSkip(levels(html), `theme/${t}`);
  }
  for (const t of ['layout.html', 'partials/header.html', 'partials/footer.html']) assert.equal(levels(readFileSync(join(SITE, 'theme', t), 'utf8')).length, 0, `theme/${t} 不放标题标签`);
  for (const f of pageFiles(pagesDir)) {
    const { body } = parsePage(readFileSync(join(pagesDir, f), 'utf8'));
    const ls = levels(body);
    assert.ok(!ls.includes(1), `${f} 正文里不能再有 H1`);
    if (ls.length) assert.equal(ls[0], 2, `${f} 正文第一个标题要是 H2`);
    noSkip(ls, f);
  }
});

test('首页工具下方的指南 1,200–1,800 词', () => {
  const { meta, body } = parsePage(readFileSync(join(pagesDir, 'index.md'), 'utf8'));
  const faq = (meta.content as { faq: { q: string; a: string }[] }).faq.map((x) => `${x.q} ${x.a}`).join(' ');
  const words = `${body} ${faq}`.replace(/<[^>]+>|\|[\s-|]*\|/g, ' ').match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  assert.ok(words.length >= 1200 && words.length <= 1800, `指南 ${words.length} 词`);
});
