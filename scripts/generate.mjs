import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const keyword = 'auto-mas-plugin'
const names = /^(?:@[a-z0-9][a-z0-9_.-]*\/)?auto-mas-plugin-[a-z0-9_.-]+$/
const validName = name => typeof name === 'string' && name.length <= 214 && names.test(name)
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const compareText = (a, b) => a === b ? 0 : a < b ? -1 : 1

function validVersion(version) {
  if (typeof version !== 'string' || version.length > 128) return false
  const match = semver.exec(version)
  return !!match && !match[4]?.split('.').some(part => /^0\d+$/.test(part))
}

function compareIdentifier(a, b) {
  const numericA = /^\d+$/.test(a)
  const numericB = /^\d+$/.test(b)
  if (numericA && numericB) return a.length - b.length || compareText(a, b)
  if (numericA !== numericB) return numericA ? -1 : 1
  return compareText(a, b)
}

export function compareVersions(a, b) {
  const left = semver.exec(a)
  const right = semver.exec(b)
  for (let i = 1; i <= 3; i++) {
    const order = compareIdentifier(left[i], right[i])
    if (order) return order
  }
  if (!left[4] || !right[4]) return Number(!left[4]) - Number(!right[4])
  const x = left[4].split('.')
  const y = right[4].split('.')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const order = compareIdentifier(x[i], y[i])
    if (order) return order
  }
  return x.length - y.length
}

function short(value, max = 350) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function stringList(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(item => short(item, maxLength)).filter(Boolean))].slice(0, maxItems)
}

function marketMetadata(value) {
  if (!isObject(value)) return {}
  const metadata = {}
  for (const key of ['category', 'status']) {
    const text = short(value[key], 64)
    if (text) metadata[key] = text
  }
  if (isObject(value.description)) {
    const translations = Object.entries(value.description)
      .filter(([locale, text]) => /^[a-zA-Z0-9-]{1,35}$/.test(locale) && short(text))
      .sort(([a], [b]) => compareText(a, b))
      .map(([locale, text]) => [locale, short(text)])
    if (translations.length) metadata.description = Object.fromEntries(translations)
  }
  const locales = stringList(value.locales, 40, 35)
  if (locales.length) metadata.locales = locales
  const services = {}
  for (const key of ['required', 'optional']) {
    const names = stringList(isObject(value.services) ? value.services[key] : undefined, 50, 100)
    if (names.length) services[key] = names
  }
  if (Object.keys(services).length) metadata.services = services
  return metadata
}

// npm 自己会在安装时检查这些字段，目录只负责展示。
function platform(manifest) {
  const result = {}
  const node = short(isObject(manifest.engines) ? manifest.engines.node : undefined, 100)
  if (node) result.engines = { node }
  for (const key of ['os', 'cpu']) {
    const values = stringList(manifest[key], 20, 32)
    if (values.length) result[key] = values
  }
  return result
}

// 审核记录只来自本仓库的 reviews.json，插件包里的任何声明都不算审核。
export function parseReviews(data) {
  if (!isObject(data) || data.schemaVersion !== 1 || !isObject(data.reviews)) throw new Error('reviews.json 格式无效')
  const reviews = new Map()
  for (const [name, record] of Object.entries(data.reviews)) {
    const fail = reason => { throw new Error('reviews.json 中 ' + name + ' 的记录无效：' + reason) }
    if (!validName(name)) fail('包名不符合收录规则')
    if (!isObject(record)) fail('应为对象')
    const unknown = Object.keys(record).filter(key => !['version', 'date', 'issue', 'blocked'].includes(key))
    if (unknown.length) fail('含有未知字段 ' + unknown.join('、'))
    if (record.issue !== undefined && !link(record.issue)) fail('issue 应为 HTTPS 链接')
    if (record.blocked !== undefined) {
      if (!short(record.blocked)) fail('blocked 应写明下架原因')
    } else {
      if (!validVersion(record.version)) fail('version 应为完整版本号')
      if (typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) || !Number.isFinite(Date.parse(record.date))) {
        fail('date 应为 YYYY-MM-DD')
      }
    }
    reviews.set(name, record)
  }
  return reviews
}

function link(value) {
  if (typeof value !== 'string') return undefined
  const url = URL.parse(value.replace(/^git\+https:/i, 'https:'))
  if (url?.protocol !== 'https:' || url.username || url.password) return undefined
  // Published npm manifests still link to the original repositories.
  if (url.origin === 'https://github.com') {
    url.pathname = url.pathname.replace(
      /^\/AUTO-MAS-Project\/(AUTO-MAS-Cordis(?:-Desktop|-Adapters)?|AUTO-MASC-Plugin-Center)(?=\.git(?:\/|$)|\/|$)/i,
      '/AUTO-MASC-Project/$1',
    )
  }
  return url.href
}

function personName(person) {
  const value = typeof person === 'string' ? person : person?.name ?? person?.username
  const name = short(value, 350).split(/[<(]/, 1)[0].trim()
  return name.includes('@') && !name.startsWith('@') ? '' : name.slice(0, 100)
}

function packageEntry(candidate, doc, review) {
  const name = candidate.package.name
  if (!isObject(doc) || doc.name !== name || !isObject(doc.versions)) {
    throw new Error('npm 包清单不完整或包名不符：' + name)
  }
  const versions = []
  for (const [version, manifest] of Object.entries(doc.versions)) {
    if (!validVersion(version)) continue
    if (!isObject(manifest) || manifest.version !== version || manifest.name !== name) {
      throw new Error('npm 版本清单与条目不符：' + name + '@' + version)
    }
    if (!Array.isArray(manifest.keywords) || !manifest.keywords.includes(keyword) || manifest.mas?.hidden === true) continue
    const deprecated = typeof manifest.deprecated === 'string'
    versions.push(deprecated ? { version, deprecated: short(manifest.deprecated, 500) || '已弃用' } : { version })
  }
  if (!versions.length) return undefined
  versions.sort((a, b) => compareVersions(b.version, a.version) || compareText(a.version, b.version))
  const visible = new Set(versions.map(item => item.version))
  const tags = isObject(doc['dist-tags']) ? doc['dist-tags'] : {}
  const distTags = Object.fromEntries(Object.entries(tags)
    .filter(([, value]) => visible.has(value)).sort(([a], [b]) => compareText(a, b)))
  const version = distTags.latest ?? versions.find(item => !semver.exec(item.version)[4])?.version ?? versions[0].version
  const manifest = doc.versions[version]
  const mas = marketMetadata(manifest.mas)
  const translations = mas.description ?? {}
  const description = translations['zh-CN'] || translations.zh || translations.cn || translations.en ||
    short(manifest.description) || Object.values(translations)[0] || ''
  const links = { npm: 'https://www.npmjs.com/package/' + name }
  for (const [key, value] of Object.entries({
    homepage: manifest.homepage, repository: manifest.repository?.url ?? manifest.repository,
    bugs: manifest.bugs?.url ?? manifest.bugs,
  })) {
    const url = link(value)
    if (url) links[key] = url
  }
  const publisherName = short(manifest._npmUser?.name ?? candidate.package.publisher?.username, 100)
  const date = short(doc.time?.[version], 64)
  const requirements = platform(manifest)
  const pkg = { name, version, description, keywords: stringList(manifest.keywords, 80, 100), links, ...requirements }
  const author = personName(manifest.author)
  if (author) pkg.author = { name: author }
  const maintainers = doc.maintainers ?? manifest.maintainers ?? candidate.package.maintainers
  if (Array.isArray(maintainers)) {
    const names = stringList(maintainers.map(personName), 50, 100)
    if (names.length) pkg.maintainers = names.map(username => ({ username }))
  }
  if (date) pkg.date = date
  if (publisherName) pkg.publisher = { username: publisherName }
  if (Object.keys(mas).length) pkg.mas = mas
  const entry = { package: pkg, versions, distTags }
  if (!pkg.mas) entry.manifest = { name, version, description, ...requirements }
  if (review && visible.has(review.version)) entry.review = { version: review.version, date: review.date }
  const monthly = candidate.downloads?.monthly
  if (Number.isSafeInteger(monthly) && monthly >= 0) entry.downloads = { monthly }
  return entry
}

async function readJson(fetchImpl, url, { missingOk = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response
    try {
      response = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) })
    } catch (error) {
      if (attempt >= 2) throw new Error('无法读取 ' + url, { cause: error })
      await delay(300 * 2 ** attempt)
      continue
    }
    if (missingOk && (response.status === 404 || response.status === 410)) {
      await response.body?.cancel()
      return null
    }
    if (response.ok) return response.json()
    await response.body?.cancel()
    if (attempt >= 2 || (response.status !== 429 && response.status < 500)) {
      throw new Error('npm 请求失败（HTTP ' + response.status + '）：' + url)
    }
    const retryAfter = response.headers.get('retry-after')
    const wait = retryAfter ? Number(retryAfter) * 1000 : 0
    await delay(Math.min(10000, Math.max(300 * 2 ** attempt, Number.isFinite(wait) ? wait : 0)))
  }
}

async function discover(registry, pageSize, fetchImpl) {
  const found = new Map()
  const visited = new Set()
  let invalidNames = 0
  for (let from = 0; ; ) {
    const url = new URL('-/v1/search', registry)
    url.search = new URLSearchParams({ text: 'keywords:' + keyword, size: String(pageSize), from: String(from) }).toString()
    const page = await readJson(fetchImpl, url)
    if (!isObject(page) || !Array.isArray(page.objects) || !Number.isSafeInteger(page.total) || page.total < 0) {
      throw new Error('npm 搜索返回了无效的分页结果')
    }
    if (!page.objects.length) {
      if (from < page.total) throw new Error('npm 在候选列表结束前返回空页')
      break
    }
    for (const row of page.objects) {
      const name = row?.package?.name
      if (!validName(name)) { invalidNames++; continue }
      found.set(name, row)
    }
    const signature = JSON.stringify(page.objects.map(row => row?.package?.name))
    if (visited.has(signature)) throw new Error('npm 重复返回同一页候选，目录未发布')
    visited.add(signature)
    from += page.objects.length
    if (from >= page.total) break
  }
  return { found, invalidNames }
}

export async function generateCatalog({
  registry = 'https://registry.npmjs.org/', fetchImpl = fetch, pageSize = 250,
  concurrency = 6, generatedAt = new Date().toISOString(), previous, reviews = new Map(),
} = {}) {
  const source = new URL(registry)
  if (!['http:', 'https:'].includes(source.protocol) || source.username || source.password || source.search || source.hash) {
    throw new Error('请输入有效的 npm registry 地址')
  }
  if (!source.pathname.endsWith('/')) source.pathname += '/'
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 250 || !Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('无效的采集分页大小或并发数')
  }
  const { found, invalidNames } = await discover(source, pageSize, fetchImpl)
  const discovered = found.size
  // npm search indexes the current release. A missing search result can still have eligible older releases.
  if (previous?.schemaVersion === 1 && Array.isArray(previous.objects)) {
    for (const row of previous.objects) {
      const name = row?.package?.name
      if (validName(name) && !found.has(name)) found.set(name, row)
    }
  }
  const candidates = [...found.values()]
  const objects = []
  const excluded = []
  let cursor = 0
  async function worker() {
    while (cursor < candidates.length) {
      const candidate = candidates[cursor++]
      const name = candidate.package.name
      const review = reviews.get(name)
      if (review?.blocked !== undefined) {
        excluded.push({ name, reason: '已下架：' + short(review.blocked) })
        continue
      }
      const doc = await readJson(fetchImpl, new URL(encodeURIComponent(name), source), { missingOk: true })
      const entry = doc && packageEntry(candidate, doc, review)
      if (entry) objects.push(entry)
      else excluded.push({ name, reason: doc ? '无符合收录规则的可见版本' : 'npm 已移除该包' })
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker))
  objects.sort((a, b) => compareText(a.package.name, b.package.name))
  const revision = createHash('sha256').update(JSON.stringify(objects)).digest('hex')
  const same = previous?.schemaVersion === 1 && previous.revision === revision &&
    typeof previous.generatedAt === 'string' && Number.isFinite(Date.parse(previous.generatedAt))
  const catalog = { schemaVersion: 1, generatedAt: same ? previous.generatedAt : generatedAt, revision, objects }
  return { catalog, stats: { candidates: candidates.length, rechecked: candidates.length - discovered, invalidNames,
    excluded: excluded.sort((a, b) => compareText(a.name, b.name)),
    packages: objects.length, versions: objects.reduce((total, row) => total + row.versions.length, 0) } }
}
