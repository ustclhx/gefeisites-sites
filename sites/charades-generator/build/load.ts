// 读词库（src/words/*.txt，写法见那里的 README）和工具里的纯逻辑（core.js、pdf.js），给构建、测试和 dev 脚本用。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SITE = join(import.meta.dirname, '..');
export const TOOL_SRC = join(SITE, 'tools', 'charades', 'src');

export const THEMES = ['movies', 'animals', 'actions', 'disney', 'christmas', 'halloween', 'sports', 'jobs'] as const;
export const LEVELS = ['easy', 'medium', 'hard', 'funny'] as const;
export const AUDIENCES = ['kids', 'teens', 'adults', 'family'] as const;
export type Theme = (typeof THEMES)[number];
export type Level = (typeof LEVELS)[number];
export type Audience = (typeof AUDIENCES)[number];

export interface Entry {
  word: string;
  emoji: string;
  levels: Level[];
  audiences: Audience[];
  themes: Theme[];
}
/** 浏览器里用的紧凑写法：[词, emoji, 难度位, 人群位, 主题位] */
export type Packed = [string, string, number, number, number];
export interface Filter { aud: string; level: string; theme: string; pic: boolean }
export interface State {
  f: Filter; len: number; teams: { n: string; s: number }[]; turn: number; used: number[]; word: number;
  phase: 'free' | 'ready' | 'run' | 'pause' | 'time' | 'over'; left: number; got: number[]; passed: number[]; page: string;
}
export interface Core {
  AUD: Record<Audience, number>; THEME: Record<Theme, number>; LEVEL: Record<Level, number>; LENGTHS: number[];
  pool(w: Packed[], f: Filter): number[];
  left(w: Packed[], s: State): number[];
  draw(w: Packed[], s: State, rand?: () => number): number;
  reshuffle(w: Packed[], s: State): void;
  sample(w: Packed[], f: Filter, n: number, rand?: () => number): number[];
  fresh(): State; start(s: State): void; got(s: State): void; pass(s: State): void; adjust(s: State, team: number, by: number): void;
  restart(s: State): void; nextTurn(s: State): void; newGame(s: State): State; winner(s: State): number;
  save(s: State, bank: string): string; load(text: string | null, bank: string, count: number): State | null;
}
export interface Pdf {
  make(o: { paper: 'letter' | 'a4'; site: string; title: string; cards: { word: string; label: string; image?: string }[]; images?: Record<string, { w: number; h: number; rgb: Uint8Array; alpha: Uint8Array; flate: boolean }> }): Uint8Array;
  fit(t: string, w: number, h: number): { size: number; lines: string[] };
  width(t: string, size: number): number;
  PER_PAGE: number; PAPER: Record<'letter' | 'a4', [number, number]>; MARGIN: number; PAD: number; COLS: number;
}
const evalJs = <T>(file: string, name: string) => new Function(`${readFileSync(join(TOOL_SRC, file), 'utf8')}\nreturn ${name};`)() as T;
export const loadCore = () => evalJs<Core>('core.js', 'CharadesCore');
export const loadPdf = () => evalJs<Pdf>('pdf.js', 'CharadesPdf');

/** 「词 emoji!」：emoji 和 ! 都可以没有（v 标志要用 RegExp 写，tsconfig 的目标还是 ES2023） */
const ITEM = new RegExp('^(.*?)\\s*(\\p{RGI_Emoji})?(!)?$', 'v');
const A: Record<string, Audience> = { k: 'kids', t: 'teens', a: 'adults', f: 'family' };
export function parseWords(theme: Theme, text: string): Entry[] {
  const out: Entry[] = [];
  let head: { level: Level; audiences: Audience[]; themes: Theme[] } | null = null;
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const h = /^\[([^\]]+)\]$/.exec(line);
    if (h) {
      const [level, aud, extra = ''] = h[1].split('|').map((s) => s.trim());
      const themes = [theme, ...extra.split(/\s+/).filter(Boolean)] as Theme[];
      if (!LEVELS.slice(0, 3).includes(level as 'easy') || !/^[ktaf]+$/.test(aud) || themes.some((t) => !THEMES.includes(t))) throw new Error(`${theme}.txt 的段头写错了：${line}`);
      head = { level: level as Level, audiences: [...aud].map((c) => A[c]), themes };
      continue;
    }
    if (!head) throw new Error(`${theme}.txt 第一行要是 [难度 | 人群]`);
    for (const item of line.split(';').map((s) => s.trim()).filter(Boolean)) {
      const m = ITEM.exec(item)!;
      out.push({ word: m[1], emoji: m[2] ?? '', levels: m[3] ? [head.level, 'funny'] : [head.level], audiences: head.audiences, themes: head.themes });
    }
  }
  return out;
}
export const loadWords = (): Entry[] => THEMES.flatMap((t) => parseWords(t, readFileSync(join(SITE, 'src', 'words', `${t}.txt`), 'utf8')));
export function pack(words: Entry[], core = loadCore()): Packed[] {
  const bits = <K extends string>(map: Record<K, number>, keys: K[]) => keys.reduce((n, k) => n | map[k], 0);
  return words.map((w) => [w.word, w.emoji, bits(core.LEVEL, w.levels), bits(core.AUD, w.audiences), bits(core.THEME, w.themes)]);
}
