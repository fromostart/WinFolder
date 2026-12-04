// 渲染层：三视图渲染、就地重命名、卡片内编辑、树形拖拽、链接导入与设置开关。

// 用 IIFE 包一层，避免顶层 const bridge 与 contextBridge 暴露的 window.bridge 冲突。
(function () {
const bridge = window.bridge;
const COLORS = (bridge && bridge.constants && bridge.constants.taskColors) || ['#007AFF'];
// 一级分支配色：同一分支下所有后代继承该颜色（通过 buildTreeRows 的行上下文传递）。
const BRANCH_COLORS = ['#1685FF', '#16C96B', '#FF9900', '#A855F7'];

// 拖到左侧连接线时用于把横坐标换算成层级；直接读 CSS 变量，避免两处各写一套缩进值。
const ROOT_STYLE = getComputedStyle(document.documentElement);
const TREE_METRICS = {
  indent: parseFloat(ROOT_STYLE.getPropertyValue('--tree-indent')) || 24,
  dotX: parseFloat(ROOT_STYLE.getPropertyValue('--tree-dot-x')) || 14,
};

const els = {
  list: document.getElementById('list'),
  count: document.getElementById('taskCount'),
  newTaskInput: document.getElementById('newTaskInput'),
  addBlankBtn: document.getElementById('addBlankBtn'),
  pickBtn: document.getElementById('pickBtn'),
  linksBtn: document.getElementById('linksBtn'),
  clipBtn: document.getElementById('clipBtn'),
  pinBtn: document.getElementById('pinBtn'),
  minBtn: document.getElementById('minBtn'),
  linksPanel: document.getElementById('linksPanel'),
  linksClose: document.getElementById('linksClose'),
  linksInput: document.getElementById('linksInput'),
  linksImportBtn: document.getElementById('linksImportBtn'),
  doneToggle: document.getElementById('doneToggle'),
  doneChev: document.getElementById('doneChev'),
  doneCount: document.getElementById('doneCount'),
  doneList: document.getElementById('doneList'),
  toast: document.getElementById('toast'),
};

// 全局界面状态（集中声明，避免散落）
const state = {
  tasks: [],
  settings: {},
  view: 'tree',
  editingId: null, // 展开详情编辑的任务 id
  editDraft: null, // 详情编辑的草稿，绑定图标后重绘不丢输入
  renamingId: null, // 就地重命名的任务 id
  dragId: null, // 正在拖拽的任务 id
  dragOver: null, // { id, rowId, position: 'child' | 'before', type?: 'level', level? }
  rowIndex: new Map(), // 当前渲染的树行：id -> { depth, chain, ... }，拖拽换算层级用
  doneOpen: true,
  busy: false,
  linksOpen: false,
};

const activating = new Set(); // 唤醒窗口防连点

// —— 小工具 ——

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

function findTask(id) {
  return state.tasks.find((task) => task.id === id) || null;
}

function replaceTask(task) {
  if (!task) return;
  const index = state.tasks.findIndex((item) => item.id === task.id);
  if (index >= 0) state.tasks[index] = task;
  else state.tasks.push(task);
}

function sortByOrder(a, b) {
  return (Number(a.order) || 0) - (Number(b.order) || 0) ||
    (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
}

function isInSubtree(ancestorId, nodeId) {
  const byId = new Map(state.tasks.map((task) => [task.id, task]));
  let current = byId.get(nodeId);
  const guard = new Set();
  while (current && !guard.has(current.id)) {
    if (current.id === ancestorId) return true;
    guard.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return false;
}

let toastTimer = null;
function toast(message) {
  if (!message) return;
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2400);
}

function setBusy(busy) {
  state.busy = busy;
  document.body.classList.toggle('busy', busy);
}

// —— 启动 / 渲染 ——

async function boot() {
  bindStaticEvents();
  try {
    const data = await bridge.loadData();
    state.tasks = Array.isArray(data.tasks) ? data.tasks : [];
    state.settings = data.settings || {};
    state.view = ['tree', 'queue', 'stack'].includes(state.settings.mode)
      ? state.settings.mode
      : 'tree';
  } catch (err) {
    toast('数据加载失败');
  }

  bindBridgeEvents();
  renderAll();
}

function renderAll() {
  renderHeader();
  renderList();
  renderDone();
}

function renderHeader() {
  const alive = state.tasks.filter((task) => !task.done);
  els.count.textContent = String(alive.length);

  document.querySelectorAll('.view-btn').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === state.view);
  });

  els.pinBtn.classList.toggle('active', !!state.settings.alwaysOnTop);
  els.pinBtn.title = state.settings.alwaysOnTop ? '已置顶，点击取消' : '未置顶，点击置顶';

  els.clipBtn.classList.toggle('active', !!state.settings.clipboardWatch);
  els.clipBtn.textContent = state.settings.clipboardWatch ? '剪贴板 开' : '剪贴板 关';
}

function renderList() {
  const alive = state.tasks.filter((task) => !task.done);
  if (!alive.length) {
    state.rowIndex = new Map();
    els.list.innerHTML = '<div class="empty">还没有待办<br>输入文字回车，或用上方按钮抓取窗口</div>';
    return;
  }

  const rows = state.view === 'tree' ? buildTreeRows(alive) : buildFlatRows(alive);
  state.rowIndex = new Map(rows.map((row) => [row.task.id, row]));
  els.list.innerHTML = rows.map((row) => rowHTML(row)).join('');
}

function renderDone() {
  const done = state.tasks
    .filter((task) => task.done)
    .sort((a, b) => (Number(b.updatedAt) || Number(b.createdAt) || 0) - (Number(a.updatedAt) || Number(a.createdAt) || 0));

  els.doneCount.textContent = String(done.length);
  els.doneChev.classList.toggle('collapsed', !state.doneOpen);
  els.doneList.hidden = !state.doneOpen;
  els.doneList.innerHTML = done.length
    ? done.map((task) => doneRowHTML(task)).join('')
    : '<div class="done-empty">暂无已完成任务</div>';
}

// 构建树形行：一级节点依次取分支配色，后代统一继承所属分支色。
// guides 记录每一层祖先"是否还有后续兄弟"，供连接线决定竖线在哪一级延续。
function buildTreeRows(alive) {
  const byId = new Map(alive.map((task) => [task.id, task]));
  const children = new Map();

  for (const task of alive) {
    const parentId = task.parentId && byId.has(task.parentId) ? task.parentId : null;
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(task);
  }
  for (const list of children.values()) list.sort(sortByOrder);

  const rows = [];
  let colorSeed = 0;

  function walk(parentId, depth, inheritedColor, guides, ancestors) {
    const kids = children.get(parentId) || [];
    kids.forEach((task, index) => {
      const color = inheritedColor || BRANCH_COLORS[colorSeed++ % BRANCH_COLORS.length];
      const isLast = index === kids.length - 1;
      const chain = ancestors.concat(task.id); // 根 -> 当前节点，拖到连接线时按层取祖先
      rows.push({ task, depth, color, guides, chain, isFirst: index === 0, isLast });
      walk(task.id, depth + 1, color, guides.concat(!isLast), chain);
    });
  }

  walk(null, 0, null, [], []);
  return rows;
}

function buildFlatRows(alive) {
  const sorted = alive.slice().sort((a, b) => {
    const diff = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
    return state.view === 'queue' ? diff : -diff;
  });
  return sorted.map((task, index) => ({
    task,
    depth: 0,
    guides: [],
    chain: [task.id],
    color: BRANCH_COLORS[0],
    index,
    isFirst: index === 0,
    isLast: index === sorted.length - 1,
  }));
}

function iconSource(value) {
  const data = String(value || '');
  return data ? `data:image/png;base64,${data}` : '';
}

// 白色 SVG 图形：有网址用地球，纯窗口任务用文档。
const GLYPH_GLOBE =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">' +
  '<circle cx="8" cy="8" r="6"/><ellipse cx="8" cy="8" rx="2.6" ry="6"/>' +
  '<path d="M2.2 6.2h11.6M2.2 9.8h11.6"/></svg>';
const GLYPH_DOC =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">' +
  '<path d="M4 1.8h5.2L12 4.6v9.6H4z"/><path d="M9 2v3h3"/></svg>';

// 卡片内的小图标（线条风格，颜色跟随 currentColor）。
const ICON_CHECK =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 8.3 6.3 11.2l6.3-6.4"/></svg>';
const ICON_WAKE =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.9" y="2.6" width="12.2" height="8.8" rx="1.6"/><path d="M5.7 13.6h4.6M8 11.4v2.2"/></svg>';
const ICON_EDIT =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.8 2.5a1.7 1.7 0 0 1 2.4 2.4L5.7 12.4l-3.1.9.9-3z"/><path d="m9.6 3.7 2.4 2.4"/></svg>';
const ICON_TRASH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 4.4h10.8"/><path d="M6.3 4.4V2.8h3.4v1.6"/><path d="M4.2 4.4l.7 8.6a1 1 0 0 0 1 .9h4.2a1 1 0 0 0 1-.9l.7-8.6"/><path d="M6.6 7v4M9.4 7v4"/></svg>';
const ICON_OPEN =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11 11 5"/><path d="M5.8 5H11v5.2"/></svg>';

// 按名字哈希取色：同一来源应用总是得到同一个颜色。
function hashHue(text) {
  const str = String(text || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  return hash;
}

function tileColor(task) {
  const key = task.app || task.proc || task.domain || task.title || '';
  return COLORS[hashHue(key) % COLORS.length];
}

function iconHTML(task) {
  if (task.iconData) {
    return `<img src="${escapeHtml(iconSource(task.iconData))}" alt="">`;
  }
  return task.url ? GLYPH_GLOBE : GLYPH_DOC;
}

// 相对时间：卡片右侧的轻量时间信息（如 8天）。
function relativeTime(value) {
  const ts = Number(value) || 0;
  if (!ts) return '';
  const diff = Date.now() - ts;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.floor(diff / 60000))}分钟`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}小时`;
  if (diff < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)}天`;
  const date = new Date(ts);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function exactTime(value) {
  const ts = Number(value) || 0;
  if (!ts) return '';
  const date = new Date(ts);
  const pad = (num) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function metaLineHTML(task) {
  const parts = [];
  if (task.app) {
    parts.push(`<span class="pill">${escapeHtml(task.app)}</span>`);
  }
  if (task.url) {
    parts.push(
      `<span class="meta-domain link" data-act="openUrl" title="${escapeHtml(task.url)}">${escapeHtml(task.domain || task.url)}</span>`
    );
  } else if (task.note) {
    parts.push(`<span class="meta-domain">${escapeHtml(task.note.slice(0, 60))}</span>`);
  }
  parts.push(
    `<span class="card-time" title="创建于 ${escapeHtml(exactTime(task.createdAt))}">${relativeTime(task.createdAt)}</span>`
  );
  return `<div class="card-meta">${parts.join('')}</div>`;
}

// 树形连接线：祖先延续线 + 本节点上下竖线 + 圆点 + 到卡片的横线。
// 竖线的 x 由层级通过 CSS 变量计算，高度由行高（卡片自适应高度）决定。
function railHTML(row) {
  const depth = row.depth || 0;
  const lines = [];

  (row.guides || []).forEach((continues, level) => {
    if (continues) lines.push(`<i class="rail-line through" style="--lvl:${level}"></i>`);
  });

  if (depth > 0 || !row.isFirst) {
    // 只有首个子节点需要把入线向上伸进父卡片下方的间距，其余行由上一行覆盖间距。
    const first = depth > 0 && row.isFirst ? ' first' : '';
    lines.push(`<i class="rail-line up${first}" style="--lvl:${depth}"></i>`);
  }
  if (!row.isLast) {
    lines.push(`<i class="rail-line down" style="--lvl:${depth}"></i>`);
  }

  return `<div class="rail" aria-hidden="true">${lines.join('')}` +
    `<span class="rail-dot" style="--lvl:${depth}"></span>` +
    `<span class="rail-link" style="--lvl:${depth}"></span></div>`;
}

function rowHTML(row) {
  const task = row.task;
  const editing = state.editingId === task.id;

  const title = state.renamingId === task.id
    ? `<input class="rename-input" data-role="rename" value="${escapeHtml(task.title)}">`
    : `<span class="title" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</span>`;

  const queueIndex = state.view === 'queue' && typeof row.index === 'number'
    ? `<span class="qindex">#${row.index + 1}</span>`
    : '';

  const openBtn = task.url
    ? `<button class="card-open" data-act="open" title="打开网址">${ICON_OPEN}</button>`
    : (hasWindowBinding(task)
      ? `<button class="card-open" data-act="activate" title="唤醒窗口">${ICON_WAKE}</button>`
      : '');

  const iconAction = hasWindowBinding(task)
    ? '点击唤醒窗口'
    : (task.url ? '点击打开链接' : '未绑定窗口');

  return `
    <div class="row${editing ? ' editing' : ''}" data-id="${task.id}" data-depth="${row.depth || 0}" style="--depth:${row.depth || 0};--c:${row.color}">
      ${railHTML(row)}
      <div class="node">
        <div class="card" draggable="true">
          <button class="check${task.done ? ' on' : ''}" data-act="toggle" title="${task.done ? '标记未完成' : '标记完成'}">${ICON_CHECK}</button>
          <button class="app-icon${task.iconData ? ' has-img' : ''}" style="--ic:${tileColor(task)}" data-act="activate" title="${escapeHtml(task.app || '来源应用')} · ${iconAction}">${iconHTML(task)}</button>
          <div class="card-main">
            <div class="card-titleline">${title}${queueIndex}${openBtn}</div>
            ${metaLineHTML(task)}
          </div>
          <div class="ops">
            <button data-act="activate" title="唤醒窗口；未打开则打开链接或启动应用">${ICON_WAKE}</button>
            <button data-act="edit" title="编辑">${ICON_EDIT}</button>
            <button data-act="delete" title="删除">${ICON_TRASH}</button>
          </div>
        </div>
        ${editing ? editorHTML(task) : ''}
      </div>
    </div>`;
}

function editorHTML(task) {
  const draft = state.editDraft || {};
  const icon = draft.iconData
    ? `<img src="${escapeHtml(iconSource(draft.iconData))}" alt="">`
    : '';

  return `
    <div class="editor" data-id="${task.id}">
      <label>标题<input data-field="title" value="${escapeHtml(draft.title || '')}"></label>
      <label>备注<textarea data-field="note" rows="2">${escapeHtml(draft.note || '')}</textarea></label>
      <label>网址<input data-field="url" value="${escapeHtml(draft.url || '')}" placeholder="https://" spellcheck="false"></label>
      <div class="editor-info">
        ${icon}
        <span data-role="appLabel">${escapeHtml(draft.app || '未绑定应用')}</span>
      </div>
      <div class="editor-foot">
        <button class="ghost" data-act="bindIcon">绑定应用图标</button>
        <span class="spacer"></span>
        <button class="ghost" data-act="cancelEdit">关闭</button>
        <button class="primary" data-act="saveEdit">保存</button>
      </div>
    </div>`;
}

function doneRowHTML(task) {
  return `
    <div class="done-row" data-id="${task.id}">
      <button class="check on" data-act="restore" title="恢复">${ICON_CHECK}</button>
      <div class="done-body">
        <div class="done-title">${escapeHtml(task.title)}</div>
        ${task.url ? `<div class="meta"><span class="meta-domain link" data-act="openUrl">${escapeHtml(task.domain || task.url)}</span></div>` : ''}
      </div>
      <button class="del" data-act="delete" title="删除">${ICON_TRASH}</button>
    </div>`;
}

// —— 任务操作 ——

async function createTask(text) {
  try {
    const task = await bridge.addTask(text);
    if (task) {
      replaceTask(task);
      renderAll();
      els.list.scrollTop = els.list.scrollHeight;
    }
    return task;
  } catch (err) {
    toast('添加失败');
    return null;
  }
}

async function addBlankTask() {
  const task = await createTask('');
  if (task) startRename(task.id);
}

async function removeTask(id) {
  const task = findTask(id);
  if (!task) return;

  try {
    const removed = await bridge.deleteTask(id);
    const set = new Set(Array.isArray(removed) ? removed : [id]);
    state.tasks = state.tasks.filter((item) => !set.has(item.id));
    if (state.editingId === id) closeEditor();
    if (state.renamingId === id) state.renamingId = null;
    renderAll();
  } catch (err) {
    toast('删除失败');
  }
}

async function toggleTask(id) {
  const task = findTask(id);
  if (!task) return;
  try {
    const updated = await bridge.toggleDone(id, !task.done);
    if (updated) replaceTask(updated);
    if (state.editingId === id && updated && updated.done) closeEditor();
    renderAll();
  } catch (err) {
    toast('更新失败');
  }
}

function startRename(id) {
  if (!findTask(id)) return;
  state.renamingId = id;
  state.editingId = null;
  state.editDraft = null;
  renderAll();
  requestAnimationFrame(() => {
    const input = els.list.querySelector(`.row[data-id="${id}"] .rename-input`);
    if (input) {
      input.focus();
      input.select();
    }
  });
}

async function commitRename(id, rawValue) {
  const task = findTask(id);
  if (!task) return;
  const title = String(rawValue || '').trim();
  if (title === task.title) return;
  try {
    const updated = await bridge.updateTask(id, { title });
    if (updated) replaceTask(updated);
  } catch (err) {
    toast('重命名失败');
  }
}

function openEditor(id) {
  const task = findTask(id);
  if (!task) return;
  state.renamingId = null;
  state.editingId = id;
  state.editDraft = {
    title: task.title,
    note: task.note,
    url: task.url,
    app: task.app,
    proc: task.proc,
    pid: task.pid,
    exePath: task.exePath || '',
    icon: task.icon,
    iconData: task.iconData,
  };
  renderAll();
}

function closeEditor() {
  state.editingId = null;
  state.editDraft = null;
}

async function saveEditor(id) {
  const draft = state.editDraft;
  if (!draft) return;
  try {
    const updated = await bridge.updateTask(id, {
      title: draft.title,
      note: draft.note,
      url: draft.url,
      app: draft.app,
      proc: draft.proc,
      pid: draft.pid,
      exePath: draft.exePath || '',
      icon: draft.icon,
      iconData: draft.iconData,
    });
    if (updated) replaceTask(updated);
    closeEditor();
    renderAll();
  } catch (err) {
    toast('保存失败');
  }
}

async function bindAppIcon() {
  if (!state.editDraft) return;
  try {
    const result = await bridge.pickAppIcon();
    if (!result) return;
    if (!result.ok) {
      toast('未能读取该应用图标');
      return;
    }
    state.editDraft.app = result.app || '';
    state.editDraft.proc = result.proc || '';
    state.editDraft.exePath = result.exePath || '';
    state.editDraft.iconData = result.iconData || '';
    state.editDraft.pid = 0; // 换了绑定程序后旧 pid 不再可信
    renderAll();
  } catch (err) {
    toast('绑定图标失败');
  }
}

async function activateTask(task) {
  if (!task || activating.has(task.id)) return;
  const hasWindow = hasWindowBinding(task);
  if (!hasWindow && !task.url) {
    toast('该任务没有绑定窗口或链接');
    return;
  }
  activating.add(task.id);
  try {
    const result = await bridge.activateWindow({
      pid: Number(task.pid) || 0,
      proc: task.proc || '',
      app: task.app || '',
      exePath: task.exePath || '',
      title: task.tabTitle || task.title,
      url: task.url || '',
    });
    if (!result || !result.ok) {
      toast('没有找到可唤醒的窗口');
    } else if (result.action === 'focused') {
      if (result.already) toast('来源窗口已经在前台');
      else toast(result.foreground === false ? '窗口已找到，但未能切到前台' : '已唤醒来源窗口');
    } else if (result.action === 'opened') {
      toast('来源窗口未打开，已打开链接');
    } else if (result.action === 'launched') {
      toast('来源窗口未打开，已启动应用');
    }
  } catch (err) {
    toast('唤醒失败');
  } finally {
    setTimeout(() => activating.delete(task.id), 800);
  }
}

function hasWindowBinding(task) {
  return !!task && (Number(task.pid) > 0 || !!task.proc || !!task.exePath);
}

async function openTaskUrl(task, options) {
  if (!task || !task.url) return;
  const markDone = !options || options.markDone !== false;
  try {
    const opened = await bridge.openUrl(task.url);
    if (opened && markDone && state.settings.openBehavior === 'done' && !task.done) {
      await toggleTask(task.id);
    }
  } catch (err) {
    toast('打开网址失败');
  }
}

// —— 拾取 / 链接导入 ——

async function doPick() {
  if (state.busy) return;
  setBusy(true);
  try {
    const task = await bridge.pickWindow();
    if (task) {
      replaceTask(task);
      renderAll();
    }
  } catch (err) {
    toast('拾取失败');
  } finally {
    setBusy(false);
  }
}

// —— 拖拽（仅树形视图） ——

function clearDropClasses() {
  els.list.querySelectorAll('.drop-child, .drop-before, .drop-invalid, .drop-level, .drop-level-self').forEach((node) => {
    node.classList.remove('drop-child', 'drop-before', 'drop-invalid', 'drop-level', 'drop-level-self');
    node.style.removeProperty('--drop-lvl');
    delete node.dataset.dropLabel;
  });
}

function clearDragState() {
  state.dragId = null;
  state.dragOver = null;
  document.body.classList.remove('dragging');
  clearDropClasses();
  els.list.querySelectorAll('.row.dragging').forEach((node) => {
    node.classList.remove('dragging');
  });
}

function handleDragStart(event) {
  const card = event.target.closest('.card');
  if (!card) {
    event.preventDefault();
    return;
  }
  const row = card.closest('.row');
  if (!row) return;

  state.dragId = row.dataset.id;
  state.dragOver = null;
  document.body.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
  try {
    event.dataTransfer.setData('text/plain', state.dragId);
  } catch (err) {
    // 忽略
  }

  // 自定义拖拽影像：默认影像在 Windows 下容易发黑，用白底克隆卡片代替。
  const rect = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.style.width = `${rect.width}px`;
  document.body.appendChild(ghost);
  try {
    event.dataTransfer.setDragImage(
      ghost,
      Math.max(0, event.clientX - rect.left),
      Math.max(0, event.clientY - rect.top)
    );
  } catch (err) {
    // 忽略
  }
  setTimeout(() => ghost.remove(), 0);

  row.classList.add('dragging');
}

function handleDragOver(event) {
  if (!state.dragId) return;

  const row = event.target.closest('.row');
  clearDropClasses();

  if (!row) {
    event.dataTransfer.dropEffect = 'none';
    state.dragOver = null;
    return;
  }

  const targetId = row.dataset.id;
  const dragId = state.dragId;
  const isSelf = targetId === dragId;

  // 拖到自己的子孙卡片上无效，避免形成环；连接线区域单独处理。
  if (!isSelf && isInSubtree(dragId, targetId)) {
    event.dataTransfer.dropEffect = 'none';
    row.classList.add('drop-invalid');
    state.dragOver = null;
    return;
  }

  const rect = row.getBoundingClientRect();

  // 拖到左侧连接线区域：横坐标决定目标层级，松手后把任务插入该层对应分支之前。
  if (state.view === 'tree') {
    const rail = row.querySelector('.rail');
    if (rail) {
      const railRect = rail.getBoundingClientRect();
      if (event.clientX >= railRect.left && event.clientX < railRect.right) {
        const info = state.rowIndex.get(targetId);
        const depth = info ? info.depth : Number(row.dataset.depth) || 0;
        const rawLevel = Math.round(
          (event.clientX - railRect.left - TREE_METRICS.dotX) / TREE_METRICS.indent
        );
        const level = Math.max(0, Math.min(depth, rawLevel));

        // 拖在自己这一行时只能往更浅的层级提；落在当前层级等于没变化。
        if (isSelf && level === depth) {
          event.dataTransfer.dropEffect = 'none';
          state.dragOver = null;
          return;
        }

        const target = (info && info.chain[level]) || targetId;

        if (target === dragId) {
          event.dataTransfer.dropEffect = 'none';
          row.classList.add('drop-invalid');
          state.dragOver = null;
          return;
        }

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        row.style.setProperty('--drop-lvl', String(level));
        row.dataset.dropLabel = level === 0 ? '移到根级' : `移到第 ${level} 级`;
        row.classList.add('drop-level');
        if (level === depth) row.classList.add('drop-level-self');
        state.dragOver = { id: target, rowId: targetId, position: 'before', type: 'level', level };
        return;
      }
    }
  }

  // 卡片区域仍保持原来的“子级 / 同级排序”语义，拖到自己身上不处理。
  if (isSelf) {
    event.dataTransfer.dropEffect = 'none';
    state.dragOver = null;
    return;
  }

  // 队列/堆栈没有“同级排序”的视觉意义，整张卡片都作为“加入子级”目标。
  const position = state.view === 'tree' && event.clientY - rect.top < 10 ? 'before' : 'child';

  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  row.classList.add(position === 'before' ? 'drop-before' : 'drop-child');
  state.dragOver = { id: targetId, rowId: targetId, position };
}

async function handleDrop(event) {
  if (!state.dragId) return;

  const row = event.target.closest('.row');
  const dragId = state.dragId;
  const over = state.dragOver;
  clearDragState();

  if (!row || !over || row.dataset.id !== over.rowId) return;
  if (isInSubtree(dragId, over.id)) {
    toast('不能拖到自己的子任务里');
    return;
  }

  event.preventDefault();
  try {
    const tasks = await bridge.moveTask({
      id: dragId,
      targetId: over.id,
      position: over.position,
    });
    if (Array.isArray(tasks)) state.tasks = tasks;
    if (over.type === 'level') {
      toast(over.level === 0 ? '已移到根级' : `已移到第 ${over.level} 级`);
    } else if (state.view !== 'tree' && over.position === 'child') {
      // 扁平视图里看不出层级，加入子级后自动切回树形。
      state.view = 'tree';
      state.settings.mode = 'tree';
      bridge.updateSettings({ mode: 'tree' }).catch(() => {});
      toast('已加入子任务，切换到树形视图');
    }
    renderAll();
  } catch (err) {
    toast('移动失败');
  }
}

// —— 撤回拖动（Ctrl+Z） ——

async function undoLastMove() {
  try {
    const tasks = await bridge.undoMove();
    if (!Array.isArray(tasks)) {
      toast('没有可撤回的拖动');
      return;
    }
    state.tasks = tasks;
    renderAll();
    toast('已撤回上一次拖动');
  } catch (err) {
    toast('撤回失败');
  }
}

// —— 链接导入 ——

function toggleLinks(force) {
  const next = typeof force === 'boolean' ? force : !state.linksOpen;
  state.linksOpen = next;
  els.linksPanel.hidden = !next;
  els.linksBtn.classList.toggle('active', next);
  if (next) {
    els.linksInput.focus();
  }
}

async function importLinks() {
  const text = els.linksInput.value.trim();
  if (!text) {
    toast('请先粘贴链接');
    return;
  }

  try {
    const result = await bridge.importLinks(text);
    if (!result) {
      toast('导入失败');
      return;
    }
    state.tasks = Array.isArray(result.tasks) ? result.tasks : state.tasks;
    renderAll();
    toast(`导入 ${result.added} 条，跳过 ${result.skipped} 条`);
    if (result.added) {
      els.linksInput.value = '';
      toggleLinks(false);
    }
  } catch (err) {
    toast('导入失败');
  }
}

// —— 设置与窗口 ——

async function switchView(view) {
  if (state.view === view) return;
  state.view = view;
  renderAll();
  try {
    const settings = await bridge.updateSettings({ mode: view });
    if (settings) state.settings = settings;
  } catch (err) {
    // 视图切换失败不阻塞使用
  }
}

async function togglePin() {
  try {
    const pinned = await bridge.togglePin();
    state.settings.alwaysOnTop = !!pinned;
    renderHeader();
    toast(pinned ? '窗口已置顶' : '已取消置顶');
  } catch (err) {
    toast('切换置顶失败');
  }
}

async function toggleClipboard() {
  const next = !state.settings.clipboardWatch;
  try {
    const settings = await bridge.updateSettings({ clipboardWatch: next });
    if (settings) state.settings = settings;
    renderHeader();
    toast(next ? '剪贴板监听已开启' : '剪贴板监听已关闭');
  } catch (err) {
    toast('切换剪贴板监听失败');
  }
}

// —— 事件绑定 ——

function bindStaticEvents() {
  // Ctrl+Z 撤回上一次拖动；输入框内交给原生文本撤销。
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return;
    if (String(event.key).toLowerCase() !== 'z') return;
    const tag = (event.target && event.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    event.preventDefault();
    undoLastMove();
  });

  els.newTaskInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    const text = els.newTaskInput.value.trim();
    if (!text) return;
    els.newTaskInput.value = '';
    createTask(text);
  });

  els.addBlankBtn.addEventListener('click', () => addBlankTask());

  document.querySelectorAll('.view-btn').forEach((button) => {
    button.addEventListener('click', () => switchView(button.dataset.view));
  });

  els.pinBtn.addEventListener('click', togglePin);
  els.minBtn.addEventListener('click', () => bridge.hideWindow());
  els.minBtn.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    bridge.quitApp();
  });

  els.pickBtn.addEventListener('click', doPick);
  els.linksBtn.addEventListener('click', () => toggleLinks());
  els.clipBtn.addEventListener('click', toggleClipboard);

  els.linksClose.addEventListener('click', () => toggleLinks(false));
  els.linksImportBtn.addEventListener('click', importLinks);
  els.linksInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      toggleLinks(false);
    } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      importLinks();
    }
  });

  els.doneToggle.addEventListener('click', () => {
    state.doneOpen = !state.doneOpen;
    renderDone();
  });

  els.list.addEventListener('click', handleListClick);
  els.list.addEventListener('keydown', handleListKeydown);
  els.list.addEventListener('focusout', handleListFocusOut);
  els.list.addEventListener('input', handleListInput);
  // 图标加载失败（自定义图标损坏 / favicon 失效）时回退到线条图形，避免破图。
  els.list.addEventListener('error', (event) => {
    const img = event.target;
    if (!img || img.tagName !== 'IMG') return;
    const tile = img.closest('.app-icon');
    if (!tile) return;
    const row = img.closest('.row');
    const task = row ? findTask(row.dataset.id) : null;
    img.remove();
    tile.classList.remove('has-img');
    tile.insertAdjacentHTML('afterbegin', task && task.url ? GLYPH_GLOBE : GLYPH_DOC);
  }, true);
  els.list.addEventListener('dragstart', handleDragStart);
  els.list.addEventListener('dragover', handleDragOver);
  els.list.addEventListener('drop', handleDrop);
  els.list.addEventListener('dragend', clearDragState);

  els.doneList.addEventListener('click', handleDoneClick);
}

function handleListClick(event) {
  const row = event.target.closest('.row');
  if (!row) return;
  const id = row.dataset.id;
  const task = findTask(id);
  if (!task) return;

  const actionEl = event.target.closest('[data-act]');
  if (actionEl) {
    const action = actionEl.dataset.act;
    if (action === 'toggle') toggleTask(id);
    else if (action === 'edit') openEditor(id);
    else if (action === 'delete') removeTask(id);
    else if (action === 'activate') activateTask(task);
    else if (action === 'open') openTaskUrl(task, { markDone: false });
    else if (action === 'openUrl') openTaskUrl(task);
    else if (action === 'saveEdit') saveEditor(id);
    else if (action === 'cancelEdit') {
      closeEditor();
      renderAll();
    } else if (action === 'bindIcon') bindAppIcon();
    return;
  }

  if (event.target.closest('.rename-input')) return;
  if (event.target.closest('.editor')) return;

  // 点任务直接打开网址；有绑定来源窗口时优先唤醒窗口；没有网址时点标题进入就地重命名。
  if (task.url) {
    if (hasWindowBinding(task)) activateTask(task);
    else openTaskUrl(task, { markDone: false });
  } else if (event.target.closest('.title')) {
    startRename(id);
  } else if (hasWindowBinding(task)) {
    activateTask(task);
  }
}

function handleListKeydown(event) {
  const row = event.target.closest('.row');
  if (!row) return;
  const id = row.dataset.id;

  if (event.target.classList.contains('rename-input')) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.target.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.target.dataset.cancel = '1';
      event.target.blur();
    }
    return;
  }

  if (event.target.matches('.editor input') && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    saveEditor(id);
  }
}

async function handleListFocusOut(event) {
  const input = event.target;
  if (!input.classList || !input.classList.contains('rename-input')) return;

  const row = input.closest('.row');
  if (!row) return;
  const id = row.dataset.id;
  if (state.renamingId !== id) return;

  const cancel = input.dataset.cancel === '1';
  const value = input.value;
  state.renamingId = null;
  if (cancel) {
    renderAll();
    return;
  }
  await commitRename(id, value);
  renderAll();
}

function handleListInput(event) {
  const field = event.target.dataset ? event.target.dataset.field : '';
  if (!field || !state.editDraft) return;
  state.editDraft[field] = event.target.value;
}

function handleDoneClick(event) {
  const row = event.target.closest('.done-row');
  if (!row) return;
  const id = row.dataset.id;
  const task = findTask(id);
  if (!task) return;

  const actionEl = event.target.closest('[data-act]');
  if (!actionEl) return;
  const action = actionEl.dataset.act;
  if (action === 'restore') toggleTask(id);
  else if (action === 'delete') removeTask(id);
  else if (action === 'openUrl') openTaskUrl(task);
}

function bindBridgeEvents() {
  bridge.on(bridge.events.TASK_ADDED, (task) => {
    if (!task) return;
    replaceTask(task);
    renderAll();
  });

  bridge.on(bridge.events.APP_CAPTURED, (task) => {
    if (!task) return;
    replaceTask(task);
    renderAll();
  });

  bridge.on(bridge.events.TOAST, (message) => toast(message));
}

boot();
})();
