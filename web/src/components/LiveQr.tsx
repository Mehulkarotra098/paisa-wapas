import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n } from '../lib/i18n';
import { Icon } from './ui';

/** Full checkout link for a QR ref, on whatever host this page is served from. */
export function checkoutUrl(ref: string) {
  return `${location.origin}/bakipay/checkout/${encodeURIComponent(ref)}`;
}

const isLocalHost = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/**
 * A QR a real phone camera can open: the full checkout URL (not just the ref), error correction M,
 * a quiet zone of 4 modules, navy on white, drawn as crisp SVG so it stays sharp on a projector.
 */
export function LiveQr({ checkoutRef, size = 'md', showCopy = true }: { checkoutRef: string; size?: 'md' | 'lg'; showCopy?: boolean }) {
  const { t } = useI18n();
  const [svg, setSvg] = useState('');
  const [copied, setCopied] = useState(false);
  const url = checkoutRef ? checkoutUrl(checkoutRef) : '';
  const short = url.replace(/^https?:\/\//, '');

  useEffect(() => {
    if (!url) return;
    let alive = true;
    QRCode.toString(url, { type: 'svg', margin: 4, errorCorrectionLevel: 'M', color: { dark: '#002E6E', light: '#FFFFFF' } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(''));
    return () => {
      alive = false;
    };
  }, [url]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (!checkoutRef) return null;
  return (
    <div className={`live-qr live-qr-${size}`} data-url={url}>
      <div className="live-qr-code" role="img" aria-label={t('qr.aria', { url })} dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="live-qr-url">
        <a href={url} target="_blank" rel="noreferrer">
          {short}
        </a>
      </p>
      {showCopy && (
        <button type="button" className="btn btn-quiet btn-sm" onClick={copy}>
          <Icon name={copied ? 'check' : 'external'} size={16} />
          <span aria-live="polite">{copied ? t('qr.copied') : t('qr.copy')}</span>
        </button>
      )}
      {isLocalHost() && (
        <p className="live-qr-note" title={t('qr.localNote')}>
          <span aria-hidden="true">{t('qr.localShort')}</span>
          <span className="sr-only">{t('qr.localNote')}</span>
        </p>
      )}
    </div>
  );
}

/** The stage's "scan to pay" card for the current customer. */
export function ScanToPayCard({ checkoutRef, name, children }: { checkoutRef: string; name: string; children?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <aside className="scan-card" aria-labelledby="scan-h">
      <span className="scan-icon" aria-hidden="true">
        <Icon name="qr" size={18} />
      </span>
      <h2 id="scan-h">{t('qr.title')}</h2>
      <p className="small muted">{t('qr.sub', { name })}</p>
      <LiveQr checkoutRef={checkoutRef} size="lg" />
      {children}
    </aside>
  );
}
