// Cloudflare Worker that starts the catalog workflow on a reliable schedule.
// GitHub drops most `schedule` events on busy hours, so the cron trigger here calls workflow_dispatch instead.

async function dispatch(env) {
  const workflow = env.GITHUB_WORKFLOW || 'market.yml'
  const url = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'content-type': 'application/json',
      'user-agent': 'masc-plugin-center-trigger',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({ ref: env.GITHUB_REF || 'main' }),
  })
  if (response.status !== 204) throw new Error(`GitHub 拒绝了工作流触发（HTTP ${response.status}）：${await response.text()}`)
}

export default {
  async scheduled(_event, env, ctx) {
    if (!env.GITHUB_REPOSITORY || !env.GITHUB_TOKEN) throw new Error('缺少 GITHUB_REPOSITORY 或 GITHUB_TOKEN')
    ctx.waitUntil(dispatch(env))
  },
}
