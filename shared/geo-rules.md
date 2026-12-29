# 让 AI 搜索读得到、信得过（GEO）：每个新站上线前必过

机械能判断的都由 `shared/checks/geo-check.ts` 守着（`npm run check:geo -- --base <站点根网址> --site <域名>`），这里只写它查不了的部分。新站第一次发布后、放开收录或对外交卷前跑一遍，全部通过才算过；检查结果写进上线验收记录。

## 每站要写的 `sites/<域名>/checks/geo.json`

```
{ "long_term": true, "pages": [{ "path": "/", "facts": ["核心定位短语", "关键数字", "价格"] }] }
```

- `pages`：首页和核心工具页 / 价格页 / 对比页，一个都不漏。`facts` 写这一页必须让 AI 直接读到的原文片段，**第一条是这一页的核心定位**（要出现在首段第一句），后面是量化参数、对比表里的关键格、完整价格（每个档位都写）。每页至少一条，不能为空。
- `long_term`：必填。要持续运营、变现的站写 true，会多查 /changelog 和 sameAs。
- 脚本只能核对列了的；列没列全靠自己对照页面核对。

## 检查守着的（不再另写文字规则）

- robots.txt（按 RFC 9309 解析）对首页、geo.json 列的页面和长期站的 /changelog（请求的地址和跳转后实际落到的地址都查），不禁三类 AI 爬虫：搜索索引（OAI-SearchBot、Claude-SearchBot、PerplexityBot、Googlebot、Bingbot、DuckDuckBot）、用户触发（ChatGPT-User、Claude-User、Perplexity-User）、预训练（CCBot、GPTBot、ClaudeBot、Google-Extended）。站点必须有 text/plain 的 robots.txt，回来的是 HTML 缺页或验证页也报错。要查的页面跳到站外也报错。
- 每类都有爬虫实际打开首页是 200：OAI-SearchBot、PerplexityBot、ChatGPT-User、Claude-User、CCBot、GPTBot。
- 去掉脚本、模板、`<head>`、隐藏内容（hidden、aria-hidden、行内 display:none）和默认收起的 `<details>` 内容后，正文里有 geo.json 列的每条事实。
- H1 之后第一段（不算侧栏、导航、页头页脚里的段落）第一句：含这一页的核心定位（facts 第一条），不用空话开头，不用「best / ultimate / 最好 / 极速」这类自夸词。
- 不用跳到页尾的脚注：编号锚点链接、`role="doc-noteref"`、段落自身文字里的 `[1]`。
- 「Top N / Best N / 排行」榜单里（列表条目、表格行、下级小标题）按条目名字找不到自己的站名或域名。
- 长期站：/changelog 返回 200、没跳到别处或站外、响应头和 meta 都不 noindex、H1 是更新日志、正文（不算页头页脚侧栏和隐藏内容）至少一条带真实日期、写了改动的记录；首页代表本站的 Schema.org Organization（url 或 @id 解析后在本站）的 sameAs 至少有一个 GitHub、X、YouTube 等平台上的账号页。

## 检查查不全、要自己守的

- **Cloudflare 不开一刀切的「禁止 AI 训练」类开关**：AI 爬虫访问策略三类（搜索、用户触发、训练）都不设拦截，不开托管 robots.txt 禁训练爬虫、AI Labyrinth、Bot Fight Mode。托管 robots.txt 加的禁令会被上面的 robots 检查报出来；按 IP 识别的拦截用伪造 UA 测不出来，上线时用引擎的 `ai_crawlers` 工具读 Cloudflare 实际设置核对：只有返回里 `cloudflare` 为 true、`cf_settings` 读到了内容，才算核对过；读不到（令牌权限不够、返回 `cloudflare: false` 或 `cf_settings: null`）或没覆盖到某一项时，到 Cloudflare 控制台逐项看三类 AI 爬虫访问策略、托管 robots.txt、AI Labyrinth、Bot Fight Mode。核对结果和核对方式写进上线验收记录。
- **核心内容不藏起来**：定位、参数、对比表、价格不做成图片，不靠脚本请求后才出现，不做成拖动才显示的价格滑块。检查只核对 geo.json 列了的事实，没列的它看不到。
- **第一句结论前置**：直接写「这是什么、给谁用、关键数字」，和 URL、Title、H1 说的是同一件事。检查只能拦明显的空话和自夸词，写得好不好要自己读。
- **数字加场景代替形容词**：「3–6 个字母的词 1 秒内出最短路径」，不写「超快、强大」。正文全篇都这样写，不只第一句。
- **第三方来源紧贴主张句**：引用评测、数据时，链接直接放在那句话里，写清是谁、哪年。
- **不写自吹的 Top 10**：对比页按细分场景写各家长处，不设总排名，自己不进榜。想进榜单就投稿到第三方评测站。
- **sameAs 的账号是真的**：只放本站真实存在、会维护的官方账号，脚本看不出账号归属；平台名单之外的官方身份页（如应用商店开发者页）脚本不认，自己核对。

### 脚本的已知边界（遇到要人工看）

文字类判断是启发式的，下面这些写法脚本可能判错，上线时照着页面人工核对一遍：
- 首句断句：第二句用小写字母开头时会被并进第一句，核心定位其实写在第二句也可能通过。
- 自吹榜单：按站名或域名的子串比，名字相近的别家（如 AcmeSoft 之于 Acme）会误报；排名列带奖牌、品牌在第二格，或条目只写「我们的工具」、链接指回本站的，可能漏报。
- 脚注：用 †、*、包在 `<sup>` 里的 `[1]` 这类写法可能漏报；代码说明里的 `scores[1]` 可能误报。
- 官方账号页：YouTube 句柄统一按 3–30 个字符判断，平台对纯汉字、韩文等句柄的长度另有规定（如汉字 1–10 字），这类句柄可能误报或漏报，照平台规则人工看。
- 隐藏内容：只认 HTML 属性和行内样式，样式表或脚本造成的隐藏、需要交互才出现的内容看不出来；`aria-hidden` 的内容按看不见算。
- **长期站的 /changelog 持续更新**：每次上线新功能、改了数据就加一条带日期的记录。
