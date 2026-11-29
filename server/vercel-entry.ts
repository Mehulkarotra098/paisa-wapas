import { createApp } from './app.js';

/**
 * Vercel Function entry (shared online preview). State lives in this instance's /tmp SQLite file,
 * so it resets when the instance is recycled after inactivity; the stage laptop runs `npm run demo`.
 */
const { app } = createApp({
  dbPath: process.env.PW_DB_PATH ?? '/tmp/paisa-wapas.demo.db',
  latencyMs: Number(process.env.PW_PROVIDER_LATENCY_MS ?? 2000),
  sse: false,
  hosted: true,
  ai: { enabled: process.env.PW_AI === 'live', model: process.env.PW_AI_MODEL || undefined },
});

export default app;
