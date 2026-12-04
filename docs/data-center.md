# 发布到 AUTO-MAS 数据中心

数据中心同步是可选的。GitHub Pages 部署成功后，工作流将同一批次的 `dist/index.json` 原样作为目标文件的新版本上传。

## 首次配置

1. 从构建产物取得 `dist/index.json`，在 [AUTO-MAS 数据中心](https://data.auto-mas.top) 为 Cordis 插件中心创建专用文件，上传并公开首版。确认匿名请求可以下载首份索引。
2. 记录该文件的数字 ID 和固定公开下载地址。在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 设置以下配置。

| 名称 | 类型 | 值 |
| --- | --- | --- |
| `MASC_DATA_CENTER_ENABLED` | Variable | 设置为 `true` 启用工作流中的数据中心同步 |
| `MASC_DATA_CENTER_URL` | Variable | `https://data.auto-mas.top/api/v1/files/<项目>/<分类>/<文件>/download`，省略查询参数及片段 |
| `MASC_DATA_CENTER_FILE_ID` | Variable | 同一文件的数字 ID |
| `MASC_DATA_CENTER_TOKEN` | Secret | 有权读取目标文件详情和发布版本的数据中心 Access Key |

数据中心目前对管理员账号上传的版本执行自动发布。Access Key 隶属的账号权限决定版本能否自动通过审核。请核对数字 ID 与公开下载地址确实指向同一个 Cordis 索引文件。若固定地址返回 404，先在数据中心完成首次创建或公开审批。

在仓库根目录生成索引后，也可通过环境变量提供同名配置并从本地运行。

```text
node scripts/publish-data-center.mjs
```

## 校验与故障排查

- 已公开索引的 SHA-256 和本地文件一致时，脚本跳过上传。内容不同时，脚本先检查现有公开文件的 Cordis 索引格式，再用同一个 Access Key 调用 `GET /api/v1/user/files/{id}`。该接口返回的项目、分类和文件标识须与配置的公开地址一致，脚本才提交新版本。
- 文件详情返回 401、403 或 404 时，核对 Access Key 的文件详情读取权限以及目标文件 ID。
- 上传响应须对应配置的文件及公开地址，并且新版本须通过审核和公开。脚本从固定地址匿名下载，只有字节摘要与本轮产物一致才报告成功。公开内容可能受 CDN 缓存影响，脚本会轮询约一分钟。
- 上传遇到重复内容、超时或服务器响应丢失时，脚本用同一个公开地址核对结果。公开内容始终不匹配时，检查数据中心中的审核和发布状态，再用同一份产物重试。
- 公开下载支持官方的同源 `302` 跳转。上传的 `307` 和 `308` 跳转也须留在 `https://data.auto-mas.top`。如果网关要求跳到另一主机，维护者需提供受支持的同源发布入口。

协议参考 [AUTO-MAS Plugin Index 官方发布器](https://github.com/AUTO-MAS-Project/AUTO-MAS-Plugin-Index/blob/925b84238353f425cdb6a8ec48d2913ef1a8365d/src/plugin_index/publish.py)。
