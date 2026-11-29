import { useEffect, useRef, useState } from 'react';
import { get } from '../../lib/api';
import { useResource } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { Badge, ErrorState, Icon, Loading, Money, Sheet, inr } from '../../components/ui';
import type { Key } from '../../locales/en';
import type { Balance, CashReport, Payment } from './types';
import { CashCard } from './cash';

type Filter = 'all' | 'owes' | 'paid' | 'stopped' | 'cash';
type Sort = 'owed' | 'name' | 'lastPaid';
interface BookRow {
  id: string;
  name: string;
  phone: string;
  payerType: 'FULL' | 'PARTS' | 'STOP';
  lastPaid: string;
  balance: Balance;
}
interface Book {
  filter: Filter;
  sort: Sort;
  counts: Record<Filter, number>;
  rows: BookRow[];
  shown: { count: number; dueNowPaise: number; cashAwaitingPaise: number };
  book: { customers: number; dueNowPaise: number; oldPaise: number; todayPaise: number; cashAwaitingPaise: number; owing: number };
}
interface Detail {
  customer: { id: string; name: string; phone: string; payerType: 'FULL' | 'PARTS' | 'STOP'; lastPaid: string; lastPaidLabel: string };
  balance: Balance;
  lines: { id: string; kind: 'CURRENT' | 'OLD'; label: string; dateLabel: string; amountPaise: number; openPaise: number }[];
  payments: (Payment & { atLabel: string })[];
  cashReports: CashReport[];
  statement: { text: string; generatedLabel: string };
}

const FILTERS: Filter[] = ['all', 'owes', 'paid', 'stopped', 'cash'];
const payerIcon = { FULL: 'checkCircle', PARTS: 'pause', STOP: 'xCircle' } as const;
const payerTone = { FULL: 'ok', PARTS: 'warn', STOP: 'bad' } as const;

/** The shop's customer book: search, filter, sort and totals come from the server; tap a name for the account. */
export function CustomerBook({ runId, refreshKey, footer }: { runId: string; refreshKey: string; footer?: string }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [qLive, setQLive] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('owed');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const h = setTimeout(() => setQLive(q.trim()), 200);
    return () => clearTimeout(h);
  }, [q]);
  const params = new URLSearchParams({ q: qLive, filter, sort }).toString();
  const res = useResource(() => get<Book>(`/runs/${runId}/bakipay/customers?${params}`), [runId, params, refreshKey]);
  const b = res.data;

  return (
    <section className="panel stack" aria-labelledby="book-h">
      <div className="panel-title">
        <h2 id="book-h">{t('book.title')}</h2>
        {b && <span className="small muted">{t('book.totals', { n: b.book.customers, owing: b.book.owing, due: inr(b.book.dueNowPaise) })}</span>}
      </div>
      <div className="book-tools">
        <div className="field" style={{ flex: '1 1 16rem' }}>
          <label htmlFor="book-q">{t('book.search')}</label>
          <input id="book-q" className="input" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="book-sort">{t('book.sort')}</label>
          <select id="book-sort" className="input" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {(['owed', 'name', 'lastPaid'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`book.sort.${s}` as Key)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="book-chips" role="group" aria-label={t('book.filterAria')}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className="book-chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {filter === f && <Icon name="check" size={14} />}
            {t(`book.filter.${f}` as Key)}
            <span className="book-chip-n">{b ? b.counts[f] : '–'}</span>
          </button>
        ))}
      </div>
      {res.error ? (
        <ErrorState error={res.error} onRetry={res.reload} homeLink={false} />
      ) : !b ? (
        <Loading />
      ) : (
        <>
          <p className="small" role="status">
            {t('book.shown', { n: b.shown.count, due: inr(b.shown.dueNowPaise) })}
          </p>
          {b.rows.length === 0 ? (
            <p className="muted">{t('book.empty')}</p>
          ) : (
            <table className="data stackable book-table">
              <caption className="sr-only">{t('book.title')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('merchant.colCustomer')}</th>
                  <th scope="col" className="r">
                    {t('book.colDue')}
                  </th>
                  <th scope="col">{t('merchant.colPayer')}</th>
                  <th scope="col">{t('merchant.colLastPaid')}</th>
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-head" data-label={t('merchant.colCustomer')}>
                      <button type="button" className="book-name" onClick={() => setOpen(r.id)} aria-label={t('book.open', { name: r.name })}>
                        {r.name}
                      </button>
                      <span className="hint" style={{ display: 'block', fontWeight: 400 }}>
                        {r.phone}
                      </span>
                    </td>
                    <td className="r" data-label={t('book.colDue')}>
                      {r.balance.dueNowPaise === 0 ? <span className="muted">{t('book.paidUp')}</span> : <Money paise={r.balance.dueNowPaise} strong />}
                      {r.balance.todayPaise > 0 && (
                        <span className="hint" style={{ display: 'block' }}>
                          {t('merchant.todayOpen', { amount: inr(r.balance.todayPaise) })}
                        </span>
                      )}
                      {r.balance.cashAwaitingPaise > 0 && (
                        <span style={{ display: 'block' }}>
                          <Badge tone="warn" icon="clock">
                            {t('cash.customerAwaiting', { amount: inr(r.balance.cashAwaitingPaise) })}
                          </Badge>
                        </span>
                      )}
                    </td>
                    <td data-label={t('merchant.colPayer')}>
                      <Badge tone={payerTone[r.payerType]} icon={payerIcon[r.payerType]}>
                        {t(`merchant.payer.${r.payerType}` as Key)}
                      </Badge>
                    </td>
                    <td className="num" data-label={t('merchant.colLastPaid')}>
                      {lastPaidLabel(r.lastPaid)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {footer && <p className="small muted">{footer}</p>}
      <CustomerSheet runId={runId} id={open} refreshKey={refreshKey} onClose={() => setOpen(null)} />
    </section>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function lastPaidLabel(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function CustomerSheet({ runId, id, refreshKey, onClose }: { runId: string; id: string | null; refreshKey: string; onClose: () => void }) {
  const { t } = useI18n();
  const res = useResource(id ? () => get<Detail>(`/runs/${runId}/bakipay/customers/${id}`) : null, [runId, id, refreshKey]);
  const d = id ? res.data : null;
  const [copied, setCopied] = useState<'ok' | 'fallback' | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setCopied(null), [id]);
  const share = async () => {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(d.statement.text);
      setCopied('ok');
    } catch {
      setCopied('fallback');
      setTimeout(() => textRef.current?.select(), 0);
    }
  };
  return (
    <Sheet open={id !== null} onClose={onClose} title={d?.customer.name ?? t('book.title')} id="customer-sheet">
      {!d ? (
        res.error ? <ErrorState error={res.error} onRetry={res.reload} homeLink={false} /> : <Loading />
      ) : (
        <div className="stack">
          <div className="spread">
            <span className="small muted">{d.customer.phone}</span>
            <Badge tone={payerTone[d.customer.payerType]} icon={payerIcon[d.customer.payerType]}>
              {t(`merchant.payer.${d.customer.payerType}` as Key)}
            </Badge>
          </div>
          <div className="cash-balance">
            <div className="cash-balance-row">
              <span className="label">{t('cash.dueNow')}</span>
              <Money paise={d.balance.dueNowPaise} className="cash-due" strong />
            </div>
            {d.balance.cashAwaitingPaise > 0 && (
              <div className="cash-balance-row">
                <span className="label">
                  <Icon name="clock" size={16} /> {t('cash.awaiting')}
                </span>
                <Money paise={d.balance.cashAwaitingPaise} className="cash-awaiting-amount" />
              </div>
            )}
            <p className="small muted">{t('book.lastPaid', { date: d.customer.lastPaidLabel })}</p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={share}>
            <Icon name="doc" size={18} /> {t('book.share')}
          </button>
          <div aria-live="polite">
            {copied === 'ok' && <p className="small">{t('book.copied')}</p>}
            {copied === 'fallback' && <p className="small">{t('book.copyFallback')}</p>}
          </div>
          {copied === 'fallback' && <textarea ref={textRef} className="input book-statement" readOnly value={d.statement.text} aria-label={t('book.share')} rows={10} />}
          <section className="stack-sm" aria-labelledby="cs-lines">
            <h3 id="cs-lines">{t('book.lines')}</h3>
            <table className="data">
              <caption className="sr-only">{t('book.lines')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('baki.colItem')}</th>
                  <th scope="col" className="r">
                    {t('baki.colOpen')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.kind === 'CURRENT' ? t('baki.todaysBill') : l.label}
                      <span className="hint" style={{ display: 'block' }}>
                        {l.dateLabel}
                        {l.openPaise !== l.amountPaise ? ` · ${t('baki.ofOriginal', { amount: inr(l.amountPaise) })}` : ''}
                      </span>
                    </td>
                    <td className="r">{l.openPaise === 0 ? <span className="muted">{t('book.paidUp')}</span> : <Money paise={l.openPaise} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="stack-sm" aria-labelledby="cs-pay">
            <h3 id="cs-pay">{t('book.payments')}</h3>
            {d.payments.length === 0 ? (
              <p className="small muted">{t('book.noPayments')}</p>
            ) : (
              <ul className="cash-lines">
                {d.payments.map((p) => (
                  <li key={p.id}>
                    <span>
                      {p.receiptId ?? p.id} · {p.atLabel}
                    </span>
                    <Money paise={p.amountPaise} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {d.cashReports.length > 0 && (
            <section className="stack-sm" aria-labelledby="cs-cash">
              <h3 id="cs-cash">{t('book.cash')}</h3>
              {d.cashReports.map((r) => (
                <CashCard key={r.id} r={r} side="shop" headingLevel={3} title={t('cash.queueTitle', { name: r.customerName })} />
              ))}
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
