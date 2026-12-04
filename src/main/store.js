// JSON 数据层：读写 %APPDATA%\winfolder\winfolder-data.json，并与默认配置合并。

const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { DEFAULT_SETTINGS } = require('../shared/constants');

const DATA_VERSION = 2;
const DIR_NAME = 'winfolder';
const FILE_NAME = 'winfolder-data.json';
let state = { version: DATA_VERSION, tasks: [], settings: { ...DEFAULT_SETTINGS } };

function dataDir() {
  return path.join(app.getPath('appData'), DIR_NAME);
}

function dataFile() {
  return path.join(dataDir(), FILE_NAME);
}

function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  return {
    id: String(raw.id),
    title: String(raw.title || ''),
    note: String(raw.note || ''),
    url: String(raw.url || ''),
    domain: String(raw.domain || ''),
    app: String(raw.app || ''),
    icon: String(raw.icon || ''),
    color: String(raw.color || ''),
    iconData: String(raw.iconData || ''),
    tabTitle: String(raw.tabTitle || ''),
    proc: String(raw.proc || ''),
    pid: Number(raw.pid) || 0,
    exePath: String(raw.exePath || ''),
    faviconFetched: !!raw.faviconFetched,
    parentId: raw.parentId ? String(raw.parentId) : null,
    done: !!raw.done,
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || 0,
    order: Number(raw.order) || 0,
  };
}

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    state = {
      version: DATA_VERSION,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map(normalizeTask).filter(Boolean) : [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    };
  } catch (err) {
    // 首次启动 / 文件损坏时回退到空数据，不让应用起不来。
    state = { version: DATA_VERSION, tasks: [], settings: { ...DEFAULT_SETTINGS } };
  }
  return state;
}

function save() {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(dataFile(), JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[winfolder] 保存数据失败：', err);
  }
}

function getState() {
  return state;
}

module.exports = { load, save, getState };
