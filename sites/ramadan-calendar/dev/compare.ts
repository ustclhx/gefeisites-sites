// 和独立来源对照：本站（adhan）vs PrayTimes.js 参考实现（praytimes.org，运行时下载到临时目录，不进仓库）vs aladhan.com 公开接口。
// 用法：node sites/ramadan-calendar/dev/compare.ts（要联网）
import { loadCore } from '../build/load.ts';

const core = loadCore();
const ptSrc = await (await fetch('http://praytimes.org/code/v2/js/PrayTimes.js')).text();
// eslint-disable-next-line no-new-func
const PrayTimes = new Function(`${ptSrc}; return PrayTimes;`)() as new (m: string) => { adjust(o: object): void; getTimes(d: number[], c: number[], tz: number, dst: number, f: string): Record<string, string> };
const cases = [
  { city: 'New York', lat: 40.7143, lon: -74.006, tz: 'America/New_York', off: -5, method: 'isna', pt: 'ISNA', al: 2, madhab: 'shafi' },
  { city: 'New York', lat: 40.7143, lon: -74.006, tz: 'America/New_York', off: -5, method: 'isna', pt: 'ISNA', al: 2, madhab: 'hanafi' },
  { city: 'London', lat: 51.5085, lon: -0.1257, tz: 'Europe/London', off: 0, method: 'mwl', pt: 'MWL', al: 3, madhab: 'shafi' },
  { city: 'London', lat: 51.5085, lon: -0.1257, tz: 'Europe/London', off: 0, method: 'mwl', pt: 'MWL', al: 3, madhab: 'hanafi' },
];
const keys = [['fajr', 'Fajr'], ['sunrise', 'Sunrise'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']] as const;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
console.log('| 城市 | 方法 | 时刻 | 本站 | PrayTimes | 差 | aladhan | 差 |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
let worst = 0;
for (const c of cases) {
  const ours = core.timetable(c, c.method, c.madhab)[0];
  const p = new PrayTimes(c.pt);
  p.adjust({ asr: c.madhab === 'hanafi' ? 'Hanafi' : 'Standard' });
  const ref = p.getTimes([2027, 2, 8], [c.lat, c.lon], c.off, 0, '24h');
  const al = (await (await fetch(`https://api.aladhan.com/v1/timings/08-02-2027?latitude=${c.lat}&longitude=${c.lon}&method=${c.al}&school=${c.madhab === 'hanafi' ? 1 : 0}&timezonestring=${c.tz}`)).json()) as { data: { timings: Record<string, string> } };
  for (const [k, K] of keys) {
    if (c.madhab === 'hanafi' && k !== 'asr') continue;
    const o = core.formatTime(ours[k], c.tz, false);
    const d1 = mins(o) - mins(ref[k]);
    const d2 = mins(o) - mins(al.data.timings[K]);
    worst = Math.max(worst, Math.abs(d1));
    console.log(`| ${c.city} | ${core.METHODS[c.method].short}${c.madhab === 'hanafi' ? ' Hanafi' : ''} | ${K} | ${o} | ${ref[k]} | ${d1 > 0 ? '+' : ''}${d1} | ${al.data.timings[K]} | ${d2 > 0 ? '+' : ''}${d2} |`);
  }
}
console.log(`\n和 PrayTimes 参考实现最大相差 ${worst} 分钟`);
