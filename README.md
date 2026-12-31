# gefeisites-sites

建站引擎上所有网站的源码。改网站以这个仓库为准。

## 目录

```
sites/<域名>/
  site.json        站名、语言、类型、简报、设置（不含任何密钥）
  theme/           模板（*.html、partials/）、style.css、script.js
  pages/           每个页面一个 .md：开头 --- 之间是 JSON（标题、描述、类型、content…），之后是 Markdown 正文；/ 是 index.md
  tools/<key>/     在线工具：tool.json（名字、第三方库）、index.html、script.js、style.css
  games/games.json 游戏资料（地址、来源、封面）
  data/<集合>/<键>.json  站内数据（搜索索引、题库、每日题），没有草稿，推上去正式站立刻生效
  .sync.json       上次同步时每一项的指纹，推送时靠它认出引擎里被别处改过的内容
shared/            几个站共用的东西
scripts/           推送草稿、推送站内数据和拉取的脚本
```

素材（图片）用引擎的 asset_put 上传，不在仓库里同步。

## 怎么改一个站

1. `npm run pull -- <域名>`：先把引擎里的现状拉回来，`git diff` 看有没有别处（比如 SEO Agent）改过的，有就先提交。
2. 改仓库里的文件。
3. **推草稿**：`npm run push -- <域名> --dry-run` 看要推哪些，再去掉 `--dry-run` 推。只写草稿，不发布；`data/` 的改动只列出来，不推。
   站点设置里少数开关例外（如暂停收款 `pay_paused`、暂停 AI `ai_paused`），引擎存了就生效，不等发布。
   引擎里有仓库没有的改动时脚本会停下，让你先 pull。
4. **体检、发布**：用引擎的 preview 看效果、check 体检，站长同意后再 publish，等到返回 `published: true`。
5. **推站内数据**（第 3 步列出了 `data/` 改动才要）：`npm run push:data -- <域名>`，推上去正式站立刻生效。
   脚本会先向引擎确认草稿都已发布，再逐个打开数据里链到的正式站网址；没发布、打不开、确认不了都拒绝。
   链接在哪个字段登记在 `scripts/lib/push.ts` 的 `LINK_FIELDS`，没登记的集合不查链接（会写明）。
   游戏是打开正式站的游戏页核对的（名字、嵌入地址、封面）；删掉的游戏、页面上不显示的来源说明和备用嵌入地址核对不到。
6. 提交。

## 引擎地址和令牌

脚本要引擎地址：设环境变量 `GEFEISITES_ENGINE`，或写进仓库根目录的 `.env`（不提交，格式见 `.env.example`）。

脚本还要一个引擎的 MCP 令牌，**从不写进仓库**：
- 本机：macOS 钥匙串里服务名为 `gefeisites-mcp-token` 的通用密码；
- 别的机器：环境变量 `GEFEISITES_MCP_TOKEN`。

合并前的检查会拦下任何像令牌的字符串和 `.env` 文件（`npm run check:secrets`）。

## 检查

每个合并请求自动跑：`npm run typecheck`、`npm test`、`npm run check:secrets`。

新站上线前手动跑（要连到站点，不在合并检查里）：
- `npm run check:render -- --base <预览根网址> --states sites/<域名>/checks/states.json`：设计底线（shared/design-rules.md）。
- `npm run check:geo -- --base <站点根网址> --site <域名>`：AI 搜索读得到、信得过（shared/geo-rules.md），要先写 `sites/<域名>/checks/geo.json`。
