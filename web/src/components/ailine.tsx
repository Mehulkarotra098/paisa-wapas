import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Icon } from './ui';
import type { Key } from '../locales/en';

type Decision = 'baki-suggest' | 'baki-dispute' | 'ak-release' | 'jod-match' | 'jod-preflight';
interface LineOut {
  line: string | null;
  path: 'live' | 'canned' | 'none';
  reason?: string;
}

/**
 * The AI's one line (master §7.3 AILine): words only, amounts come from code and are checked on the server.
 * Shows a short "working" skeleton (never longer than the server's 3-second timeout), then the live line or
 * the canned fallback, and says which one ran.
 */
export function AILine({ runId, decision, aiRef, version = '', lang, gloss, fallback }: { runId: string; decision: Decision; aiRef?: string; version?: string; lang?: string; gloss?: string; fallback?: string }) {
  const { t, locale } = useI18n();
  const [out, setOut] = useState<LineOut | null>(null);
  useEffect(() => {
    let alive = true;
    setOut(null);
    post<LineOut>(`/runs/${runId}/ai/line`, { decision, ref: aiRef })
      .then((r) => alive && setOut(r))
      .catch(() => alive && setOut({ line: fallback ?? null, path: 'canned', reason: 'error' }));
    return () => {
      alive = false;
    };
  }, [runId, decision, aiRef, version, fallback]);

  if (!out) {
    return (
      <div className="ai-line ai-line-loading" role="status">
        <span className="ai-avatar" aria-hidden="true">
          <Icon name="sparkle" size={16} />
        </span>
        <p className="muted">{t(`ai.working.${decision}` as Key)}</p>
      </div>
    );
  }
  if (!out.line) return null;
  return (
    <div className="ai-line">
      <span className="ai-avatar" aria-hidden="true">
        <Icon name="sparkle" size={16} />
      </span>
      <div className="stack-sm" style={{ gap: 4 }}>
        <span className="ai-tag">{out.path === 'live' ? t('ai.tag') : t('ai.tagCanned')}</span>
        <p lang={lang}>{out.line}</p>
        {gloss && locale === 'en' && <p className="small muted">{gloss}</p>}
        <span className="hint">{out.path === 'live' ? t('ai.pathLive') : t('ai.pathCanned')}</span>
      </div>
    </div>
  );
}
