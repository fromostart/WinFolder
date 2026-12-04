// Windows 抓取层：用系统自带 PowerShell + Win32 API 完成窗口拾取、图标提取与唤醒。
// 不编译原生模块；脚本路径在打包后会位于 asar.unpacked（见 package.json asarUnpack）。

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const POWERSHELL = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

function scriptPath() {
  // 打包后脚本在 asar.unpacked；开发态直接用项目里的 scripts 目录。
  const unpacked = path.join(
    process.resourcesPath || '',
    'app.asar.unpacked',
    'scripts',
    'pick_window.ps1'
  );
  if (process.resourcesPath && fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, '../../scripts/pick_window.ps1');
}

// 每次调用把结果写到临时 JSON，避免 PowerShell 控制台编码把中文标题弄乱。
function runAction(action, extra) {
  const outFile = path.join(
    os.tmpdir(),
    `winfolder-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    scriptPath(),
    '-Action',
    action,
    '-OutFile',
    outFile,
  ];
  Object.entries(extra || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    args.push(`-${key}`, String(value));
  });

  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      args,
      { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 },
      (err) => {
        let result = null;
        try {
          result = JSON.parse(fs.readFileSync(outFile, 'utf8'));
        } catch (readErr) {
          result = null;
        }
        fs.unlink(outFile, () => {});
        if (!result) {
          result = { ok: false, error: err ? String(err.message || err) : 'no-output' };
        }
        resolve(result);
      }
    );
  });
}

// 取鼠标当前位置的窗口（物理坐标在脚本内读取，避免 DPI 换算误差）。
function windowAtCursor() {
  return runAction('Point');
}

async function activateWindow(ref) {
  return runAction('Activate', {
    TargetPid: Number(ref && ref.pid) || 0,
    TargetProc: String((ref && ref.proc) || ''),
    TargetTitle: String((ref && ref.title) || ''),
  });
}

async function launchApp(ref) {
  const data = await runAction('Launch', {
    ExePath: String((ref && ref.exePath) || ''),
    TargetProc: String((ref && ref.proc) || ''),
    TargetApp: String((ref && ref.app) || ''),
  });
  return !!(data && data.ok);
}

async function iconForExe(exePath) {
  const data = await runAction('Icon', { ExePath: String(exePath || '') });
  return data && data.ok ? data : null;
}

module.exports = {
  windowAtCursor,
  activateWindow,
  launchApp,
  iconForExe,
};
