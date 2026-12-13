import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const site = join(import.meta.dirname, '..', 'sites', 'wordladdersolver.org');
type Search = (start: string, target: string, set: Set<string>, skip: Set<string>) => string[][];

function core(tool: string) {
  const source = readFileSync(join(site, 'tools', tool, 'script.js'), 'utf8');
  const block = source.match(/^\/\/ ---- ladder core [\s\S]*?^\/\/ ---- end ladder core ----$/m);
  assert.ok(block, `找不到 ${tool} 的 ladder core 标记`);
  return block[0];
}

const solver = core('word-ladder-solver');
const search: Search = new Function(solver + '\nreturn shortestRoutes;')();

test('两个解题工具使用相同的 ladder core', () => {
  assert.equal(core('poople-solver'), solver, '请同步更新两个工具的 ladder core');
});

// 旧版单向搜索原样保留，独立核对每条路线及截取前 12 条时的顺序。
const original: Search = new Function(`
var MAX_ROUTES = 12;
function shortestRoutes(start, target, set, skip) {
  if (start === target) return [[start]];
  var dist = new Map([[start, 0]]);
  var preds = new Map();
  var frontier = [start];
  var found = false;
  while (frontier.length && !found) {
    var next = [];
    for (var f = 0; f < frontier.length; f++) {
      var w = frontier[f];
      for (var i = 0; i < w.length; i++) {
        for (var c = 97; c <= 122; c++) {
          var ch = String.fromCharCode(c);
          if (ch === w[i]) continue;
          var n = w.slice(0, i) + ch + w.slice(i + 1);
          if (!set.has(n) || (skip.has(n) && n !== target)) continue;
          if (!dist.has(n)) {
            dist.set(n, dist.get(w) + 1);
            preds.set(n, [w]);
            next.push(n);
            if (n === target) found = true;
          } else if (dist.get(n) === dist.get(w) + 1) {
            preds.get(n).push(w);
          }
        }
      }
    }
    frontier = next;
  }
  if (!found) return [];
  var routes = [];
  (function walk(w, tail) {
    if (routes.length >= MAX_ROUTES) return;
    if (w === start) { routes.push([start].concat(tail)); return; }
    var ps = preds.get(w);
    for (var k = 0; k < ps.length && routes.length < MAX_ROUTES; k++) walk(ps[k], [w].concat(tail));
  })(target, []);
  return routes;
}
return shortestRoutes;
`)();

function words(name: string): string[] {
  return JSON.parse(readFileSync(join(site, 'data', 'words', name + '.json'), 'utf8')).value;
}

function compare(start: string, target: string, set: Set<string>, skip = new Set<string>()) {
  const expected = original(start, target, set, skip);
  assert.deepEqual(search(start, target, set, skip), expected, `${start} → ${target}，跳过 ${[...skip]}`);
  return expected;
}

for (let len = 3; len <= 7; len++) {
  test(`${len} 字母真实词库的路线、顺序与旧版一致`, () => {
    let seed = 20261213 + len;
    function pick(list: string[]) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return list[Math.floor(seed / 2 ** 32 * list.length)];
    }
    const list = words('len' + len);
    const set = new Set(list);
    for (let i = 0; i < 300; i++) {
      const start = pick(list), target = pick(list);
      const skip = i % 3 === 0 ? new Set([pick(list), target]) : new Set<string>();
      compare(start, target, set, skip);
    }
    const word = pick(list);
    compare(word, word, set);
    // 禁用所有中间词，起终点至少相差两个字母。
    const far = list.find(w => w[0] !== word[0] && w[1] !== word[1])!;
    compare(word, far, set, set);
    compare('z'.repeat(len), word, set);
  });
}

for (const [start, target] of [['stone', 'money'], ['winter', 'summer'], ['charge', 'comedo']]) {
  test(`${start} → ${target} 的常用词、完整词库与跳过中间词`, () => {
    for (const prefix of ['common', 'len']) {
      const set = new Set(words(prefix + start.length));
      const routes = compare(start, target, set);
      if (routes.length) compare(start, target, set, new Set([routes[0][1], target]));
    }
  });
}
