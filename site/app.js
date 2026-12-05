'use strict';

const directoryState = document.getElementById('directory-state');
const directoryMessage = document.getElementById('directory-message');
const retryButton = document.getElementById('directory-retry');
const searchInput = document.getElementById('plugin-search');
const clearButton = document.getElementById('search-clear');
const pluginList = document.getElementById('plugin-list');
const packageCount = document.getElementById('package-count');
const generatedAt = document.getElementById('generated-at');
const sourceInput = document.getElementById('source-address');
const sourceLink = document.getElementById('source-link');
const copyButton = document.getElementById('source-copy');
const sourceFeedback = document.getElementById('source-feedback');
const sourceUrl = new URL('./index.json', window.location.href);

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const linkLabels = { npm: 'npm', repository: '仓库', homepage: '主页', bugs: '问题反馈' };
const statusLabels = new Map([
  ['stable', '稳定版'],
  ['beta', '测试版'],
  ['experimental', '实验性'],
  ['deprecated', '已弃用'],
]);

let entries = [];

function element(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function textValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function localDescription(descriptions) {
  return textValue(descriptions?.['zh-CN']) || textValue(descriptions?.zh) || textValue(descriptions?.['zh-Hans']);
}

function externalUrl(value) {
  if (!textValue(value)) return null;

  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {
    return null;
  }

  return null;
}

function setDate(node, value, formatter, prefix) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return;

  node.dateTime = new Date(timestamp).toISOString();
  node.textContent = prefix + formatter.format(timestamp);
  node.hidden = false;
}

function packageLinks(links) {
  const actions = element('div', 'package-links');
  for (const [key, label] of Object.entries(linkLabels)) {
    const url = externalUrl(links?.[key]);
    if (!url) continue;

    const anchor = element('a', 'package-link', label);
    anchor.href = url.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    const arrow = element('span', 'external-icon', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    anchor.append(arrow);
    actions.append(anchor);
  }
  return actions;
}

function renderVersions(versions, latest) {
  const history = element('details', 'version-history');
  const summary = element('summary', 'version-summary');
  summary.append(element('span', '', '历史版本'), element('span', 'version-count', String(versions.length)));
  history.append(summary);

  const list = element('ul', 'version-list');
  list.setAttribute('role', 'list');
  for (const entry of versions) {
    const row = element('li', 'version-row');
    const version = element('p', 'version-label');
    version.append(element('code', '', entry.version));
    if (entry.version === latest) version.append(element('span', 'current-label', '当前版本'));
    row.append(version);
    if (entry.deprecated) row.append(deprecationNote(entry.deprecated));
    list.append(row);
  }
  history.append(list);
  return history;
}

function deprecationNote(message) {
  const note = element('p', 'deprecation-note');
  note.append(element('strong', '', '已弃用'));
  if (message !== '已弃用') note.append(element('span', '', message));
  return note;
}

function renderPackage(record) {
  const pkg = record.package;
  const name = textValue(pkg.name);
  if (!name) throw new TypeError('目录条目缺少包名');

  const chinese = localDescription(pkg.mas?.description);
  const description = textValue(pkg.description);
  const keywords = Array.isArray(pkg.keywords) ? pkg.keywords.map(textValue).filter(Boolean) : [];
  const category = textValue(pkg.mas?.category);
  const status = textValue(pkg.mas?.status);
  const latest = textValue(record.distTags?.latest) || textValue(pkg.version);
  const versions = Array.isArray(record.versions) ? record.versions.map((entry) => ({
    version: textValue(entry?.version),
    deprecated: textValue(entry?.deprecated),
  })).filter((entry) => entry.version) : [];
  const current = versions.find((entry) => entry.version === latest);

  const card = element('li', 'package');
  const main = element('div', 'package-main');
  const marker = element('span', 'package-mark');
  marker.setAttribute('aria-hidden', 'true');
  main.append(marker);

  const info = element('div', 'package-info');
  const heading = element('div', 'package-heading');
  heading.append(element('h3', 'package-name', name));
  if (latest) heading.append(element('code', 'package-version', latest));
  info.append(heading);
  if (chinese || description) info.append(element('p', 'package-description', chinese || description));
  if (current?.deprecated) info.append(deprecationNote(current.deprecated));

  const metadata = element('div', 'package-meta');
  if (category) metadata.append(element('span', 'category', category));
  if (status) metadata.append(element('span', 'package-status', statusLabels.get(status) || status));
  for (const keyword of keywords) metadata.append(element('span', 'keyword', keyword));
  if (metadata.childElementCount > 0) info.append(metadata);
  main.append(info);

  const aside = element('div', 'package-aside');
  const date = element('time', 'package-date');
  date.hidden = true;
  setDate(date, pkg.date, dateFormat, '');
  if (!date.hidden) aside.append(date);
  const actions = packageLinks(pkg.links);
  if (actions.childElementCount > 0) aside.append(actions);
  if (aside.childElementCount > 0) main.append(aside);
  card.append(main);
  if (versions.length > 0) card.append(renderVersions(versions, latest));

  return { card, text: [name, chinese, description, ...keywords].join(' ').toLowerCase() };
}

function renderDirectory() {
  const query = searchInput.value.trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const matches = entries.filter((entry) => terms.every((term) => entry.text.includes(term)));
  const hasMatches = matches.length > 0;

  clearButton.hidden = !searchInput.value;
  packageCount.textContent = query ? '找到 ' + matches.length + ' 个插件' : entries.length + ' 个插件';
  pluginList.replaceChildren(...matches.map((entry) => entry.card));
  pluginList.hidden = !hasMatches;
  directoryState.hidden = hasMatches;

  if (!hasMatches) {
    directoryMessage.textContent = query ? '没有找到匹配的插件' : '目录暂无插件';
  }
}

async function loadDirectory(afterRetry = false) {
  directoryState.hidden = false;
  directoryMessage.textContent = '正在加载插件目录…';
  retryButton.hidden = true;
  searchInput.disabled = true;

  try {
    const response = await fetch(sourceUrl, { cache: 'no-cache' });
    if (!response.ok) throw new Error('无法读取插件目录');

    const catalog = await response.json();
    if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.objects)) {
      throw new TypeError('插件目录格式无效');
    }

    entries = catalog.objects.map(renderPackage);
    const checkedAt = document.getElementById('checked-at');
    if (checkedAt?.dateTime) setDate(checkedAt, checkedAt.dateTime, dateTimeFormat, '最近检查 ');
    setDate(generatedAt, catalog.generatedAt, dateTimeFormat, '内容更新 ');
    searchInput.disabled = false;
    renderDirectory();
    if (afterRetry) searchInput.focus();
  } catch {
    directoryMessage.textContent = '插件目录加载失败';
    retryButton.hidden = false;
    if (afterRetry) retryButton.focus();
  }
}

async function copySource() {
  try {
    await navigator.clipboard.writeText(sourceUrl.href);
    sourceFeedback.textContent = '已复制源地址';
  } catch {
    sourceInput.focus();
    sourceInput.select();
    sourceFeedback.textContent = '地址已选中，请手动复制';
  }
}

sourceInput.value = sourceUrl.href;
sourceInput.title = sourceUrl.href;
sourceInput.disabled = false;
sourceLink.href = sourceUrl.href;
sourceLink.hidden = false;
copyButton.disabled = false;

copyButton.addEventListener('click', copySource);
retryButton.addEventListener('click', () => loadDirectory(true));
searchInput.addEventListener('input', renderDirectory);
searchInput.form.addEventListener('submit', (event) => event.preventDefault());
clearButton.addEventListener('click', () => {
  searchInput.value = '';
  searchInput.focus();
  renderDirectory();
});

loadDirectory();
