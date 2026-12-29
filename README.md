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
  data/<集合>/<键>.json  公共存储（题库、每日题）
  .sync.json       上次同步时每一项的指纹，推送时靠它认出引擎里被别处改过的内容
sites/<目录>/brand.json  域名还没定的站：目录名不是域名，站名和域名只写在这里（脚本按它认站，如 sites/charades-generator）。
                   写了 local_only 的还在本地 Demo 阶段：push / pull 只肯对本机引擎动它，平时用它自己的 dev/publish-local.ts
shared/            几个站共用的东西
scripts/           推送和拉取脚本
```

素材（图片）用引擎的 asset_put 上传，不在仓库里同步。

## 怎么改一个站

1. `npm run pull -- <域名>`：先把引擎里的现状拉回来，`git diff` 看有没有别处（比如 SEO Agent）改过的，有就先提交。
2. 改仓库里的文件。
3. `npm run push -- <域名> --dry-run` 看要推哪些，再去掉 `--dry-run` 推。只写到引擎草稿，不发布。
   引擎里有仓库没有的改动时脚本会停下，让你先 pull。
4. 用引擎的 preview 看效果、check 体检，站长同意后再 publish。
5. 提交。

## 引擎地址和令牌

脚本要引擎地址：设环境变量 `GEFEISITES_ENGINE`，或写进仓库根目录的 `.env`（不提交，格式见 `.env.example`）。

脚本还要一个引擎的 MCP 令牌，**从不写进仓库**：
- 本机：macOS 钥匙串里服务名为 `gefeisites-mcp-token` 的通用密码；
- 别的机器：环境变量 `GEFEISITES_MCP_TOKEN`。

合并前的检查会拦下任何像令牌的字符串和 `.env` 文件（`npm run check:secrets`）。

## 检查

每个合并请求自动跑：`npm run typecheck`、`npm test`、`npm run check:secrets`。
