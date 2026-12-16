// 生成这个站里由数据算出来的文件：site.json、tools/ramadan-times/script.js、pages/index.md、pages/city/*.md。
// 站名和域名只写在 brand.json：改了它重新跑一遍（node sites/ramadan-calendar/build/build.ts）再推送即可。
// 模板、样式、法务页是手写的，里面用 {{ site.name }} / {{ site.domain }}，不写死。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ADHAN_LICENSE_FILE, ADHAN_VERSION, coreBundle, loadCore, type Core, type Row } from './load.ts';

export const SITE = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(SITE, p), 'utf8');
const readJson = <T>(p: string) => JSON.parse(read(p)) as T;

export interface Brand {
  name: string;
  domain: string;
  contact: string;
  copyright_year: string;
}
export const brand = (): Brand => readJson<Brand>('brand.json');

/** 预生成城市页的顺序（也是首屏快捷按钮、页脚链接的顺序） */
export const CITY_PAGES = ['new-york', 'london', 'chicago', 'houston', 'toronto', 'dearborn', 'los-angeles', 'sydney'];

interface CityData {
  source: string;
  countries: [string, string][];
  timezones: string[];
  cities: [string, string, number, number, number, number][];
}
export interface City {
  id: string;
  name: string;
  region: string;
  cc: string;
  country: string;
  lat: number;
  lon: number;
  tz: string;
}

/** 城市 id：名字的短横线写法；同名的城市里人口最多的用原名，其余加州 / 省或国家 */
export function cities(core: Core): { list: City[]; packed: unknown } {
  const d = readJson<CityData>('src/cities.json');
  const seen = new Set<string>();
  const list: City[] = d.cities.map(([name, region, ci, lat, lon, ti]) => {
    const [cc, country] = d.countries[ci];
    let id = core.slugify(name);
    if (seen.has(id)) id = core.slugify(`${name} ${region || country}`);
    if (seen.has(id)) throw new Error(`城市 id 重复：${id}`);
    seen.add(id);
    return { id, name, region, cc, country, lat, lon, tz: d.timezones[ti] };
  });
  const packed = {
    countries: d.countries,
    timezones: d.timezones,
    cities: list.map((c, i) => [c.id, c.name, c.region, d.cities[i][2], c.lat, c.lon, d.cities[i][5]]),
  };
  return { list, packed };
}

/** 全站统一的城市数口径：向下取整到十位再加 +（387 → 380+）。手写文案里的「380+ cities」由测试对齐这个数 */
export const cityCountLabel = (n: number) => `${Math.floor(n / 10) * 10}+`;
const asrLabel = (m: string) => (m === 'hanafi' ? 'Hanafi Asr' : "Standard Asr (Shafi'i, Maliki, Hanbali)");

interface Table {
  city: City;
  method: string;
  madhab: string;
  rows: Row[];
  fmt: (d: Date) => string;
}
function table(core: Core, city: City, method = core.defaultMethod(city.cc), madhab = core.defaultMadhab(city.cc)): Table {
  return { city, method, madhab, rows: core.timetable(city, method, madhab), fmt: (d: Date) => core.formatTime(d, city.tz, true) };
}
function rowsContent(core: Core, t: Table) {
  return t.rows.map((r) => ({
    day: r.day,
    ...(r.day === 30 ? { maybe: true } : {}),
    wd: core.formatDate(r.date).split(', ')[0],
    md: core.formatDate(r.date).split(', ')[1],
    fajr: t.fmt(r.fajr),
    sunrise: t.fmt(r.sunrise),
    dhuhr: t.fmt(r.dhuhr),
    asr: t.fmt(r.asr),
    maghrib: t.fmt(r.maghrib),
    isha: t.fmt(r.isha),
    fast: core.duration(r.fajr, r.maghrib),
  }));
}
const label = (core: Core, c: City) => core.cityLabel(c.name, c.region, c.cc, c.country);
const tzLabel = (core: Core, c: City) => core.tzLabel(c.name, c.tz, c.cc);
function cityContent(core: Core, t: Table) {
  const m = core.METHODS[t.method];
  return {
    id: t.city.id,
    name: t.city.name,
    label: label(core, t.city),
    tz_label: tzLabel(core, t.city),
    first_fajr: `${t.fmt(t.rows[0].fajr)}, ${core.formatDate(t.rows[0].date)}`,
    method_label: `${m.label} · ${m.angles} · ${asrLabel(t.madhab)}`,
  };
}
/** 正文表格里的时间、时长、日期不在中间断行（表格单元格允许换行，这些值用不换行空格） */
const nb = (v: string) => v.replace(/ /g, '\u00a0');
const minutes = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60000);
const hm = (mins: number) => {
  const a = Math.abs(mins);
  return a < 60 ? `${a} minutes` : `${Math.floor(a / 60)}h ${String(a % 60).padStart(2, '0')}m`;
};

function common(core: Core) {
  const eid = core.dayDate(29);
  return {
    year: core.START.y,
    hijri: core.HIJRI_YEAR,
    start_long: core.formatLongDate(core.START),
    eid_long: core.formatLongDate(eid),
    pages: CITY_PAGES.join(','),
  };
}

function page(meta: Record<string, unknown>, body: string): string {
  return `---\n${JSON.stringify(meta, null, 2)}\n---\n${body.trim()}\n`;
}

/** 第 29 天是 Umm al-Qura 推算的最后一天；第 30 天只在 29 日晚没看到 Shawwal 新月时才斋，处处带「if」 */
function fastSentence(core: Core, t: Table, day30 = true): string {
  const first = minutes(t.rows[0].fajr, t.rows[0].maghrib);
  const d29 = minutes(t.rows[28].fajr, t.rows[28].maghrib);
  const d30 = minutes(t.rows[29].fajr, t.rows[29].maghrib);
  const diff = d29 - first;
  const way = diff >= 0 ? `grow by ${hm(diff)}` : `shrink by ${hm(diff)}`;
  return `The first fast in ${t.city.name} lasts ${hm(first)} and the fast on day 29, the last day under the Umm al-Qura calendar, lasts ${hm(d29)}, so fasts ${way} over the month.${day30 ? ` If Ramadan runs 30 days, day 30 lasts ${hm(d30)}.` : ''}`;
}

export function generate(assets: { preview?: { url: string; width: number; height: number; alt: string } } = readAssets()): Map<string, string> {
  const core = loadCore();
  const b = brand();
  const { list, packed } = cities(core);
  const byId = new Map(list.map((c) => [c.id, c]));
  const out = new Map<string, string>();
  const cmn = common(core);

  const pageCities = CITY_PAGES.map((id) => {
    const c = byId.get(id);
    if (!c) throw new Error(`城市表里没有 ${id}`);
    return table(core, c);
  });
  const related = (skip?: string) =>
    pageCities.filter((t) => t.city.id !== skip).map((t) => ({ href: `/city/${t.city.id}`, name: t.city.name, iftar: t.fmt(t.rows[0].maghrib) }));

  // ---- 首页 ----
  const ny = pageCities[0];
  const nyWith = (method: string, madhab = 'shafi') => table(core, ny.city, method, madhab).rows[0];
  const summary = [
    // 时长两列紧跟城市：手机窄屏上最先看到的就是要比的数
    '| City (method) | First fast | Day 29 fast | Day 1 Suhoor ends | Day 1 Iftar |',
    '| --- | --- | --- | --- | --- |',
    ...pageCities.map(
      (t) =>
        `| [${t.city.name}](/city/${t.city.id}) (${core.METHODS[t.method].short}) | ${nb(core.duration(t.rows[0].fajr, t.rows[0].maghrib))} | ${nb(core.duration(t.rows[28].fajr, t.rows[28].maghrib))} | ${nb(t.fmt(t.rows[0].fajr))} | ${nb(t.fmt(t.rows[0].maghrib))} |`
    ),
  ].join('\n');
  const preview = assets.preview
    ? `<img src="${assets.preview.url}" alt="${assets.preview.alt}" width="${assets.preview.width}" height="${assets.preview.height}" loading="lazy">`
    : '';
  const guide = read('src/content/home-guide.md')
    .replace('<!-- city-summary -->', summary)
    .replace('<!-- preview-image -->', preview)
    .replace('{{ny_isna_fajr}}', ny.fmt(nyWith('isna').fajr))
    .replace('{{ny_mwl_fajr}}', ny.fmt(nyWith('mwl').fajr))
    .replace('{{ny_egy_fajr}}', ny.fmt(nyWith('egyptian').fajr))
    .replace('{{ny_asr_shafi}}', ny.fmt(nyWith('isna', 'shafi').asr))
    .replace('{{ny_asr_hanafi}}', ny.fmt(nyWith('isna', 'hanafi').asr));
  if (/\{\{\w+\}\}|<!-- /.test(guide)) throw new Error('首页指南里还有没替换的占位');
  out.set(
    'pages/index.md',
    page(
      {
        title: 'Ramadan 2027: Suhoor & Iftar Calendar for Your City',
        description:
          'Ramadan 2027 is expected to begin February 8. Check 30-day Suhoor and Iftar times for your city with ISNA, MWL or Umm al-Qura, then print or save to calendar.',
        kind: 'tool',
        tool: 'ramadan-times',
        status: 'ready',
        content: {
          ...cmn,
          crumb: 'Ramadan 2027 timetable',
          h1: 'Ramadan 2027 Suhoor and Iftar Times for Your City',
          city: cityContent(core, ny),
          rows: rowsContent(core, ny),
          faq_title: 'Ramadan 2027 questions',
          faq: readJson<{ q: string; a: string }[]>('src/content/home-faq.json'),
          related_title: 'Ramadan 2027 timetables by city',
          related: related(),
          tool_jsonld: { applicationCategory: 'LifestyleApplication', name: 'Ramadan 2027 Suhoor and Iftar timetable' },
        },
      },
      guide
    )
  );

  // ---- 城市页 ----
  const notes = readJson<Record<string, { notes: string }>>('src/content/city-notes.json');
  for (const t of pageCities) {
    const c = t.city;
    const m = core.METHODS[t.method];
    const r0 = t.rows[0];
    const r29 = t.rows[28];
    const r30 = t.rows[29];
    const checkpoints = [0, 7, 14, 21, 28, 29].map((i) => t.rows[i]);
    const body = [
      `Here are the Ramadan 2027 Suhoor and Iftar times for ${label(core, c)}, calculated for all 30 days with the ${m.label} method. Suhoor is the pre-dawn meal, and it must be finished by Fajr; Iftar is the meal that breaks the fast at sunset (Maghrib). On the first day, ${core.formatLongDate(r0.date)}, Suhoor ends at ${t.fmt(r0.fajr)} and Iftar is at ${t.fmt(r0.maghrib)}.`,
      `## Ramadan in ${c.name}`,
      notes[c.id]?.notes ?? '',
      `## How fasting hours change in ${c.name}`,
      `${fastSentence(core, t, false)} Iftar moves from ${t.fmt(r0.maghrib)} on day 1 to ${t.fmt(r29.maghrib)} on day 29, while the end of Suhoor moves from ${t.fmt(r0.fajr)} to ${t.fmt(r29.fajr)}. If Ramadan runs 30 days, Suhoor on day 30 ends at ${t.fmt(r30.fajr)} and Iftar is at ${t.fmt(r30.maghrib)}, a fast of ${hm(minutes(r30.fajr, r30.maghrib))}.`,
      [
        '| Day | Date | Suhoor ends | Iftar | Fast |',
        '| --- | --- | --- | --- | --- |',
        ...checkpoints.map((r) => `| ${r.day}${r.day === 30 ? '\\*' : ''} | ${nb(core.formatDate(r.date))} | ${nb(t.fmt(r.fajr))} | ${nb(t.fmt(r.maghrib))} | ${nb(core.duration(r.fajr, r.maghrib))} |`),
      ].join('\n'),
      `\\* Day 30 is fasted only if the Shawwal crescent is not sighted on the evening of day 29.`,
      `Want a different convention? Change the method or the Asr setting above and the whole table recalculates. The [main Ramadan 2027 timetable](/) covers ${cityCountLabel(list.length)} cities.`,
    ].join('\n\n');
    if (!notes[c.id]) throw new Error(`city-notes.json 缺 ${c.id}`);
    const first = `${t.fmt(r0.fajr)}`;
    const desc = `Ramadan 2027 in ${c.name}: Suhoor and Iftar times for all 30 days (${m.short}). Day 1, Feb 8: Suhoor ends ${first}, Iftar ${t.fmt(r0.maghrib)}. Print or add to calendar.`;
    out.set(
      `pages/city/${c.id}.md`,
      page(
        {
          title: `Ramadan 2027 ${c.name}: Suhoor & Iftar Timetable`,
          description: desc,
          kind: 'tool',
          tool: 'ramadan-times',
          status: 'ready',
          content: {
            ...cmn,
            fixed: '1',
            crumb: `Ramadan 2027 in ${c.name}`,
            h1: `Ramadan 2027 in ${c.name}: Suhoor and Iftar Times`,
            city: cityContent(core, t),
            rows: rowsContent(core, t),
            faq_title: `Ramadan 2027 in ${c.name}: questions`,
            faq: [
              {
                q: `What time is Iftar in ${c.name} on the first day of Ramadan 2027?`,
                a: `On ${core.formatLongDate(r0.date)}, Iftar (Maghrib) in ${c.name} is at ${t.fmt(r0.maghrib)} and Suhoor ends at ${t.fmt(r0.fajr)}, using the ${m.label} method. The fast lasts ${core.duration(r0.fajr, r0.maghrib)}.`,
              },
              {
                q: `How long are the fasts in ${c.name}?`,
                a: `${fastSentence(core, t)} Times are in ${tzLabel(core, c)}.`,
              },
              {
                q: `Which method does this ${c.name} timetable use?`,
                a: `${m.label}, using ${m.angles.replace(', ', ' and ')}, with ${t.madhab === 'hanafi' ? 'Hanafi Asr' : "Standard Asr (Shafi'i, Maliki and Hanbali)"}. If your mosque uses another method, switch it above; Suhoor can move by up to half an hour between methods, Iftar hardly at all.`,
              },
            ],
            related_title: 'Other city timetables',
            related: related(c.id),
            tool_jsonld: { applicationCategory: 'LifestyleApplication', name: `Ramadan 2027 timetable for ${c.name}` },
          },
        },
        body
      )
    );
  }

  // ---- 工具脚本 ----
  const license = readFileSync(ADHAN_LICENSE_FILE, 'utf8').trim();
  out.set(
    'tools/ramadan-times/script.js',
    `/* Ramadan timetable tool. Generated by build/build.ts from src/core.js and src/app.js; do not edit by hand.
 * Includes adhan ${ADHAN_VERSION} (https://github.com/batoulapps/adhan-js), MIT License:
${license
  .split('\n')
  .map((l) => ` * ${l}`.trimEnd())
  .join('\n')}
 * City data: GeoNames (geonames.org), CC BY 4.0.
 */
${coreBundle()}
var CITY_DATA = ${JSON.stringify(packed)};
${read('src/app.js')}`
  );

  // ---- 站点设置 ----
  const bots = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'Applebot-Extended', 'Amazonbot', 'CCBot', 'meta-externalagent', 'cohere-ai', 'MistralAI-User'];
  const keyFacts = [
    '## Key facts',
    '',
    `- Ramadan ${core.START.y} (${core.HIJRI_YEAR} AH) is expected to begin on ${cmn.start_long}; the first Taraweeh is the evening before. The actual start follows the local moon sighting and mosque announcements.`,
    `- Calculated calendars (Umm al-Qura) put Eid al-Fitr on ${cmn.eid_long}; sighting-based communities may celebrate a day later.`,
    '- Suhoor ends at Fajr. Iftar is at Maghrib (sunset).',
    '- Methods: ISNA (Fajr 15°, Isha 15°), Muslim World League (18°, 17°), Umm al-Qura (18.5°, Isha 120 min after Maghrib in Ramadan), Egyptian (19.5°, 17.5°), Karachi (18°, 18°); standard or Hanafi Asr.',
    '- Free, no sign-up, no location access; times are calculated in the browser with the open-source adhan library and shown in the city’s own time zone.',
  ].join('\n');
  const full = [
    `# ${b.name}`,
    '',
    `> Free Ramadan ${core.START.y} timetable: Suhoor (Fajr) and Iftar (Maghrib) times for ${cityCountLabel(list.length)} cities, five calculation methods, printable and exportable to calendar apps.`,
    '',
    keyFacts,
    '',
    '## Calculation methods',
    '',
    '| Method | Fajr | Isha | Typical use |',
    '| --- | --- | --- | --- |',
    '| ISNA | 15° | 15° | United States, Canada |',
    '| Muslim World League | 18° | 17° | Europe, UK, Australia |',
    '| Umm al-Qura | 18.5° | 120 min after Maghrib (Ramadan) | Saudi Arabia, Gulf |',
    '| Egyptian General Authority | 19.5° | 17.5° | Egypt, Levant, Southeast Asia |',
    '| Karachi | 18° | 18° | Pakistan, India, Bangladesh |',
    '',
    `## First day and day 29 in major cities (default method, ${core.formatLongDate(core.START)} to ${core.formatLongDate(core.dayDate(28))})`,
    '',
    '| City | Method | Day 1 Suhoor ends | Day 1 Iftar | Day 29 Suhoor ends | Day 29 Iftar |',
    '| --- | --- | --- | --- | --- | --- |',
    ...pageCities.map((t) => `| [${t.city.name}](/city/${t.city.id}) | ${core.METHODS[t.method].short} | ${t.fmt(t.rows[0].fajr)} | ${t.fmt(t.rows[0].maghrib)} | ${t.fmt(t.rows[28].fajr)} | ${t.fmt(t.rows[28].maghrib)} |`),
    '',
    '## Notes',
    '',
    '- All times are astronomical estimates in the city’s local time. Many mosques add a few minutes of caution or use their own Fajr rule; follow your mosque.',
    '- Day 29 is the last fast under the Umm al-Qura calendar. Day 30 is fasted only if the Shawwal crescent is not sighted on the evening of day 29.',
    '- City coordinates and time zones: GeoNames, CC BY 4.0. Prayer-time formulas: adhan (MIT).',
  ].join('\n');
  const assetSettings = readAssetSettings();
  out.set(
    'site.json',
    `${JSON.stringify(
      {
        name: b.name,
        locale: 'en',
        type: '工具站',
        brief:
          '主词：首页 ramadan 2027（另打 ramadan calendar 2027、ramadan prayer times、suhoor iftar times）；城市页打「ramadan 2027 <城市>」。站型：纯前端工具站，adhan 在访客浏览器里算 30 天封斋开斋时间，免费、免登录、不要定位，靠广告。搜的人要什么：自己城市每天几点停止进食、几点开斋，能打印、能进手机日历。风险：日期是天文预测，全站标注以当地新月观测和清真寺公告为准。设计：夜空历书（参照物：清真寺门口贴的斋月时间表卡片 + 夜空），T2 左右分屏。站名和域名只在 sites/ramadan-calendar/brand.json。',
        settings: {
          inline_css: 'auto',
          stealth: 'strict',
          robots_extra: `${bots.map((n) => `User-agent: ${n}`).join('\n')}\nAllow: /`,
          llms_txt_extra: keyFacts,
          llms_full_txt: full,
          // 模板里的 site.data.contact / site.data.copyright_year：联系邮箱和页脚年份也只在 brand.json 改
          data: { contact: b.contact, copyright_year: b.copyright_year },
          ...assetSettings,
        },
      },
      null,
      2
    )}\n`
  );
  return out;
}

/** dev/assets.ts 上传素材后写的 assets.json：图标、分享图（站点设置）和首页的预览图 */
interface AssetsFile {
  settings?: Record<string, unknown>;
  preview?: { url: string; width: number; height: number; alt: string };
}
function readAssetsFile(): AssetsFile {
  const f = join(SITE, 'assets', 'assets.json');
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as AssetsFile) : {};
}
function readAssets() {
  return { preview: readAssetsFile().preview };
}
function readAssetSettings() {
  return readAssetsFile().settings ?? {};
}

if (import.meta.main) {
  const files = generate();
  for (const [rel, text] of files) {
    const p = join(SITE, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  console.log(`生成 ${files.size} 个文件：${[...files.keys()].join('、')}`);
}
