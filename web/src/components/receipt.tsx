import type { ReactNode } from 'react';
import { Icon, Money, fmtTime } from './ui';
import { useI18n } from '../lib/i18n';

export interface ReceiptLine {
  label: ReactNode;
  paise: number;
}

export function Receipt({
  title,
  receiptId,
  amountPaise,
  heroPaise,
  to,
  from,
  lines,
  after,
  confirmedAt,
  headingRef,
}: {
  title: string;
  receiptId: string;
  amountPaise: number;
  /** optional animated value for the big amount (count-up); the receipt rows always show the exact amount */
  heroPaise?: number;
  to: string;
  from?: string;
  lines: ReceiptLine[];
  after?: ReactNode;
  confirmedAt?: string | null;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const { t } = useI18n();
  const initials = to
    .replace(/\(.*?\)/g, '')
    .split(/[\s·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <section className="receipt fade-in" aria-labelledby={`r-${receiptId}`}>
      <div className="receipt-head">
        <span className="receipt-check" aria-hidden="true">
          <span className="receipt-burst" />
          <Icon name="check" size={30} />
        </span>
        <h2 id={`r-${receiptId}`} ref={headingRef} tabIndex={-1}>
          {title}
        </h2>
        <p className="small">
          {t('receipt.status')}: <strong>{t('receipt.confirmed')}</strong>
        </p>
      </div>
      <div className="receipt-body">
        <div className="receipt-amount">
          <span className="muted">{t('receipt.amount')}</span>
          <Money paise={heroPaise ?? amountPaise} className="hero-amount" strong />
        </div>
        <div className="payee">
          <span className="payee-avatar" aria-hidden="true">
            {initials || <Icon name="store" size={18} />}
          </span>
          <span className="payee-text">
            <span className="payee-label">{t('receipt.to')}</span>
            <span className="payee-name">{to}</span>
          </span>
        </div>
        <div className="tear" aria-hidden="true" />
        <dl className="kv">
          <dt>{t('receipt.id')}</dt>
          <dd className="receipt-id">{receiptId}</dd>
          {from && (
            <>
              <dt>{t('receipt.from')}</dt>
              <dd>{from}</dd>
            </>
          )}
          {confirmedAt && (
            <>
              <dt>{t('receipt.time')}</dt>
              <dd className="num">{fmtTime(confirmedAt)}</dd>
            </>
          )}
        </dl>
        {lines.length > 0 && (
          <div>
            <h3 className="receipt-sub">{t('receipt.allocation')}</h3>
            <dl className="kv">
              {lines.map((l, i) => (
                <Line key={i} {...l} />
              ))}
            </dl>
          </div>
        )}
        {after}
        <p className="receipt-print">{t('receipt.testPrint')}</p>
      </div>
    </section>
  );
}

function Line({ label, paise }: ReceiptLine) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <Money paise={paise} />
      </dd>
    </>
  );
}
