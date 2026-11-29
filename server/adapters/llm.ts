import Anthropic from '@anthropic-ai/sdk';

/**
 * The AI writes words; code computes every rupee (master §10.1).
 * Five decisions only (§10.2). Every call has a 3-second timeout and a canned fallback (§10.5),
 * and any amount the model mentions must equal one the engine computed, or the line is discarded (§10.4).
 * Live calls run only when PW_AI=live is set, so the stage never depends on the network.
 */
export type Decision = 'baki-suggest' | 'baki-dispute' | 'ak-release' | 'jod-match' | 'jod-preflight';
export const DECISIONS: Decision[] = ['baki-suggest', 'baki-dispute', 'ak-release', 'jod-match', 'jod-preflight'];

export interface LineRequest {
  decision: Decision;
  prompt: string;
  allowedPaise: number[];
  canned: string;
}
export type FallbackReason = 'disabled' | 'timeout' | 'error' | 'refusal' | 'empty' | 'too-long' | 'invalid-amount';
export interface LineResult {
  line: string;
  path: 'live' | 'canned';
  reason?: FallbackReason;
}
/** Sends the prompt to a model and resolves with its text. Injected so tests never touch the network. */
export type Transport = (prompt: string, signal: AbortSignal) => Promise<{ text: string; refused?: boolean }>;

const SYSTEM =
  'You write one short line for a demo fintech app used by kirana shops and gig workers in Mumbai. ' +
  'Follow the instruction in the user turn exactly. Never invent or change an amount: use only the amounts given. ' +
  'Never ask for passwords, OTPs, PINs or bank details. Output only the line, with no quotes.';

export const MAX_WORDS = 30;

/** Rupee amounts mentioned in a line, in paise ("₹1,240" → 124000, "₹2,065.50" → 206550). */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?:₹|rs\.?|inr)\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n)) out.push(Math.round(n * 100));
  }
  return out;
}

export function validateLine(raw: string, allowedPaise: number[]): { ok: true; line: string } | { ok: false; reason: FallbackReason } {
  let line = raw.replace(/^["'“”\s]+|["'“”\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!line) return { ok: false, reason: 'empty' };
  if (line.split(' ').length > MAX_WORDS) {
    const first = line.split(/(?<=[.?!।])\s/)[0];
    if (first.split(' ').length > MAX_WORDS) return { ok: false, reason: 'too-long' };
    line = first;
  }
  const allowed = new Set(allowedPaise);
  if (amountsIn(line).some((a) => !allowed.has(a))) return { ok: false, reason: 'invalid-amount' };
  return { ok: true, line };
}

export function anthropicTransport(model: string, timeoutMs: number): Transport {
  const client = new Anthropic({ maxRetries: 0, timeout: timeoutMs });
  return async (prompt, signal) => {
    const res = await client.beta.messages.create(
      {
        model,
        max_tokens: 1024,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      },
      { signal, timeout: timeoutMs, maxRetries: 0 },
    );
    if (res.stop_reason === 'refusal') return { text: '', refused: true };
    const text = res.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join(' ');
    return { text };
  };
}

export interface LineWriter {
  write(req: LineRequest): Promise<LineResult>;
  mode(): { path: 'live' | 'canned'; model: string | null; label: string };
}

export function createLineWriter(opts: { enabled: boolean; model?: string; timeoutMs?: number; transport?: Transport; log?: (msg: string) => void }): LineWriter {
  const timeoutMs = opts.timeoutMs ?? 3000;
  const model = opts.model ?? 'claude-opus-5-5';
  const log = opts.log ?? ((m: string) => console.log(m));
  const transport = opts.enabled ? (opts.transport ?? anthropicTransport(model, timeoutMs)) : null;
  const cache = new Map<string, LineResult>();

  const finish = (req: LineRequest, res: LineResult) => {
    log(`[ai] ${req.decision} → ${res.path}${res.reason ? ` (${res.reason})` : ''}: ${res.line}`);
    return res;
  };

  return {
    mode() {
      return transport
        ? { path: 'live', model, label: `Live model ${model}, 3 s timeout, canned fallback` }
        : { path: 'canned', model: null, label: 'Prepared lines from records (no AI key; PW_AI off)' };
    },
    async write(req) {
      if (!transport) return finish(req, { line: req.canned, path: 'canned', reason: 'disabled' });
      const key = `${req.decision}\n${req.prompt}`;
      const hit = cache.get(key);
      if (hit) return hit;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      let result: LineResult;
      try {
        const out = await Promise.race([
          transport(req.prompt, ctrl.signal),
          new Promise<never>((_, reject) => ctrl.signal.addEventListener('abort', () => reject(new Error('timeout')))),
        ]);
        if (out.refused) result = { line: req.canned, path: 'canned', reason: 'refusal' };
        else {
          const v = validateLine(out.text, req.allowedPaise);
          result = v.ok ? { line: v.line, path: 'live' } : { line: req.canned, path: 'canned', reason: v.reason };
        }
      } catch (e) {
        result = { line: req.canned, path: 'canned', reason: ctrl.signal.aborted || (e as Error).message === 'timeout' ? 'timeout' : 'error' };
      } finally {
        clearTimeout(timer);
      }
      if (result.path === 'live') cache.set(key, result);
      return finish(req, result);
    },
  };
}
