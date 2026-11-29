import { resolve } from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? process.env.PW_API_PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = resolve(process.env.PW_DB_PATH ?? 'data/paisa-wapas.demo.db');
// master §1: every payment is a mocked 2-second success (fixed latency, not tuned to any target time)
const latencyMs = Number(process.env.PW_PROVIDER_LATENCY_MS ?? 2000);
const webDist = process.env.PW_WEB_DIST ?? resolve('dist/web');

const aiEnabled = process.env.PW_AI === 'live';
const { app, close } = createApp({ dbPath, latencyMs, webDist, ai: { enabled: aiEnabled, model: process.env.PW_AI_MODEL || undefined } });
const server = app.listen(port, host, () => {
  console.log(`Paisa Wapas demo on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (synthetic data, mock rails, no external calls)`);
  console.log(`  presenter console: http://localhost:${port}/demo`);
  console.log(`  database: ${dbPath}`);
  console.log(`  AI lines: ${aiEnabled ? `live model (${process.env.PW_AI_MODEL || 'claude-opus-5-5'}), 3 s timeout, canned fallback` : 'canned (set PW_AI=live to call the model)'}`);
});
// keep idle sockets open longer than clients reuse them, so a request never lands on a socket the server is closing (ECONNRESET)
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
const stop = () => {
  server.close();
  void close().finally(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
