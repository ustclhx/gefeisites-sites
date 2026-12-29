// 对渲染出来的页面跑四项设计底线（shared/design-rules.md），引擎体检不查或查不全的：
//   1. 文字对比度：正文 4.5:1，大字（≥24px，或 ≥18.66px 且加粗）3:1
//   2. 触屏点击区：链接、按钮、输入框、summary 至少 44×44（行内正文链接除外）
//   3. 字号：正文段落和列表不小于 16px，任何可见文字不小于 12px
//   4. 按钮和导航链接的文字不换行、不被截断
//   5. 同一行相邻的可交互控件不挤在一起（间距 ≥ 8px）、竖直方向居中对齐
// 另外查手机 390 宽有没有横向滚动。浅色、深色各跑一遍。
// 用法：node shared/checks/render-check.ts <网址> [更多网址…]（预览链接也行）
import { chromium, type BrowserContext, type Page } from 'playwright';

export interface Problem {
  scheme: 'light' | 'dark';
  rule: string;
  where: string;
  detail: string;
}

/** 在页面里跑的检查（序列化后注入，不能引用外面的变量） */
function inPage(): { rule: string; where: string; detail: string }[] {
  const out: { rule: string; where: string; detail: string }[] = [];
  const parse = (c: string): number[] | null => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = (rgb: number[]) => {
    const f = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  // 背景：往上找第一个不透明的背景色（有背景图的不判）
  const bgOf = (el: Element | null): number[] | null => {
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') return null;
      const c = parse(s.backgroundColor);
      if (c && c[3] > 0.95) return c;
    }
    return [255, 255, 255, 1];
  };
  const name = (el: Element) => {
    const t = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `<${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? ` class="${el.className}"` : ''}>${t}`;
  };
  // 弹窗开着时，后面的页面点不到、也被盖住，只查弹窗里的
  const modal = document.querySelector('dialog:modal');
  const visible = (el: Element) => {
    if ((modal && !modal.contains(el)) || el.closest('[inert]')) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !el.closest('[hidden]');
  };

  // 1 + 3：有直接文字的元素
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent || !t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || !visible(el) || el.closest('script,style,noscript,[aria-hidden="true"]')) continue;
    seen.add(el);
    const s = getComputedStyle(el);
    const size = parseFloat(s.fontSize);
    const bold = Number(s.fontWeight) >= 700;
    const fg = parse(s.color);
    const bg = bgOf(el);
    if (fg && bg && fg[3] > 0.5) {
      const r = ratio(fg, bg);
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (r < need) out.push({ rule: '对比度', where: name(el), detail: `${r.toFixed(2)}:1，要求 ${need}:1` });
    }
    if (size < 12) out.push({ rule: '字号', where: name(el), detail: `${size}px，任何文字不小于 12px` });
    if (el.matches('p, li, dd, td') && el.closest('main') && !el.closest('.rung, .tool-msg, .stamp, small, figcaption') && size < 16)
      out.push({ rule: '字号', where: name(el), detail: `正文 ${size}px，不小于 16px` });
  }

  // 2：点击区
  for (const el of Array.from(document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]'))) {
    if (!visible(el)) continue;
    // 不给人点的隐藏元素（统计服务插的蜜罐链接这类：aria-hidden 且不进 Tab 顺序）不算
    if (el.closest('[aria-hidden="true"]') && el.getAttribute('tabindex') === '-1') continue;
    // 正文段落里的行内链接按 WCAG 例外处理
    if (el.matches('a') && el.closest('p, li, td, dd') && getComputedStyle(el).display === 'inline') continue;
    // 包在 <label> 里的复选框、单选框：点文字也能选中，按整个 label 的大小算
    const target = el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') ? el.closest('label')! : el;
    const r = target.getBoundingClientRect();
    if (r.width < 44 || r.height < 44) out.push({ rule: '点击区', where: name(el), detail: `${Math.round(r.width)}×${Math.round(r.height)}，要求至少 44×44` });
  }

  // 4：按钮和导航文字不换行、不截断
  for (const el of Array.from(document.querySelectorAll('button, [role=button], nav a, .btn'))) {
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
    // 只看按钮里的文字：按行的高度把文字片段的顶边归成几行（字母牌这类各自成块的内容不算换行）
    const tops: number[] = [];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (!t.textContent || !t.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      for (const rect of Array.from(range.getClientRects())) tops.push(rect.top);
    }
    tops.sort((x, y) => x - y);
    let lines = tops.length ? 1 : 0;
    for (let i = 1; i < tops.length; i++) if (tops[i] - tops[i - 1] > lh * 0.6) lines++;
    if (lines > 1 || el.scrollWidth > el.clientWidth + 1) out.push({ rule: '按钮换行', where: name(el), detail: lines > 1 ? `文字折成 ${lines} 行` : '文字被截断' });
  }

  // 5：同一行相邻的可交互控件——间距不小于 8px、竖直方向居中对齐（误差 4px 内）
  //   只看「看得见框」的控件（有边框或底色的按钮、输入框）和复选框标签；导航、页脚这类纯文字链接不算
  const controls = Array.from(document.querySelectorAll('button, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, label, .btn, [role=button]'))
    .filter((el) => visible(el) && !el.closest('label:not(:scope)') && !el.closest('nav'))
    .filter((el) => !(el.matches('label') && !el.querySelector('input[type=checkbox], input[type=radio]')))
    .filter((el) => !el.closest('[aria-hidden="true"]'));
  const boxed = (el: Element) => {
    const st = getComputedStyle(el);
    const bg = parse(st.backgroundColor);
    return (bg && bg[3] > 0.05) || parseFloat(st.borderTopWidth) > 0 || el.matches('label');
  };
  const rects = controls.filter(boxed).map((el) => ({ el, r: el.getBoundingClientRect() }));
  for (let i = 0; i < rects.length; i++)
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const a = rects[i];
      const b = rects[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const overlapY = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (overlapY < Math.min(a.r.height, b.r.height) * 0.5) continue; // 不在同一行
      if (b.r.left < a.r.right - 1) continue; // 只看 a 右边的 b
      // a 和 b 之间不能夹着别的控件
      const between = rects.some((c, k) => k !== i && k !== j && c.r.left >= a.r.right - 1 && c.r.right <= b.r.left + 1 && Math.min(c.r.bottom, a.r.bottom) - Math.max(c.r.top, a.r.top) > 0);
      if (between) continue;
      const gap = b.r.left - a.r.right;
      if (gap > 200) continue;
      const dy = Math.abs((a.r.top + a.r.bottom) / 2 - (b.r.top + b.r.bottom) / 2);
      if (gap < 8) out.push({ rule: '控件挤在一起', where: `${name(a.el)} ↔ ${name(b.el)}`, detail: `同一行相邻两个控件只隔 ${Math.round(gap)}px，至少 8px；要么拉开，要么分成两行` });
      if (dy > 4) out.push({ rule: '控件没对齐', where: `${name(a.el)} ↔ ${name(b.el)}`, detail: `同一行相邻两个控件竖直方向差 ${Math.round(dy)}px，要居中对齐（4px 内）或分成两行` });
    }

  // 手机横向滚动
  if (document.documentElement.scrollWidth > window.innerWidth + 1)
    out.push({ rule: '横向滚动', where: 'page', detail: `页面宽 ${document.documentElement.scrollWidth}px，视口 ${window.innerWidth}px` });
  return out;
}

/** 一个要检查的状态：打开 path，依次做 actions（点按钮、填字、勾选），再查 */
export interface State {
  name: string;
  path: string;
  actions?: ({ click: string } | { fill: [string, string] } | { check: [string, boolean] })[];
}

const fonts = new Map<string, Promise<{ body: Buffer; type: string }>>();
async function font(url: string, ua: string) {
  for (let i = 1; ; i++)
    try {
      const r = await fetch(url, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return { body: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || '' };
    } catch (e) { if (i === 3) throw e; }
}
/**
 * Google 字体每个文件只下一次，给这次检查的所有页面共用：每个页面各下一遍时，偶尔有字体请求一直不返回（实测 59 次打开里 1 次，
 * 卡住的全是 fonts.gstatic.com），页面等不到网络静下来就误报。只管字体，站点自己的请求照常走。
 */
export async function shareFonts(ctx: BrowserContext): Promise<void> {
  await ctx.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, async (route) => {
    const url = route.request().url();
    if (!fonts.has(url)) fonts.set(url, font(url, route.request().headers()['user-agent']));
    let f;
    try { f = await fonts.get(url)!; } catch { return route.abort(); }
    await route.fulfill({ body: f.body, contentType: f.type, headers: { 'access-control-allow-origin': '*' } });
  });
}

export async function checkPage(page: Page, url: string, scheme: 'light' | 'dark', actions: State['actions'] = []): Promise<Problem[]> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(url, { waitUntil: 'networkidle' });
  for (const a of actions || []) {
    if ('click' in a) await page.locator(a.click).first().click();
    else if ('fill' in a) await page.locator(a.fill[0]).first().fill(a.fill[1]);
    else if ('check' in a) await page.locator(a.check[0]).first().setChecked(a.check[1]);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(150);
  }
  const found = await page.evaluate(inPage);
  return found.map((p) => ({ scheme, ...p }));
}

// 用法：
//   node shared/checks/render-check.ts <网址> [更多网址…]
//   node shared/checks/render-check.ts --base <站点或预览根网址> --states sites/<域名>/checks/states.json
//     states.json 是 State[]：每个状态写打开哪一页、要点哪些按钮 / 填哪些字，检查点击之后的样子（跳过、恢复、切换选项……）
if (import.meta.main) {
  const argv = process.argv.slice(2);
  const targets: { label: string; url: string; actions?: State['actions'] }[] = [];
  const bi = argv.indexOf('--base');
  const si = argv.indexOf('--states');
  if (si >= 0) {
    if (bi < 0) {
      console.error('用 --states 时要同时给 --base（站点或预览的根网址，以 / 结尾）');
      process.exit(2);
    }
    const base = argv[bi + 1];
    const { readFileSync } = await import('node:fs');
    for (const st of JSON.parse(readFileSync(argv[si + 1], 'utf8')) as State[]) targets.push({ label: st.name, url: base + st.path.replace(/^\//, ''), actions: st.actions });
  }
  argv.forEach((a, i) => {
    if (a.startsWith('--') || argv[i - 1] === '--base' || argv[i - 1] === '--states') return;
    targets.push({ label: new URL(a).pathname + new URL(a).search, url: a });
  });
  if (!targets.length) {
    console.error('用法：node shared/checks/render-check.ts <网址> […]，或 --base <根网址> --states <states.json>');
    process.exit(2);
  }
  // 用本机装好的 Google Chrome（全新临时配置，不碰个人资料）；装了 Playwright 自带的 Chromium 可设 RENDER_CHECK_CHANNEL=chromium
  const channel = process.env.RENDER_CHECK_CHANNEL || 'chrome';
  const browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
  let total = 0;
  const sizes = [['手机', { width: 390, height: 844 }], ['电脑', { width: 1440, height: 900 }]] as const;
  // 四种组合（手机 / 电脑 × 浅 / 深）同时跑；每个状态用新的浏览器档案，站点存在本机的东西（比如玩到一半的局）不会带到下一个状态
  await Promise.all(sizes.flatMap(([label, viewport]) => (['light', 'dark'] as const).map(async (scheme) => {
    for (const t of targets) {
        const ctx = await browser.newContext({ viewport, hasTouch: label === '手机', isMobile: label === '手机' });
        await shareFonts(ctx);
        let problems: Problem[];
        try {
          problems = await checkPage(await ctx.newPage(), t.url, scheme, t.actions);
        } catch (e) {
          problems = [{ scheme, rule: '状态打不开', where: t.label, detail: `按 states 里的步骤操作失败：${(e as Error).message.split('\n')[0]}` }];
        }
        await ctx.close();
        total += problems.length;
        for (const p of problems) console.log(`${label} ${scheme === 'light' ? '浅色' : '深色'} ${t.label}  [${p.rule}] ${p.where} — ${p.detail}`);
    }
  })));
  await browser.close();
  if (total) {
    console.error(`共 ${total} 处不合规，改完再截图给设计师`);
    process.exit(1);
  }
  console.log(`设计底线全部通过（${targets.length} 个页面或状态）`);
  process.exit(0); // 浏览器关掉后驱动偶尔还占着进程不退出
}
