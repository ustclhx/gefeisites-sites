// 在 Node 里按浏览器里的方式装好计分代码（tools/charisma-quiz/src/core.js）和题库（tools/charisma-quiz/quiz.json），给构建、测试和 dev 脚本用。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TOOL_DIR = join(import.meta.dirname, '..', 'tools', 'charisma-quiz');
export const CORE_FILE = join(TOOL_DIR, 'src', 'core.js');
export const APP_FILE = join(TOOL_DIR, 'src', 'app.js');
export const CARD_FILE = join(TOOL_DIR, 'src', 'card.js');
export const QUIZ_FILE = join(TOOL_DIR, 'quiz.json');

export type Style = 'warm' | 'focus' | 'authority' | 'spark';
export interface Quiz {
  version: string;
  styles: Style[];
  tie_order: Style[];
  scoring: string;
  questions: { q: string; options: { t: string; w: Partial<Record<Style, number>> }[] }[];
  results: Record<Style, { name: string; title: string; tagline: string; summary: string; strengths: string[]; tips: string[]; blend: string }>;
  /** 构建时算好写进 script.js：每种风格在这套题里能拿到的最低、最高百分比（decode 用它拒绝不可能的结果码） */
}
export interface Score {
  points: Record<Style, number>;
  order: Style[];
  primary: Style;
  secondary: Style;
  shares: Record<Style, number>;
}
/** 结果页显示的全部内容：名次和四项百分比（没有答案） */
export interface Shown {
  order: Style[];
  primary: Style;
  secondary: Style;
  shares: Record<Style, number>;
}
export interface Flow {
  at(): number;
  answer(q?: number): number | undefined;
  begin(): void;
  choose(i: number, advance: boolean): void;
  next(): void;
  back(): void;
  stop(): void;
}
export interface Core {
  ranking(quiz: Quiz, p: Record<Style, number>): Style[];
  shares(quiz: Quiz, p: Record<Style, number>, order: Style[]): Record<Style, number>;
  points(quiz: Quiz, answers: number[]): Record<Style, number>;
  score(quiz: Quiz, answers: number[]): Score;
  complete(quiz: Quiz, answers: unknown): boolean;
  encode(quiz: Quiz, result: Pick<Score, 'order' | 'shares'>): string;
  decode(quiz: Quiz, code: string): Shown | null;
  reachable(quiz: Quiz): { points: Record<Style, number>; count: number }[];
  possible(quiz: Quiz): Record<string, true>;
  flow(n: number, opts: { render(at: number): void; finish(answers: number[]): void; later(fn: () => void): unknown; cancel(id: unknown): void }): Flow;
}

export const loadQuiz = (): Quiz => JSON.parse(readFileSync(QUIZ_FILE, 'utf8')) as Quiz;
export const loadCore = (): Core => new Function(`${readFileSync(CORE_FILE, 'utf8')}\nreturn CharismaCore;`)() as Core;

/** 首页示例结果卡用的答案：前 8 题选 Spark、后 6 题选 Warm（Spark 为主、Warm 为辅） */
export const sampleAnswers = (quiz: Quiz): number[] => quiz.questions.map((q, i) => q.options.findIndex((o) => (o.w[i < 8 ? 'spark' : 'warm'] ?? 0) === 3));
