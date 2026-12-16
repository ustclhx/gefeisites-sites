// 在 Node 里按浏览器里的方式装好 adhan 和 src/core.js（工具脚本也是这样拼起来的），给构建和测试用。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// adhan 的 package.json 没导出 bundles 路径，按仓库根目录的 node_modules 找
const ADHAN_DIR = join(import.meta.dirname, '..', '..', '..', 'node_modules', 'adhan');
export const ADHAN_FILE = join(ADHAN_DIR, 'lib', 'bundles', 'adhan.umd.min.js');
export const ADHAN_LICENSE_FILE = join(ADHAN_DIR, 'LICENSE');
export const ADHAN_VERSION = (JSON.parse(readFileSync(join(ADHAN_DIR, 'package.json'), 'utf8')) as { version: string }).version;
export const CORE_FILE = join(import.meta.dirname, '..', 'src', 'core.js');

/** adhan 的 UMD 包装成局部变量（不往全局挂），后面接 core.js：工具脚本和这里用的是同一段 */
export function coreBundle(): string {
  const adhan = readFileSync(ADHAN_FILE, 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/m, '');
  return `var adhan = (function () { var exports = {}, module = { exports: exports };\n${adhan}\nreturn module.exports; })();\n${readFileSync(CORE_FILE, 'utf8')}`;
}

export interface Row { day: number; date: { y: number; m: number; d: number }; fajr: Date; sunrise: Date; dhuhr: Date; asr: Date; maghrib: Date; isha: Date }
export interface Core {
  START: { y: number; m: number; d: number };
  DAYS: number;
  HIJRI_YEAR: number;
  METHODS: Record<string, { label: string; short: string; angles: string }>;
  METHOD_ORDER: string[];
  MADHABS: Record<string, string>;
  defaultMethod(cc: string): string;
  defaultMadhab(cc: string): string;
  dayDate(i: number): { y: number; m: number; d: number };
  timetable(city: { lat: number; lon: number }, method: string, madhab: string): Row[];
  formatTime(d: Date, tz: string, h12: boolean): string;
  formatDate(dt: { y: number; m: number; d: number }): string;
  formatLongDate(dt: { y: number; m: number; d: number }): string;
  duration(a: Date, b: Date): string;
  zonedMidnight(dt: { y: number; m: number; d: number }, tz: string): number;
  cityLabel(name: string, region: string, cc: string, country: string): string;
  tzLabel(cityName: string, tz: string, cc: string): string;
  shareQuery(s: { city: string; method: string; madhab: string; h12: boolean; defaultMethod: string; defaultMadhab: string; cityPage: boolean; guessed: boolean }): string;
  readQuery(search: string): { city: string; method: string; madhab: string; clock: string };
  settingsFor(query: { method: string; madhab: string; clock: string }, prefs: { asr?: string; clock?: string; method?: string }, cc: string): { method: string; madhab: string; h12: boolean };
  slugify(s: string): string;
  foldLine(line: string): string;
  buildIcs(o: { rows: Row[]; cityName: string; cityId: string; method: string; madhab: string; host: string; siteName: string; now?: Date }): string;
}

export function loadCore(): Core {
  return new Function(`${coreBundle()}\nreturn RamadanCore;`)() as Core;
}
