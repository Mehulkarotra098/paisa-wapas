import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { useFocusHeading, useResource, useRunStream } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, ErrorState, InlineError, Loading, Money, Notice, PageHeading, inr } from '../../components/ui';
import type { CashierView, CashReport } from './types';
import { CashCard, CashReportForm, NoticeList, ShopDecision } from './cash';

/**
 * The counter cashier (an authorised staff member). Records cash a customer handed over, or finds and
 * confirms a report the customer already sent for the same handover. A cashier never confirms their own entry.
 */
export function CashierPage() {
  const [sp] = useSearchParams();
  const runId = sp.get('run') ?? '';
  const { t } = useI18n();
  const res = useResource(() => get<CashierView>(`/runs/${runId}/bakipay/cashier`), [runId]);
  useRunStream(runId, res.reload);
  const headRef = useFocusHeading<HTMLHeadingElement>(`cashier-${runId}`);
  const [customerId, setCustomerId] = useState('');
  const [formKey, setFormKey] = useState(0);
  const [sent, setSent] = useState<CashReport | null>(null);
  const [query, setQuery] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const v = res.data;

  const queue = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (v?.queue ?? []).filter((r) => !q || r.customerName.toLowerCase().includes(q) || r.id.toLowerCase().includes(q));
  }, [v, query]);

  if (res.error?.code === 'FORBIDDEN') {
    return (
      <AppShell module="BakiPay" persona={t('cashier.persona')}>
        <div className="page page-narrow stack">
          <PageHeading ref={headRef}>{t('cashier.title')}</PageHeading>
          <Notice tone="info" title={t('cashier.gateTitle')}>
            <p>{t('cashier.gateBody')}</p>
          </Notice>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              try {
                await post('/demo/session/persona', { runId, persona: 'cashier:raju' });
                await res.reload();
              } catch (e) {
                setErr(e as ApiError);
              }
            }}
          >
            {t('cashier.gateCta')}
          </button>
          <InlineError error={err} />
        </div>
      </AppShell>
    );
  }
  if (!v) {
    return (
      <AppShell module="BakiPay" persona={t('cashier.persona')}>
        <div className="page">{res.error ? <ErrorState error={res.error} onRetry={res.reload} /> : <Loading />}</div>
      </AppShell>
    );
  }

  const customer = v.customers.find((c) => c.id === customerId);
  return (
    <AppShell module="BakiPay" persona={t('cashier.persona')}>
      <div className="page stack">
        <PageHeading ref={headRef} eyebrow={v.merchant.name} sub={t('cashier.sub')}>
          {t('cashier.title')}
        </PageHeading>
        <div className="layout-main-rail">
          <div className="stack">
            <section className="panel stack-sm" aria-labelledby="rec-h">
              <h2 id="rec-h">{t('cashier.recordTitle')}</h2>
              <div className="field">
                <label htmlFor="cashier-customer">{t('cashier.customer')}</label>
                <select
                  id="cashier-customer"
                  className="input"
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    setSent(null);
                    setFormKey((k) => k + 1);
                  }}
                >
                  <option value="">{t('cashier.choose')}</option>
                  {v.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {t('cash.dueNow')} {inr(c.balance.dueNowPaise)}
                    </option>
                  ))}
                </select>
              </div>
              {customer && (
                <dl className="cash-meta">
                  <dt>{t('cash.dueNow')}</dt>
                  <dd>
                    <Money paise={customer.balance.dueNowPaise} strong />
                  </dd>
                  {customer.balance.cashAwaitingPaise > 0 && (
                    <>
                      <dt>{t('cash.awaiting')}</dt>
                      <dd>
                        <Money paise={customer.balance.cashAwaitingPaise} />
                      </dd>
                    </>
                  )}
                </dl>
              )}
              {sent && (
                <div role="status">
                  <Notice tone="ok" title={t('cashier.sent', { ref: sent.id })}>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => (setSent(null), setFormKey((k) => k + 1))}>
                      {t('cashier.recordAnother')}
                    </button>
                  </Notice>
                </div>
              )}
            </section>
            {customer && !sent && (
              <CashReportForm
                key={`${customer.id}-${formKey}`}
                idPrefix="cashier"
                runId={runId}
                target={{ customerId: customer.id, as: 'cashier' }}
                shopName={v.merchant.name}
                submitLabel={(p) => t('cashier.record', { amount: inr(p.amountPaise), name: p.customer.name })}
                onSent={(r) => {
                  setSent(r);
                  void res.reload();
                }}
                onMatch={(r) => (
                  <>
                    <p>{t('cashier.matchBody')}</p>
                    <CashCard r={r} side="shop" headingLevel={3} title={t('cash.queueTitle', { name: r.customerName })}>
                      <ShopDecision runId={runId} r={r} as="cashier" onDone={() => (setFormKey((k) => k + 1), void res.reload())} />
                    </CashCard>
                  </>
                )}
              />
            )}

            <section className="panel stack" aria-labelledby="cq-h">
              <h2 id="cq-h">{t('cashier.queueTitle')}</h2>
              <div className="field">
                <label htmlFor="cashier-find">{t('cashier.search')}</label>
                <input id="cashier-find" className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              {v.queue.length === 0 ? (
                <p className="muted">{t('cashier.nothing')}</p>
              ) : queue.length === 0 ? (
                <p className="muted">{t('cashier.noMatch')}</p>
              ) : (
                queue.map((r) => (
                  <CashCard key={r.id} r={r} side="shop" headingLevel={3} viewer={{ persona: v.cashier.persona }} title={t('cash.queueTitle', { name: r.customerName })}>
                    {r.canConfirm ? <ShopDecision runId={runId} r={r} as="cashier" onDone={() => void res.reload()} /> : <p className="small muted">{t('cashier.ownReport')}</p>}
                  </CashCard>
                ))
              )}
            </section>
          </div>
          <aside className="stack rail-sticky" aria-label={t('cash.inbox')}>
            <section className="panel stack-sm" aria-labelledby="ci-h">
              <h2 id="ci-h">{t('cash.inbox')}</h2>
              <NoticeList items={v.notifications} empty={t('cash.inboxEmpty')} />
            </section>
            {v.recorded.length > 0 && (
              <section className="panel panel-evidence stack-sm" aria-labelledby="cr-h">
                <h2 id="cr-h">{t('cashier.recorded')}</h2>
                {v.recorded.map((r) => (
                  <CashCard key={r.id} r={r} side="shop" headingLevel={3} viewer={{ persona: v.cashier.persona }} title={t('cash.recordedTitle', { name: r.customerName })} />
                ))}
              </section>
            )}
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
