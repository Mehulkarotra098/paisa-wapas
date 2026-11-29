/**
 * Explanation adapter. The app ships with deterministic templates: the server picks a reason code,
 * passes exact amounts computed by code, and the client renders reviewed EN / Hinglish text.
 * A live model is optional and not configured in this build; if it were, it could only return
 * text for an allowed reason code and allowed evidence ids, and it could never change a number.
 */
export type ExplainPath = 'template';

export interface Explanation {
  path: ExplainPath;
  reasonCode: string;
  params: Record<string, number | string>;
  evidenceIds: string[];
}

export function explain(reasonCode: string, params: Record<string, number | string>, evidenceIds: string[] = []): Explanation {
  return { path: 'template', reasonCode, params, evidenceIds };
}

export function aiMode() {
  return {
    path: 'template' as const,
    label: 'Deterministic templates (no AI key needed)',
    liveConfigured: false,
  };
}
