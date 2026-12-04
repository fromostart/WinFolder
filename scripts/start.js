// 启动器：清除 ELECTRON_RUN_AS_NODE 后再拉起 Electron，避免主进程被当成 node 运行。

const path = require('path');
const { spawn } = require('child_process');

const electronPath = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, ['.'], {
  cwd: path.join(__dirname, '..'),
  env,
  stdio: 'inherit',
});

child.on('close', (code) => {
  process.exit(code === null ? 0 : code);
});
