# 让 AI 搜索读得到、信得过（GEO）：每个新站上线前必过

机械能判断的都由 `shared/checks/geo-check.ts` 守着（`npm run check:geo -- --base <站点根网址> --site <域名>`），这里只写它查不了的部分。新站第一次发布后、放开收录或对外交卷前跑一遍，全部通过才算过；检查结果写进上线验收记录。

## 每站要写的 `sites/<域名>/checks/geo.json`

```
{ "long_term": true, "pages": [{ "path": "/", "facts": ["核心定位短语", "关键数字", "价格"] }] }
```

- `pages`：首页和核心工具页 / 价格页。`facts` 写这一页最要紧、必须让 AI 直接读到的原文片段：产品定位、量化参数、对比表里的关键格、完整价格（有价格的站每个档位都写）。首页至少一条。
- `long_term`：要持续运营、变现的站写 true，会多查 /changelog 和 sameAs。

## 检查守着的（不再另写文字规则）

- robots.txt 不禁三类 AI 爬虫：搜索索引（OAI-SearchBot、Claude-SearchBot、PerplexityBot、Googlebot、Bingbot、DuckDuckBot）、用户触发（ChatGPT-User、Claude-User、Perplexity-User）、预训练（CCBot、GPTBot、ClaudeBot、Google-Extended）；CCBot、GPTBot、ChatGPT-User、Claude-User 打开首页都是 200。
- 去掉 `<script>` 后的纯 HTML 里有 geo.json 列的每条事实。
- H1 之后第一段第一句：不用空话开头，不用「best / ultimate / 最好 / 极速」这类自夸词，有数字或核心事实。
- 不用跳到页脚的脚注（`[1]`、上标链接）。
- 「Top N / Best N / 排行」榜单的第一项不是自己。
- 长期站：/changelog 返回 200、不 noindex、写了日期；首页 Organization 结构化数据的 sameAs 有站外 https 官方账号。

## 检查查不全、要自己守的

- **Cloudflare 不开一刀切的「禁止 AI 训练」类开关**（Block AI Bots、AI Labyrinth、托管 robots.txt 禁训练爬虫、Bot Fight Mode）。开了多数会让上面的 robots 或 UA 检查报错，但按 IP 识别的拦截用伪造 UA 测不出来，所以不开。
- **核心内容不藏起来**：定位、参数、对比表、价格不做成图片，不靠脚本请求后才出现，不做成拖动才显示的价格滑块。检查只核对 geo.json 列了的事实，没列的它看不到。
- **第一句结论前置**：直接写「这是什么、给谁用、关键数字」，和 URL、Title、H1 说的是同一件事。检查只能拦明显的空话和自夸词，写得好不好要自己读。
- **数字加场景代替形容词**：「3–6 个字母的词 1 秒内出最短路径」，不写「超快、强大」。正文全篇都这样写，不只第一句。
- **第三方来源紧贴主张句**：引用评测、数据时，链接直接放在那句话里，写清是谁、哪年。
- **不写自吹的 Top 10**：对比页按细分场景写各家长处，不设总排名；自己不排第一，也不在榜里混进自己。想进榜单就投稿到第三方评测站。
- **长期站的 /changelog 持续更新**：每次上线新功能、改了数据就加一条带日期的记录；sameAs 只放真实存在、会维护的官方账号。
