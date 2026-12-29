import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generateCatalog, parseReviews } from './generate.mjs'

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

const marketPackage = '@auto-mas/auto-mas-plugin-market'

// Run the npm bundled with this Node directly, avoiding a shell for npm.cmd on Windows.
function npm(args, options) {
  const bin = dirname(process.execPath)
  const cli = [join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find(existsSync)
  return cli ? execFileSync(process.execPath, [cli, ...args], options) : execFileSync('npm', args, options)
}

// The browsing page is the market plugin's own standalone catalog view, so the site matches the MASuzuran market.
// It is optional: when it cannot be fetched the site still publishes index.json.
async function catalogUi(catalog, target, registry, localDir) {
  let source = localDir && resolve(localDir)
  let temporary
  try {
    if (!source) {
      const version = catalog.objects.find(row => row.package.name === marketPackage)?.distTags?.latest
      if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version ?? '')) throw new Error('目录中没有可用的市场插件版本')
      temporary = await mkdtemp(join(tmpdir(), 'masc-market-ui-'))
      // npm pack verifies the tarball against the registry's integrity digest.
      const packed = JSON.parse(npm(['pack', marketPackage + '@' + version, '--json', '--pack-destination', temporary,
        ...(registry ? ['--registry', registry] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))
      // A relative archive name keeps GNU tar from reading "C:" as a remote host.
      execFileSync('tar', ['-xzf', packed[0].filename], { cwd: temporary, stdio: 'inherit' })
      source = join(temporary, 'package', 'dist', 'catalog')
    }
    await stat(join(source, 'standalone.js'))
    await cp(source, target, { recursive: true })
    return temporary ? marketPackage : '本地目录'
  } catch (error) {
    console.warn('未能获取插件目录界面，网页只提供 index.json：' + error.message)
    return undefined
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true })
  }
}

export async function buildSite({
  outputDir = join(root, 'dist'), registry = process.env.MASC_NPM_REGISTRY,
  previousUrl = process.env.MASC_PREVIOUS_CATALOG_URL, fetchImpl = fetch, uiDir = process.env.MASC_MARKET_UI_DIR,
  reviewsFile = join(root, 'reviews.json'),
} = {}) {
  const file = join(outputDir, 'index.json')
  const previous = await previousCatalog(file, previousUrl)
  const reviews = parseReviews(JSON.parse(await readFile(reviewsFile, 'utf8')))
  const { catalog, stats } = await generateCatalog({ registry, fetchImpl, previous, reviews })
  const bytes = JSON.stringify(catalog) + '\n'
  const digest = createHash('sha256').update(bytes).digest('hex')
  await mkdir(outputDir, { recursive: true })
  await rm(join(outputDir, 'market'), { recursive: true, force: true })
  await cp(join(root, 'site'), outputDir, { recursive: true })
  const ui = await catalogUi(catalog, join(outputDir, 'market'), registry, uiDir)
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
  return { stats, digest, revision: catalog.revision, path: file, ui }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { stats, digest, revision, path, ui } = await buildSite()
    console.log(JSON.stringify({ ...stats, sha256: digest, revision, path, ui: ui ?? null }, null, 2))
  } catch (error) {
    console.error('生成失败：', error.message, error.cause?.message ?? '')
    process.exitCode = 1
  }
}
