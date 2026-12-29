# MASuzuran 插件中心

<img src="site/favicon.png" width="64" alt="MASuzuran" />

这个仓库从 npm 自动发现 MASuzuran 插件，生成一份包含历史版本的 JSON 目录。MASuzuran 的插件市场读取这份目录，安装时由 MASuzuran 从配置的 npm 源下载指定版本并校验 SHA-512。网页只是目录的浏览界面，直接使用市场插件发布的同一套页面。

[打开官方市场](https://auto-masc-project.github.io/AUTO-MASC-Plugin-Center/) · [官方目录 JSON](https://auto-masc-project.github.io/AUTO-MASC-Plugin-Center/index.json)

## 在 MASuzuran 中使用

打开市场首页，选择「复制源地址」，将地址填入插件市场配置的 `search.endpoint`。网页与 MASuzuran 插件市场的界面一致，可以搜索、按分类筛选和查看「历史版本」，安装与更新仍在 MASuzuran 中进行。

`@auto-mas/` 下的包标记为「官方」。npm 只允许组织成员在 scope 下发布，MASuzuran 与网页都按包名判断，不依赖目录内容。

支持新版目录的 MASuzuran 默认使用官方源。正式数据中心文件就绪后，为宿主设置 `MASC_MARKET_DATA_CENTER_URL` 指向固定公开下载地址，默认模式会先访问数据中心，失败时在同一次刷新使用官方 Pages。明确填写的第三方目录独立工作。

## 插件怎样进入目录

- 发布到公共 npm，包名为 `auto-mas-plugin-<名称>` 或 `@scope/auto-mas-plugin-<名称>`。
- 在希望展示的每个发行版本的 `package.json` 中加入完整关键词 `auto-mas-plugin`，使用精确语义化版本号。
- `mas` 可省略。设置 `mas.hidden: true` 会隐藏该版本，npm 弃用的版本保留并标明原因。
- 社区插件上架前先读[上架规范](docs/listing.md)，再用[「插件审核」Issue](https://github.com/AUTO-MASC-Project/AUTO-MASC-Plugin-Center/issues/new?template=plugin-review.yml)申请审核。没有审核的插件仍会收录，市场在安装前标明没有审核记录。
- 等待 npm 更新搜索索引，再等待本站下一次成功刷新。目录逐包核对完整 npm 元数据，每个包只产生一条记录。已收录的包即使暂时从搜索结果消失，也会按包名核对其历史版本，确认全部不符合规则或包已撤回后才移除。

## 部署自己的 GitHub Pages

1. Fork 本仓库，或克隆后推到自己的 GitHub 仓库，仓库名可以修改。
2. 在 **Actions** 启用工作流，在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 在 **Actions → 刷新插件市场 → Run workflow** 选择默认分支运行。构建及部署成功后，从 **Settings → Pages** 打开本站首页。
4. 复制首页显示的源地址。例如仓库 `my-masc-market` 使用默认 Pages 域名时，目录位于 `https://<账号>.github.io/my-masc-market/index.json`。

工作流在每小时第 17 和 47 分钟计划刷新，也可以在 Actions 手动运行。GitHub 经常延迟或丢弃定时事件，需要准时刷新时按[准时刷新目录](docs/trigger.md)部署 Cloudflare Worker 触发。网页的「最近检查」记录本次成功构建核对 npm 的时间，「内容更新」只在目录内容变化时改变。Pages 使用仓库自带的工作流权限。改名的 Fork、项目子路径和自定义域名都从当前页面解析本站的 `index.json`。

## 本地构建与预览

使用 Node.js 24 或更新版本，在仓库根目录运行以下命令。

```sh
npm run build
npm start
```

打开 [本地市场](http://127.0.0.1:4173/)，MASuzuran 可使用 `http://127.0.0.1:4173/index.json` 作为本机源。`MASC_PREVIEW_PORT` 可调整预览端口，`MASC_NPM_REGISTRY` 可指定兼容 npm 搜索与完整包元数据的 registry。

生成器将网页和目录写入 `dist/`。浏览界面取自目录中 `@auto-mas/auto-mas-plugin-market` 最新版本的 `dist/catalog`，由 `npm pack` 下载并校验，获取失败时网页只提供目录链接，`index.json` 照常生成。调试市场插件时可用 `MASC_MARKET_UI_DIR` 指向本地构建的 `dist/catalog`。构建日志列出候选、排除原因、收录的包与版本数，以及最终文件的 SHA-256。npm 临时请求失败会重试，扫描中断保留上一次完整目录。CI 使用 `MASC_PREVIOUS_CATALOG_URL` 读取上次公开目录，目录内容相同时沿用生成时间。

## 目录格式与数据中心

`schemaVersion: 1` 定义当前格式。`objects` 每个条目包含 `package` 展示信息、`versions` 完整可见版本列表及 `distTags`。只有标签指向可见版本时才保留。`package` 里的 `engines`、`os`、`cpu` 和 `mas.services` 是展示版本声明的运行要求。`review` 是维护者在 `reviews.json` 记录的审核版本和日期，没有审核时省略。`generatedAt` 是该批次生成时间，`revision` 是 `objects` 内容的 SHA-256。验证下载文件应使用构建日志里的文件 SHA-256。

同次工作流将实际部署的 `dist/index.json` 保存为 `masc-plugin-catalog` 构建产物，可下载后申请数据中心专用文件。正式文件获批后可启用同步，所需变量、发布权限和公开回读步骤见[数据中心配置说明](docs/data-center.md)。

本仓库采用 [GNU AGPL-3.0-only](LICENSE)。

## 插件署名

目录从展示版本的 npm `author` 提取开发者名称，从包的 `maintainers` 提取维护者用户名，仅输出姓名或用户名。缺少开发者时卡片标注维护者。发布账号或 GitHub Actions 仅用于发布详情，官方标识由包作用域决定。
