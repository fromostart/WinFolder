// 任务纯函数：ID、标题兜底、URL 识别、排序、级联删除、移动防环等；不碰磁盘与窗口。

const { TASK_COLORS } = require('../shared/constants');

const URL_RE = /^(https?:\/\/|magnet:\?)/i;
const EDITABLE_FIELDS = ['title', 'note', 'url', 'app', 'icon', 'color', 'iconData', 'tabTitle', 'proc', 'pid', 'exePath'];

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function isUrl(text) {
  return URL_RE.test(String(text || '').trim());
}

function normalizeUrl(text) {
  const value = String(text || '').trim();
  return isUrl(value) ? value : '';
}

function domainOf(url) {
  const value = String(url || '');
  if (/^magnet:/i.test(value)) return 'magnet';
  try {
    return new URL(value).hostname.replace(/^www\./i, '');
  } catch (err) {
    return '';
  }
}

// 无标题时依次用域名 / 备注前 60 字 / 未命名任务兜底。
function deriveTitle(task) {
  const title = String(task.title || '').trim();
  if (title) return title;

  const url = String(task.url || '');
  if (url) {
    const domain = domainOf(url);
    if (domain) return domain;
    return url.length > 60 ? url.slice(0, 60) : url;
  }

  const note = String(task.note || '').trim();
  if (note) return note.slice(0, 60);

  return '未命名任务';
}

function nextOrder(tasks, parentId) {
  const parent = parentId || null;
  const siblings = tasks.filter((t) => (t.parentId || null) === parent);
  return siblings.reduce((max, t) => Math.max(max, Number(t.order) || 0), -1) + 1;
}

function createTask(partial, tasks) {
  const data = partial || {};
  const parentId = data.parentId || null;
  const rawTitle = String(data.title || '');
  let url = normalizeUrl(data.url);
  // 直接输入网址时自动放进 url 字段，标题留给域名兜底。
  if (!url && isUrl(rawTitle)) url = normalizeUrl(rawTitle);
  const title = url && isUrl(rawTitle) ? '' : rawTitle;
  const now = Date.now();

  const task = {
    id: makeId(),
    title,
    note: String(data.note || ''),
    url,
    domain: url ? domainOf(url) : '',
    app: String(data.app || ''),
    icon: String(data.icon || ''),
    color: String(data.color || TASK_COLORS[Math.floor(Math.random() * TASK_COLORS.length)]),
    iconData: String(data.iconData || ''),
    tabTitle: String(data.tabTitle || ''),
    proc: String(data.proc || ''),
    pid: Number(data.pid) || 0,
    exePath: String(data.exePath || ''),
    parentId,
    done: false,
    createdAt: now,
    updatedAt: 0,
    order: nextOrder(tasks, parentId),
  };
  task.title = deriveTitle(task);
  return task;
}

// 取任务自身 + 所有子孙的 id，供级联删除使用。
function collectSubtreeIds(tasks, rootId) {
  const ids = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of tasks) {
      if (!ids.has(task.id) && task.parentId && ids.has(task.parentId)) {
        ids.add(task.id);
        changed = true;
      }
    }
  }
  return [...ids];
}

// nodeId 是否等于 ancestorId 或位于其子树内（带环保护）。
function isInSubtree(tasks, ancestorId, nodeId) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let current = byId.get(nodeId);
  const guard = new Set();
  while (current && !guard.has(current.id)) {
    if (current.id === ancestorId) return true;
    guard.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return false;
}

function pickPatch(patch) {
  const clean = {};
  if (!patch || typeof patch !== 'object') return clean;
  for (const key of EDITABLE_FIELDS) {
    if (key in patch) clean[key] = patch[key];
  }
  return clean;
}

function byOrder(a, b) {
  return (Number(a.order) || 0) - (Number(b.order) || 0) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
}

module.exports = {
  normalizeUrl,
  domainOf,
  deriveTitle,
  nextOrder,
  createTask,
  collectSubtreeIds,
  isInSubtree,
  pickPatch,
  byOrder,
};
