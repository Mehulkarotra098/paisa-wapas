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
  return (
    <section className="receipt fade-in" aria-labelledby={`r-${receiptId}`}>
      <div className="receipt-head">
        <Icon name="checkCircle" size={36} />
        <div>
          <h2 id={`r-${receiptId}`} ref={headingRef} tabIndex={-1}>
            {title}
          </h2>
          <p className="small">
            {t('receipt.status')}: <strong>{t('receipt.confirmed')}</strong> · {t('common.simulatedShort')}
          </p>
        </div>
      </div>
      <div className="receipt-body">
        <div className="spread">
          <span className="muted">{t('receipt.amount')}</span>
          <Money paise={heroPaise ?? amountPaise} className="hero-amount" strong />
        </div>
        <dl className="kv">
          <dt>{t('receipt.id')}</dt>
          <dd className="receipt-id">{receiptId}</dd>
          <dt>{t('receipt.to')}</dt>
          <dd>{to}</dd>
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
            <h3 className="small muted" style={{ marginBottom: 6 }}>
              {t('receipt.allocation')}
            </h3>
            <dl className="kv">
              {lines.map((l, i) => (
                <Line key={i} {...l} />
              ))}
            </dl>
          </div>
        )}
        {after}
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
