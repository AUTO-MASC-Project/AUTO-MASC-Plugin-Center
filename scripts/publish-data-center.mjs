import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleepFor } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://data.auto-mas.top';
const PUBLIC_PATH = /^\/api\/v1\/files\/([^/]+)\/([^/]+)\/([^/]+)\/download$/;
const INDEX_LIMIT = 8 * 1024 * 1024;
const API_LIMIT = 256 * 1024;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
// The download content endpoint can retain the previous version for 60 seconds.
const READ_BACK_DELAYS = [0, 5_000, 5_000, 10_000, 20_000, 25_000];

class PublishError extends Error {}
class TransferError extends PublishError {}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new PublishError(label + ' must contain valid UTF-8 JSON.');
  }
}

function validateIndex(bytes, label) {
  const index = parseJson(bytes, label);
  if (!isRecord(index) || index.schemaVersion !== 1 ||
      typeof index.generatedAt !== 'string' || !ISO_TIMESTAMP.test(index.generatedAt) ||
      !Number.isFinite(Date.parse(index.generatedAt)) || !Array.isArray(index.objects) ||
      !index.objects.every(entry => isRecord(entry) && isRecord(entry.package) &&
        Array.isArray(entry.versions) && isRecord(entry.distTags))) {
    throw new PublishError(label + ' does not match the Cordis index schema (version 1).');
  }
}

function parseTarget(publicUrl, fileId, token) {
  const invalidUrl = 'Set MASC_DATA_CENTER_URL to the unversioned HTTPS download URL on data.auto-mas.top.';
  let url;
  let keys;
  try {
    url = new URL(publicUrl);
    keys = url.pathname.match(PUBLIC_PATH)?.slice(1).map(key => decodeURIComponent(key));
  } catch {
    throw new PublishError(invalidUrl);
  }
  if (url.protocol !== 'https:' || url.origin !== ORIGIN || url.username || url.password || /[?#]/.test(publicUrl) ||
      !keys || keys.some(key => /[\/\\\x00-\x1f\x7f]/.test(key) || key === '.' || key === '..')) {
    throw new PublishError(invalidUrl);
  }
  const id = Number(fileId);
  if (!/^[1-9]\d*$/.test(String(fileId)) || !Number.isSafeInteger(id)) {
    throw new PublishError('Set MASC_DATA_CENTER_FILE_ID to the positive integer ID of the same file.');
  }
  if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) {
    throw new PublishError('Set MASC_DATA_CENTER_TOKEN to a data-center Access Key.');
  }
  return { url, id, keys, fileUrl: new URL('/api/v1/user/files/' + id, ORIGIN) };
}

async function request(transport, url, options, label, timeout) {
  try {
    return await transport(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new TransferError(label + ' request failed or timed out.');
  }
}

async function readResponse(response, limit, label) {
  const chunks = [];
  let size = 0;
  try {
    if (!response.body) return Buffer.alloc(0);
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw new PublishError(label + ' exceeded the size limit.');
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof PublishError) throw error;
    throw new TransferError(label + ' response could not be read.');
  }
  return Buffer.concat(chunks, size);
}

async function redirectTarget(response, url, label) {
  const location = response.headers.get('location');
  await response.body?.cancel().catch(() => {});
  if (!location) throw new PublishError(label + ' redirect has no location.');
  let next;
  try {
    next = new URL(location, url);
  } catch {
    throw new PublishError(label + ' redirect has an invalid location.');
  }
  if (next.protocol !== 'https:' || next.origin !== ORIGIN || next.username || next.password || next.hash) {
    throw new PublishError(label + ' redirect points outside the authorized HTTPS origin.');
  }
  return next;
}

async function readPublicIndex(transport, url) {
  const download = target => request(transport, target, { method: 'GET' }, 'Public download', 10_000);
  let response = await download(url);
  if (response.status === 302) {
    const next = await redirectTarget(response, url, 'Public download');
    if (next.href !== url.href + '/content') {
      throw new PublishError('Public download redirect does not point to the same file’s content endpoint.');
    }
    response = await download(next);
  }
  if (response.status === 200) return readResponse(response, INDEX_LIMIT, 'Public download');
  await response.body?.cancel().catch(() => {});
  if (response.status === 404) return null;
  const message = 'Public download failed (HTTP ' + response.status + ').';
  if (TRANSIENT_STATUSES.has(response.status)) throw new TransferError(message);
  throw new PublishError(message);
}

function matchesFileKeys(data, [project, category, file]) {
  return data.project_key === project && data.category_key === category && data.file_key === file;
}

async function verifyTargetFile(transport, target, token) {
  const label = 'File metadata';
  const response = await request(transport, target.fileUrl,
    { method: 'GET', headers: { Authorization: 'Bearer ' + token } }, label, 10_000);
  // The authenticated detail route selects the file by ID. A redirect
  // would no longer prove that the metadata came from that exact route.
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    throw new PublishError(label + ' check failed (HTTP ' + response.status +
      '). Confirm the file ID and that the Access Key can read its details.');
  }
  const details = parseJson(await readResponse(response, API_LIMIT, label), label);
  const data = details?.data;
  if (details?.code !== 0 || !isRecord(data)) {
    throw new PublishError(label + ' response is invalid.');
  }
  if (Object.hasOwn(data, 'id') && data.id !== target.id) {
    throw new PublishError(label + ' response has an unexpected file ID.');
  }
  if (!matchesFileKeys(data, target.keys)) {
    throw new PublishError(label + ' for MASC_DATA_CENTER_FILE_ID does not match the configured download URL.');
  }
}

function verifyVersion(response, target) {
  const data = response?.data;
  if (response?.code !== 0 || !isRecord(data)) {
    throw new PublishError('Data center returned an invalid upload response.');
  }
  if (data.id !== target.id) throw new PublishError('Upload response has an unexpected file ID.');
  if (!matchesFileKeys(data, target.keys)) {
    throw new PublishError('MASC_DATA_CENTER_URL does not match the uploaded file’s download URL.');
  }
  const versionNo = data.version?.version_no;
  if (!Number.isSafeInteger(versionNo) || versionNo < 1 ||
      data.version.review_status !== 'approved' || data.published_version_no !== versionNo) {
    throw new PublishError('The version was uploaded but is not published. Automatic publication requires an administrator account’s Access Key.');
  }
  return versionNo;
}

async function uploadVersion(transport, target, token, content) {
  const body = new FormData();
  body.append('file', new Blob([content], { type: 'application/json' }), 'index.json');
  body.append('change_note', 'AUTO-MAS Cordis plugin index');
  const options = { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body };
  let url = new URL(target.fileUrl.href + '/versions');
  for (let redirects = 0; ; redirects++) {
    const response = await request(transport, url, options, 'Data-center upload', 30_000);
    if (response.status === 307 || response.status === 308) {
      const next = await redirectTarget(response, url, 'Data-center upload');
      if (redirects === 3 || next.href === url.href) {
        throw new PublishError('Data-center upload redirect limit reached.');
      }
      url = next;
      continue;
    }
    if (response.ok) {
      const bytes = await readResponse(response, API_LIMIT, 'Upload response');
      return verifyVersion(parseJson(bytes, 'Upload response'), target);
    }
    await response.body?.cancel().catch(() => {});
    const message = 'Data-center upload failed (HTTP ' + response.status + ')';
    if (response.status === 409 || (response.status !== 429 && TRANSIENT_STATUSES.has(response.status))) {
      throw new TransferError(message + '.');
    }
    if (response.status >= 300 && response.status < 400) {
      throw new PublishError(message + ': unexpected upload redirect.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new PublishError(message + '. Check the Access Key and its permission to publish to the target file.');
    }
    if (response.status === 404) {
      throw new PublishError(message + '. Check MASC_DATA_CENTER_FILE_ID and confirm the target file exists.');
    }
    throw new PublishError(message + '.');
  }
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function publishDataCenter({
  content, publicUrl, fileId, token, transport = fetch, sleep = sleepFor,
}) {
  const target = parseTarget(publicUrl, fileId, token);
  if (!(content instanceof Uint8Array) || content.byteLength > INDEX_LIMIT) {
    throw new PublishError('dist/index.json must be a JSON artifact of at most 8 MiB.');
  }
  const artifact = Buffer.from(content);
  validateIndex(artifact, 'dist/index.json');
  const sha256 = digest(artifact);
  const current = await readPublicIndex(transport, target.url);
  if (!current) {
    throw new PublishError('Public download returned HTTP 404. Create the target file in the data center and publish its first dist/index.json before enabling synchronization.');
  }
  if (digest(current) === sha256) return { state: 'unchanged', sha256 };
  validateIndex(current, 'The current public download');
  await verifyTargetFile(transport, target, token);

  let versionNo;
  let uploadError;
  try {
    versionNo = await uploadVersion(transport, target, token, artifact);
  } catch (error) {
    if (!(error instanceof TransferError)) throw error;
    // A duplicate or a lost response can already have published these bytes.
    uploadError = error;
  }

  let downloadError;
  for (const delay of READ_BACK_DELAYS) {
    if (delay) await sleep(delay);
    try {
      const actual = await readPublicIndex(transport, target.url);
      if (actual && digest(actual) === sha256) return { state: 'published', sha256, versionNo };
      downloadError = undefined;
    } catch (error) {
      if (!(error instanceof TransferError)) throw error;
      downloadError = error;
    }
  }
  const details = [uploadError?.message, downloadError?.message,
    'The public download does not match dist/index.json. Check the published version and CDN cache.'];
  throw new PublishError(details.filter(Boolean).join(' '));
}

async function main() {
  let content;
  try {
    content = await readFile('dist/index.json');
  } catch {
    throw new PublishError('Cannot read dist/index.json. Generate the index before publishing.');
  }
  const result = await publishDataCenter({
    content,
    publicUrl: process.env.MASC_DATA_CENTER_URL,
    fileId: process.env.MASC_DATA_CENTER_FILE_ID,
    token: process.env.MASC_DATA_CENTER_TOKEN,
  });
  console.info('Data center ' + result.state + ' (SHA-256 ' + result.sha256 + ').');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof PublishError ? error.message : 'Data-center synchronization failed unexpectedly.');
    process.exitCode = 1;
  }
}
