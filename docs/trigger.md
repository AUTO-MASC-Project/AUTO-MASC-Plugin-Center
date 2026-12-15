# 准时刷新目录

GitHub Actions 的 `schedule` 只保证尽力执行。实测每小时两次的计划在多数时段会被延迟或丢弃，两次刷新可能相隔十几个小时。公开仓库 60 天没有活动时，计划任务还会被自动停用。

`trigger/` 是一个 Cloudflare Worker。它用 Cron Trigger 每 30 分钟调用一次工作流的 `workflow_dispatch`，工作流自身的 `schedule` 保留为兜底。Workers 免费额度足够使用。

## 配置

1. 在 GitHub **Settings → Developer settings → Fine-grained personal access tokens** 新建令牌。
   - **Repository access** 只选择本仓库。
   - **Repository permissions** 中将 **Actions** 设为 **Read and write**，其余保持无权限。
   - 令牌到期前需要更新，到期后 Worker 会触发失败，工作流退回到 GitHub 自带的计划刷新。
2. Fork 用户修改 `trigger/wrangler.toml` 中的 `GITHUB_REPOSITORY` 和 `GITHUB_REF`。
3. 在 `trigger/` 目录登录 Cloudflare 并部署：

   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN
   ```

   最后一条命令会提示粘贴第 1 步的令牌。

## 检查

- Cloudflare 控制台 **Workers → masc-plugin-center-trigger → Settings → Triggers** 能看到计划和下次执行时间，**Logs** 中可以查看每次执行结果。
- 部署后半小时内，GitHub **Actions → 刷新插件市场** 应出现事件为 `workflow_dispatch` 的运行。
- 触发失败时，日志中的 HTTP 401 表示令牌无效或过期，403 表示令牌缺少 Actions 写权限，404 表示仓库名或工作流文件名不对。
