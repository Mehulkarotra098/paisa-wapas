// Starts the API (tsx watch) and the Vite dev server with a same-origin /api proxy. No keys needed.
import { spawn } from 'node:child_process';

const apiPort = process.env.PW_API_PORT ?? '5174';
const env = { ...process.env, PW_API_PORT: apiPort, PORT: apiPort, PW_WEB_DIST: 'none' };
const shell = process.platform === 'win32';
const procs = [
  spawn('npx', ['tsx', 'watch', '--clear-screen=false', 'server/index.ts'], { stdio: 'inherit', env: { ...env, NODE_OPTIONS: '--disable-warning=ExperimentalWarning' }, shell }),
  spawn('npx', ['vite'], { stdio: 'inherit', env, shell }),
];
const stop = () => {
  for (const p of procs) p.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => code && stop());
