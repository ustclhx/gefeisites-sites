// 1～5 词词频：抓本地页面，取访客看得到的正文，列出每种长度最常见的词组和主词密度。
// 密度 = 主词出现次数 × 主词词数 ÷ 总词数（只数字母词，1～2 位的数字不算词）。
// 用法：node sites/charades-generator/dev/wordfreq.ts [网址，默认 http://localhost:5451/] [主词，默认 "charades generator"]
const key = (process.argv[3] || 'charades generator').toLowerCase();

import { get, localBase } from './local.ts';

const STOP = new Set('a an the and or of to in on for at by with from is are be it its as that this your you we our not can if so than then there their them they he she his her was were will would has have had do does did but all any each more most some such no nor too very just also into over after before about up out how when which what who why where'.split(' '));

export function visibleText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, ' ')
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;|’/g, "'")
    .replace(/&[a-z]+;/g, ' ');
}

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'’-]*/g) || [])
    .map((t) => t.replace(/['’]s$/, '').replace(/['’-]+$/, ''))
    .filter((t) => t && t !== 'am' && t !== 'pm' && !/^\d+(h|m)$/.test(t) && !/^\d{1,2}$/.test(t) || /^20\d\d$/.test(t));
}

export function report(words: string[], keyPhrase: string) {
  const total = words.filter((w) => /[a-z]/.test(w)).length;
  const kp = keyPhrase.split(' ');
  let hits = 0;
  for (let i = 0; i + kp.length <= words.length; i++) if (kp.every((k, j) => words[i + j] === k)) hits++;
  const grams: string[] = [];
  for (let n = 1; n <= 5; n++) {
    const c = new Map<string, number>();
    for (let i = 0; i + n <= words.length; i++) {
      const g = words.slice(i, i + n);
      if (n === 1 && (STOP.has(g[0]) || !/[a-z]/.test(g[0]))) continue;
      if (n > 1 && (STOP.has(g[0]) || STOP.has(g[n - 1]))) continue;
      const k = g.join(' ');
      c.set(k, (c.get(k) || 0) + 1);
    }
    const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    grams.push(`| ${n} 词 | ${top.map(([k, v]) => `${k} (${v})`).join('，')} |`);
  }
  return { total, hits, density: (hits * kp.length * 100) / total, grams };
}

if (import.meta.main) {
  const at = new URL(process.argv[2] || 'http://localhost:5451/');
  const html = await (await get(localBase(at.origin) + at.pathname)).text();
  const guide = /<article class="guide[^"]*">[\s\S]*?<\/article>/i.exec(html)?.[0] || '';
  const others = ['charades word generator', 'charades ideas', 'charades words', 'kids charades', 'movie charades', 'christmas charades'];
  for (const [name, part] of [['整页（访客看得到的全部文字）', html], ['工具下方的指南（正文 + 示例图说明 + FAQ + 相关链接）', guide]] as const) {
    if (!part) continue;
    const words = tokens(visibleText(part));
    const r = report(words, key);
    console.log(`\n### ${name}：${r.total} 词，「${key}」${r.hits} 次，密度 ${r.density.toFixed(2)}%；次词：${others.map((o) => `${o} ${report(words, o).hits}`).join('、')}\n\n| 长度 | 最常见 |\n| --- | --- |\n${r.grams.join('\n')}`);
  }
}
