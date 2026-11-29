import { resolve } from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? process.env.PW_API_PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = resolve(process.env.PW_DB_PATH ?? 'data/paisa-wapas.demo.db');
const latencyMs = Number(process.env.PW_PROVIDER_LATENCY_MS ?? 700);
const webDist = process.env.PW_WEB_DIST ?? resolve('dist/web');

const { app, close } = createApp({ dbPath, latencyMs, webDist });
const server = app.listen(port, host, () => {
  console.log(`Paisa Wapas demo on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (synthetic data, mock rails, no external calls)`);
  console.log(`  presenter console: http://localhost:${port}/demo`);
  console.log(`  database: ${dbPath}`);
});
const stop = () => {
  server.close();
  close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
