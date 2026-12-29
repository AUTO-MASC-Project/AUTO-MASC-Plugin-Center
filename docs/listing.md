# 社区插件上架规范

目录自动收录 npm 上符合命名和关键词规则的插件。本页说明上架要求、申请审核的方法，以及维护者怎样记录结果。`@auto-mas/` 下的官方插件由组织发布，不走这个流程。

## 上架要求

插件的每个发行版本都应满足以下各项。

1. 包名为 `auto-mas-plugin-<名称>` 或 `@scope/auto-mas-plugin-<名称>`，关键词含 `auto-mas-plugin`，版本号是完整的语义化版本。
2. `package.json` 写明 `author`、`license` 和公开的 `repository`，仓库里能找到该版本对应的源码。
3. `engines.node` 写明 Node.js 版本。只支持部分系统或架构时写 `os` 和 `cpu`，npm 会拒绝在其他平台安装。
4. 与宿主共用的包写进 `peerDependencies`，自用的包写进 `dependencies`。不使用 `autoMas.hostDependencies`，不用 `bundleDependencies` 自带 `node_modules`，MASuzuran 会拒绝安装这样的包。
5. 不依赖 `preinstall`、`install`、`postinstall` 脚本。MASuzuran 安装时不执行它们。
6. `mas.services` 列出必需和可选的服务，`mas.levels` 列出插件注册的页面、配置项和接口的权限等级，内容与实际注册一致。
7. 联网、读写数据目录以外的文件、启动外部程序等行为在 README 写明。不收集账号、密码和令牌，不下载并执行未说明的代码。
8. 代码不做混淆。允许打包，但仓库须有可以构建出该产物的源码。

```json
{
  "engines": { "node": ">=24" },
  "os": ["win32"],
  "cpu": ["x64"],
  "mas": {
    "services": { "required": ["mas.ui"], "optional": ["mas.notifications"] },
    "levels": [
      { "kind": "page", "label": "体力", "detail": "/stamina", "level": 2 },
      { "kind": "operation", "label": "stamina.refresh", "level": 3 }
    ]
  }
}
```

`levels` 每项的 `kind` 是 `page`、`config`、`field` 或 `operation`。`level` 取 1 到 5，依次为游客、用户、管家、管理员、超级管理员。`detail` 和 `readLevel`（可以查看但不能修改的等级）可选。等级由所选对象决定时省略 `level`。

## 申请审核

1. 把版本发布到公共 npm。
2. 用[「插件审核」Issue](https://github.com/AUTO-MASC-Project/AUTO-MASC-Plugin-Center/issues/new?template=plugin-review.yml)填写包名、版本和行为说明。
3. 维护者按上面的要求检查该版本的 npm 包和源码，在 Issue 里回复结果。

审核只对应一个版本。发布新版本后，市场会显示「该版本未经审核」和最近审核过的版本，需要时再申请一次。审核表示维护者按本规范检查过，不保证插件没有问题。

## 维护者记录结果

审核结果写在仓库根目录的 `reviews.json`，通过拉取请求修改，合并后目录随之刷新。

```json
{
  "schemaVersion": 1,
  "reviews": {
    "auto-mas-plugin-demo": {
      "version": "1.2.0",
      "date": "2026-12-26",
      "issue": "https://github.com/AUTO-MASC-Project/AUTO-MASC-Plugin-Center/issues/1"
    },
    "auto-mas-plugin-bad": { "blocked": "下载并执行未说明的程序" }
  }
}
```

- `version` 和 `date` 必填，`issue` 可选。只保留最近一次审核。
- `blocked` 写下架原因。该包从目录移除，原因出现在构建日志。已经安装的插件不受影响，用户仍能按包名安装。
- 格式有误时构建失败，线上目录保持上一次的内容。
