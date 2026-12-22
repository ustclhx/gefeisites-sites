// 在 Node 里按浏览器里的方式装好计分代码（tools/charisma-quiz/src/core.js）和题库（tools/charisma-quiz/quiz.json），给构建和测试用。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TOOL_DIR = join(import.meta.dirname, '..', 'tools', 'charisma-quiz');
export const CORE_FILE = join(TOOL_DIR, 'src', 'core.js');
export const APP_FILE = join(TOOL_DIR, 'src', 'app.js');
export const QUIZ_FILE = join(TOOL_DIR, 'quiz.json');

export type Style = 'warm' | 'focus' | 'authority' | 'spark';
export interface Quiz {
  version: string;
  styles: Style[];
  tie_order: Style[];
  scoring: string;
  questions: { q: string; options: { t: string; w: Partial<Record<Style, number>> }[] }[];
  results: Record<Style, { name: string; title: string; tagline: string; summary: string; strengths: string[]; tips: string[]; blend: string }>;
}
export interface Score {
  points: Record<Style, number>;
  order: Style[];
  primary: Style;
  secondary: Style;
  shares: Record<Style, number>;
}
export interface Core {
  points(quiz: Quiz, answers: number[]): Record<Style, number>;
  score(quiz: Quiz, answers: number[]): Score;
  complete(quiz: Quiz, answers: unknown): boolean;
  encode(quiz: Quiz, answers: number[]): string;
  decode(quiz: Quiz, code: string): number[] | null;
}

export const loadQuiz = (): Quiz => JSON.parse(readFileSync(QUIZ_FILE, 'utf8')) as Quiz;
export const loadCore = (): Core => new Function(`${readFileSync(CORE_FILE, 'utf8')}\nreturn CharismaCore;`)() as Core;

/** 首页示例结果卡用的答案：前 8 题选 Spark、后 6 题选 Warm（Spark 为主、Warm 为辅） */
export const sampleAnswers = (quiz: Quiz): number[] => quiz.questions.map((q, i) => q.options.findIndex((o) => (o.w[i < 8 ? 'spark' : 'warm'] ?? 0) === 3));
