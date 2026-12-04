// 获取网址最终的“浏览器标签名”：优先用隐藏 Chromium 窗口解析（含 JS/SPA），
// 失败再退回静态 HTML <title>，都拿不到就保留域名。

const http = require('http');
const https = require('https');
const { URL } = require('url');
const { TextDecoder } = require('util');
const { BrowserWindow, session } = require('electron');

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const MAX_BYTES = 96 * 1024;
const MAX_REDIRECTS = 3;
const MAX_WINDOWS = 2;
const LOAD_GRACE_MS = 900;
const LOAD_SECOND_MS = 2500;
const LOAD_TIMEOUT_MS = 7000;

// —— 静态 HTML 兜底 ——

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#(\d+);/g, (match, code) => String.fromCodePoint(Number(code) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => String.fromCodePoint(parseInt(code, 16) || 32))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function normalizeCharset(charset) {
  const value = String(charset || 'utf-8').toLowerCase();
  return value === 'gb2312' ? 'gbk' : value;
}

function decodeBuffer(buffer, charset) {
  try {
    return new TextDecoder(normalizeCharset(charset)).decode(buffer);
  } catch (err) {
    return buffer.toString('utf8');
  }
}

function parseTitle(buffer, contentType) {
  const headerCharset = /charset=([\w-]+)/i.exec(contentType || '');
  let text = decodeBuffer(buffer, headerCharset ? headerCharset[1] : 'utf-8');
  if (!/<title[^>]*>/i.test(text)) {
    const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(buffer.toString('latin1'));
    if (meta && normalizeCharset(meta[1]) !== 'utf-8') text = decodeBuffer(buffer, meta[1]);
  }
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
  if (!match) return '';
  return decodeEntities(match[1]).replace(/\s+/g, ' ').trim().slice(0, 120);
}

function requestOnce(target, redirectsLeft) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(target);
    } catch (err) {
      resolve('');
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      resolve('');
      return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const req = client.get(
      {
        hostname: parsed.hostname,
        port: parsed.port || undefined,
        path: parsed.pathname + parsed.search,
        timeout: 4000,
        headers: {
          'User-Agent': CHROME_UA,
          Accept: 'text/html,application/xhtml+xml',
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          requestOnce(next, redirectsLeft - 1).then(finish);
          return;
        }
        if (status !== 200) {
          res.resume();
          finish('');
          return;
        }

        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          if (size >= MAX_BYTES) return;
          const remain = MAX_BYTES - size;
          const slice = chunk.length > remain ? chunk.slice(0, remain) : chunk;
          chunks.push(slice);
          size += slice.length;
          if (size >= MAX_BYTES) {
            const title = parseTitle(Buffer.concat(chunks), res.headers['content-type']);
            res.destroy();
            finish(title);
          }
        });
        res.on('end', () => {
          finish(parseTitle(Buffer.concat(chunks), res.headers['content-type']));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish('');
    });
    req.on('error', () => finish(''));
  });
}

function fetchStaticTitle(url) {
  return requestOnce(url, MAX_REDIRECTS);
}

// —— 隐藏 Chromium 窗口解析 ——

const liveWindows = new Set();
const queue = [];
let activeCount = 0;
let titleSession = null;

// 标题窗口只需要 DOM 和脚本，屏蔽图片/媒体/字体以加快加载。
function getTitleSession() {
  if (titleSession) return titleSession;
  titleSession = session.fromPartition('winfolder-title');
  titleSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    const type = details.resourceType;
    if (type === 'image' || type === 'media' || type === 'font') {
      callback({ cancel: true });
      return;
    }
    callback({});
  });
  return titleSession;
}

function cleanTitle(value, url) {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  if (!title) return '';
  if (title.toLowerCase() === String(url || '').toLowerCase()) return '';
  // 有些站点会把地址直接当标题，这种不采用。
  if (/^https?:\/\//i.test(title)) return '';
  return title.slice(0, 120);
}

function pump() {
  while (activeCount < MAX_WINDOWS && queue.length) {
    const job = queue.shift();
    activeCount += 1;
    Promise.resolve()
      .then(job.run)
      .then(job.resolve)
      .catch(() => job.resolve(''))
      .finally(() => {
        activeCount -= 1;
        pump();
      });
  }
}

function enqueue(run) {
  return new Promise((resolve) => {
    queue.push({ run, resolve });
    pump();
  });
}

function fetchInBrowser(url) {
  return enqueue(
    () =>
      new Promise((resolve) => {
        let win = null;
        let finished = false;
        let graceTimer = null;
        let secondTimer = null;
        let hardTimer = null;
        let lastTitle = '';

        const finish = (value) => {
          if (finished) return;
          finished = true;
          clearTimeout(graceTimer);
          clearTimeout(secondTimer);
          clearTimeout(hardTimer);
          const title = cleanTitle(value, url);
          if (win && !win.isDestroyed()) {
            liveWindows.delete(win);
            win.destroy();
          }
          resolve(title);
        };

        try {
          win = new BrowserWindow({
            show: false,
            width: 900,
            height: 600,
            skipTaskbar: true,
            webPreferences: {
              session: getTitleSession(),
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: true,
              images: false,
              backgroundThrottling: false,
              spellcheck: false,
            },
          });
          liveWindows.add(win);
          win.setMenuBarVisibility(false);
          win.webContents.setAudioMuted(true);
          win.webContents.setUserAgent(CHROME_UA);
          win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

          win.webContents.on('page-title-updated', (event, title) => {
            if (title) lastTitle = title;
          });

          win.webContents.on('dom-ready', () => {
            // DOM 就绪即可读标题；再给 SPA 一次机会在异步数据后更新。
            const check = (delay) =>
              setTimeout(() => {
                const current = win && !win.isDestroyed() ? win.webContents.getTitle() : '';
                const title = cleanTitle(current || lastTitle, url);
                if (title) finish(title);
              }, delay);
            clearTimeout(graceTimer);
            clearTimeout(secondTimer);
            graceTimer = check(LOAD_GRACE_MS);
            secondTimer = check(LOAD_SECOND_MS);
          });

          win.webContents.on('did-fail-load', (event, code, desc, validatedURL, isMainFrame) => {
            if (isMainFrame) finish(lastTitle);
          });

          hardTimer = setTimeout(() => {
            const current = win && !win.isDestroyed() ? win.webContents.getTitle() : '';
            finish(current || lastTitle);
          }, LOAD_TIMEOUT_MS);

          win.loadURL(url).catch(() => finish(lastTitle));
        } catch (err) {
          finish('');
        }
      })
  );
}

async function fetchPageTitle(url) {
  const value = String(url || '').trim();
  if (!/^https?:\/\//i.test(value)) return '';

  const browserTitle = await fetchInBrowser(value);
  if (browserTitle) return browserTitle;

  const staticTitle = await fetchStaticTitle(value);
  return cleanTitle(staticTitle, value);
}

// —— 网站 favicon ——
// 抓取站点图标（PNG/ICO 转 base64），用于任务卡片的网页图标。

function requestBinary(target, redirectsLeft) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(target);
    } catch (err) {
      resolve(null);
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      resolve(null);
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = client.get(
      {
        hostname: parsed.hostname,
        port: parsed.port || undefined,
        path: parsed.pathname + parsed.search,
        timeout: 5000,
        headers: { 'User-Agent': CHROME_UA, Accept: 'image/*' },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          requestBinary(new URL(res.headers.location, parsed).toString(), redirectsLeft - 1).then(finish);
          return;
        }
        if (status !== 200) {
          res.resume();
          finish(null);
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size <= 512 * 1024) chunks.push(chunk);
        });
        res.on('end', () => finish({ buffer: Buffer.concat(chunks), contentType: res.headers['content-type'] }));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      finish(null);
    });
    req.on('error', () => finish(null));
  });
}

async function fetchFavicon(url) {
  const value = String(url || '').trim();
  if (!/^https?:\/\//i.test(value)) return '';
  try {
    const parsed = new URL(value);
    const candidates = [`https://${parsed.host}/favicon.ico`];
    for (const candidate of candidates) {
      const got = await requestBinary(candidate, 2);
      if (!got || !got.buffer || !got.buffer.length) continue;
      if (!/image\//i.test(got.contentType || '')) continue;
      return got.buffer.toString('base64');
    }
  } catch (err) {
    // 忽略
  }
  return '';
}

function destroyTitleWindows() {
  for (const win of [...liveWindows]) {
    try {
      win.destroy();
    } catch (err) {
      // 已销毁
    }
  }
  liveWindows.clear();
}

module.exports = { fetchPageTitle, fetchFavicon, destroyTitleWindows };
