import { useEffect, useState } from 'react';
import { safeStorage } from './hooks';
import { useI18n } from './i18n';

/**
 * Theme picker (master §17): three palettes behind one switcher so the team can pick by looking.
 * Only colour tokens change. C "Orange Fixed" is the locked theme until a pick is made.
 */
export type Palette = 'a' | 'b' | 'c';
const KEY = 'pw-palette';
const read = (): Palette => {
  const v = safeStorage().get(KEY);
  return v === 'a' || v === 'b' ? v : 'c';
};
export function applyPalette(p: Palette) {
  document.documentElement.dataset.palette = p;
}
/** Call once at startup; keeps every frame on the stage in step through the storage event. */
export function initPalette() {
  applyPalette(read());
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) applyPalette(read());
  });
}

export function PalettePicker() {
  const { t } = useI18n();
  const [p, setP] = useState<Palette>(read);
  useEffect(() => applyPalette(p), [p]);
  const pick = (v: Palette) => {
    setP(v);
    safeStorage().set(KEY, v);
  };
  const hosted = typeof location !== 'undefined' && /\.vercel\.app$/.test(location.hostname);
  return (
    <div className="palette-bar" role="group" aria-label={t('theme.aria')}>
      {hosted && <span className="palette-label">{t('theme.hosted')}</span>}
      <span className="palette-label">{t('theme.label')}</span>
      {(['a', 'b', 'c'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={p === v} onClick={() => pick(v)}>
          <span className={`palette-dot palette-dot-${v}`} aria-hidden="true" />
          {t(`theme.${v}` as 'theme.a')}
        </button>
      ))}
    </div>
  );
}
