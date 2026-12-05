import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generateCatalog } from './generate.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

async function previousCatalog(file, url) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('上次本地目录不可读，将重新生成。')
  }
  if (!url) return undefined
  const endpoint = new URL(url)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) throw new Error('无效的上次目录地址')
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 404 || response.status === 410) return undefined
    throw new Error('无法复核上次公开目录，HTTP ' + response.status)
  }
  const data = await response.json()
  if (data?.schemaVersion !== 1 || !Array.isArray(data.objects)) throw new Error('上次公开目录格式不完整')
  return data
}

export async function buildSite({
  outputDir = join(root, 'dist'), registry = process.env.MASC_NPM_REGISTRY,
  previousUrl = process.env.MASC_PREVIOUS_CATALOG_URL, fetchImpl = fetch,
} = {}) {
  const file = join(outputDir, 'index.json')
  const previous = await previousCatalog(file, previousUrl)
  const { catalog, stats } = await generateCatalog({ registry, fetchImpl, previous })
  const bytes = JSON.stringify(catalog) + '\n'
  const digest = createHash('sha256').update(bytes).digest('hex')
  await mkdir(outputDir, { recursive: true })
  await cp(join(root, 'site'), outputDir, { recursive: true })
  const page = join(outputDir, 'index.html')
  const html = await readFile(page, 'utf8')
  await writeFile(page, html.replace('id="checked-at"', `id="checked-at" datetime="${new Date().toISOString()}"`))
  const temporary = join(outputDir, '.index-' + randomUUID() + '.tmp')
  try {
    await writeFile(temporary, bytes, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
  return { stats, digest, revision: catalog.revision, path: file }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { stats, digest, revision, path } = await buildSite()
    console.log(JSON.stringify({ ...stats, sha256: digest, revision, path }, null, 2))
  } catch (error) {
    console.error('生成失败：', error.message, error.cause?.message ?? '')
    process.exitCode = 1
  }
}
