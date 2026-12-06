import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fingerprint } from './layout.ts';
import type { Items } from './items.ts';

/** 上次拉取 / 推送时每个条目的指纹，记在 sites/<域名>/.sync.json，用来认出「引擎里被别人改过」。 */
export type Base = Record<string, string>;

export const readBase = (dir: string): Base => (existsSync(join(dir, '.sync.json')) ? (JSON.parse(readFileSync(join(dir, '.sync.json'), 'utf8')) as Base) : {});
export const writeBase = (dir: string, b: Base) =>
  writeFileSync(join(dir, '.sync.json'), `${JSON.stringify(Object.fromEntries(Object.entries(b).sort(([a], [c]) => a.localeCompare(c))), null, 2)}\n`);

export interface Plan {
  /** 仓库和引擎不一样、引擎自上次同步后没被动过：可以推 */
  push: string[];
  /** 引擎自上次同步后被别处改过、和仓库也不一样：先 pull 再改 */
  conflicts: string[];
  /** 引擎里有、仓库里没有（没被删过的新东西）：先 pull */
  engineOnly: string[];
  /** 仓库里删掉了、引擎自上次同步后没被动过的主题文件和游戏：推送时从引擎删掉（页面不自动删，下线页面要站长同意） */
  remove: string[];
}

/**
 * 推送前的三方对比：base = 上次同步时的指纹。
 * - 仓库 == 引擎：不用推
 * - 引擎 == base（引擎没被动过）：推仓库的
 * - 引擎 != base 且 != 仓库：引擎被 SEO Agent 等改过，冲突
 */
export function plan(local: Items, engine: Items, base: Base): Plan {
  const out: Plan = { push: [], conflicts: [], engineOnly: [], remove: [] };
  for (const [key, v] of local) {
    const l = fingerprint(v);
    if (!engine.has(key)) {
      out.push.push(key);
      continue;
    }
    const e = fingerprint(engine.get(key));
    if (e === l) continue;
    if (base[key] && e === base[key]) out.push.push(key);
    else out.conflicts.push(key);
  }
  for (const key of engine.keys()) {
    if (local.has(key) || key.startsWith('game:new:')) continue;
    const removable = key.startsWith('theme:') || key.startsWith('game:');
    if (removable && base[key] && base[key] === fingerprint(engine.get(key))) out.remove.push(key);
    else out.engineOnly.push(key);
  }
  return out;
}

/**
 * 拉取时的三方对比：只拿「引擎自上次同步后变了」的条目；仓库里还没推的修改不覆盖；两边都改了的列进 both 让人合并。
 * 返回要写回仓库的 key（take）和更新后的指纹（base 原地更新）。
 */
export function pullPlan(local: Items, engine: Items, base: Base): { take: string[]; both: string[] } {
  const take: string[] = [];
  const both: string[] = [];
  for (const [k, v] of engine) {
    const e = fingerprint(v);
    if (base[k] === e) continue;
    const l = local.has(k) ? fingerprint(local.get(k)) : undefined;
    if (l === e) {
      base[k] = e;
      continue;
    }
    if (l !== undefined && base[k] && l !== base[k]) {
      both.push(k);
      continue;
    }
    take.push(k);
    base[k] = e;
  }
  return { take, both };
}
