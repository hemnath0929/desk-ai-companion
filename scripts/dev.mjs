import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');

function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

async function run() {
  const tscBuild = spawn('npm', ['run', 'build:electron'], {
    stdio: 'inherit',
    shell: true,
  });
  await new Promise((resolve, reject) => {
    tscBuild.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`tsc failed with ${code}`)),
    );
  });

  const vite = spawn('npx', ['vite'], { stdio: 'inherit', shell: true });
  await waitForServer('http://localhost:5173');

  const electron = spawn(electronBinary, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' },
  });

  const cleanup = () => {
    vite.kill();
    electron.kill();
  };

  electron.on('close', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
