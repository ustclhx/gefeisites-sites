// 从 GeoNames（CC BY 4.0）导出内置城市表 src/cities.json。只在要调整城市名单时跑一次：
//   下载 https://download.geonames.org/export/dump/ 的 cities15000.zip（解压）、countryInfo.txt、admin1CodesASCII.txt 到同一个目录
//   node sites/ramadan-calendar/build/make-cities.ts <那个目录>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('用法：node make-cities.ts <GeoNames 文件目录>');

/** 每个国家收前几大城市（按人口）；没列的国家不收 */
const PER_COUNTRY: Record<string, number> = {
  US: 70, GB: 28, CA: 18, AU: 9, NZ: 3, IE: 2,
  DE: 6, FR: 6, NL: 4, BE: 2, SE: 3, NO: 2, DK: 1, FI: 1, CH: 3, AT: 1, ES: 3, IT: 3, PT: 1, GR: 1, BA: 1, AL: 1, XK: 1,
  ZA: 4, NG: 5, KE: 2, TZ: 2, ET: 1, SO: 2, SD: 2, SN: 1, ML: 1, NE: 1, GH: 2, UG: 1,
  SA: 8, AE: 5, QA: 1, KW: 1, BH: 1, OM: 2, YE: 2, JO: 3, LB: 1, SY: 3, IQ: 5, PS: 2, IL: 2, IR: 6, TR: 8,
  EG: 6, LY: 2, TN: 2, DZ: 4, MA: 6, MR: 1,
  PK: 12, IN: 16, BD: 5, AF: 3, LK: 1, MV: 1, NP: 1,
  ID: 10, MY: 6, SG: 1, BN: 1, PH: 2, TH: 1,
  UZ: 2, KZ: 2, KG: 1, TJ: 1, TM: 1, AZ: 1, RU: 4, CN: 2, JP: 1, KR: 1, HK: 1,
  BR: 2, AR: 1, MX: 2, TT: 1, GY: 1,
};
/** 人口没进前几名、但穆斯林社区大的城市，按「名字|国家代码|一级行政区代码」点名收进来 */
const ALSO = [
  'Dearborn|US|MI', 'Dearborn Heights|US|MI', 'Hamtramck|US|MI', 'Paterson|US|NJ', 'Jersey City|US|NJ', 'Minneapolis|US|MN', 'Bridgeview|US|IL',
  'Irving|US|TX', 'Sugar Land|US|TX', 'Anaheim|US|CA', 'Lansing|US|MI', 'Toledo|US|OH', 'Buffalo|US|NY', 'Atlanta|US|GA',
  'Detroit|US|MI', 'Sterling Heights|US|MI', 'Arlington|US|VA', 'Herndon|US|VA', 'Fremont|US|CA', 'Santa Clara|US|CA',
  'Durham|US|NC', 'Raleigh|US|NC', 'Cleveland|US|OH', 'Pittsburgh|US|PA', 'St. Louis|US|MO', 'Orlando|US|FL', 'Tampa|US|FL', 'Miami|US|FL',
  'Ann Arbor|US|MI', 'Edison|US|NJ', 'Newark|US|NJ', 'Clifton|US|NJ', 'Yonkers|US|NY', 'Hempstead|US|NY', 'Boston|US|MA', 'Cambridge|US|MA',
  'Luton|GB|ENG', 'Blackburn|GB|ENG', 'Oldham|GB|ENG', 'Slough|GB|ENG', 'Dewsbury|GB|ENG', 'Rochdale|GB|ENG', 'Bolton|GB|ENG', 'Preston|GB|ENG',
  'Mississauga|CA|08', 'Brampton|CA|08', 'Markham|CA|08', 'Windsor|CA|08', 'London|CA|08', 'Surrey|CA|02', 'Halifax|CA|07',
  'Lakemba|AU|02', 'Auburn|AU|02', 'Bankstown|AU|02', 'Dandenong|AU|07',
  'Jerusalem|IL|06', 'Gaza|PS|GZ', 'Hebron|PS|WE',
];
/** 显示名：换成英文访客常用的写法；写成空串的不收（纽约的区、伦敦的区、几处郊区片区，和所属大城市重复） */
const RENAME: Record<string, string> = {
  'New York City': 'New York', Makkah: 'Mecca', Madinah: 'Medina', Koeln: 'Cologne', Duesseldorf: 'Düsseldorf', Zuerich: 'Zurich', Malmoe: 'Malmö', 'Frankfurt am Main': 'Frankfurt',
  'Lexington-Fayette': '', Brooklyn: '', Queens: '', Manhattan: '', 'The Bronx': '', 'Staten Island': '', Etobicoke: '', Islington: '', Birkenhead: '',
  'Kampung Baru Subang': '', Sultanah: '', 'Jebel Ali': '', 'City of London': '',
};

const countries = new Map<string, string>();
for (const line of readFileSync(join(dir, 'countryInfo.txt'), 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const f = line.split('\t');
  countries.set(f[0], f[4]);
}
const admin1 = new Map<string, string>();
for (const line of readFileSync(join(dir, 'admin1CodesASCII.txt'), 'utf8').split('\n')) {
  if (!line) continue;
  const f = line.split('\t');
  admin1.set(f[0], f[2]);
}

interface Row { name: string; cc: string; a1: string; lat: number; lon: number; pop: number; tz: string; fcode: string }
const rows: Row[] = [];
for (const line of readFileSync(join(dir, 'cities15000.txt'), 'utf8').split('\n')) {
  if (!line) continue;
  const f = line.split('\t');
  rows.push({ name: f[2], cc: f[8], a1: f[10], lat: Number(f[4]), lon: Number(f[5]), pop: Number(f[14]), tz: f[17], fcode: f[7] });
}
rows.sort((a, b) => b.pop - a.pop);

const picked = new Map<string, Row>();
const add = (r: Row) => {
  const name = RENAME[r.name] ?? r.name;
  if (!name) return;
  const k = `${name}|${r.cc}|${r.a1}`;
  if (!picked.has(k)) picked.set(k, { ...r, name });
};
const count = new Map<string, number>();
for (const r of rows) {
  const n = PER_COUNTRY[r.cc];
  if (!n || (count.get(r.cc) ?? 0) >= n) continue;
  // 行政区片区（PPLX）不算单独的城市
  if (r.fcode === 'PPLX') continue;
  if (RENAME[r.name] === '') continue;
  count.set(r.cc, (count.get(r.cc) ?? 0) + 1);
  add(r);
}
for (const want of ALSO) {
  const [name, cc, a1] = want.split('|');
  const r = rows.find((x) => (x.name === name || RENAME[x.name] === name) && x.cc === cc && x.a1 === a1);
  if (!r) throw new Error(`GeoNames 里没找到 ${want}`);
  add(r);
}

const tzs: string[] = [];
const ccs: string[] = [];
const out = [...picked.values()].sort((a, b) => b.pop - a.pop).map((r) => {
  if (!tzs.includes(r.tz)) tzs.push(r.tz);
  if (!ccs.includes(r.cc)) ccs.push(r.cc);
  // 美、加、澳、英显示州 / 省（同名城市多），别的国家只显示国家
  const region = ['US', 'CA', 'AU', 'GB'].includes(r.cc) ? admin1.get(`${r.cc}.${r.a1}`) || '' : '';
  return [r.name, region, ccs.indexOf(r.cc), Math.round(r.lat * 1e4) / 1e4, Math.round(r.lon * 1e4) / 1e4, tzs.indexOf(r.tz)];
});
const file = join(import.meta.dirname, '..', 'src', 'cities.json');
writeFileSync(
  file,
  `${JSON.stringify({ source: 'GeoNames (geonames.org), CC BY 4.0', countries: ccs.map((c) => [c, countries.get(c)]), timezones: tzs, cities: out })}\n`
);
console.log(`写好 ${out.length} 个城市、${ccs.length} 个国家、${tzs.length} 个时区 → ${file}`);
