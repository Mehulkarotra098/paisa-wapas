import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, get, post } from '../../lib/api';
import { useFocusHeading } from '../../lib/hooks';
import { useI18n } from '../../lib/i18n';
import { AppShell, Icon, InlineError, Money, type IconName } from '../../components/ui';
import { KpiTile, ListRow } from '../../components/kit';
import { Soundbox } from '../../components/Soundbox';
import type { Key } from '../../locales/en';

type Product = 'bakipay' | 'aajkikamai' | 'jod';
interface StageLite {
  role: 'viewer' | 'presenter';
  scenes: { run: { id: string; status: string } | null }[];
}

/** Opens the sandbox: reuses this browser's scenes if they exist, otherwise creates a fresh set. */
export function useTryIt() {
  const nav = useNavigate();
  const [busy, setBusy] = useState<Product | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const go = async (p: Product) => {
    setBusy(p);
    setErr(null);
    try {
      const s = await get<StageLite>('/demo/stage').catch(() => null);
      const ready = s?.role === 'presenter' && s.scenes.length > 0 && s.scenes.every((x) => x.run?.status === 'ACTIVE');
      if (!ready) {
        await post('/demo/presenter');
        await post('/demo/stage');
      }
      nav(`/stage?tab=${p}`);
    } catch (e) {
      setErr(e as ApiError);
      setBusy(null);
    }
  };
  return { go, busy, err };
}

const PRODUCTS: { key: Product; name: string; icon: IconName; k: 'bk' | 'ak' | 'jod' }[] = [
  { key: 'bakipay', name: 'BakiPay', icon: 'store', k: 'bk' },
  { key: 'aajkikamai', name: 'AajKiKamai', icon: 'bike', k: 'ak' },
  { key: 'jod', name: 'JOD', icon: 'doc', k: 'jod' },
];

export function ProductCards({ go, busy, headingLevel = 3 }: { go: (p: Product) => void; busy: Product | null; headingLevel?: 2 | 3 }) {
  const { t } = useI18n();
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <ol className="product-list" role="list">
      {PRODUCTS.map((p) => (
        <li key={p.key} className={`product-card product-${p.k}`}>
          <div className="product-head">
            <span className="product-icon" aria-hidden="true">
              <Icon name={p.icon} size={22} />
            </span>
            <div>
              <H className="product-name">{p.name}</H>
              <p className="product-who">{t(`landing.${p.k}.who` as Key)}</p>
            </div>
          </div>
          <p className="product-line">{t(`landing.${p.k}.line` as Key)}</p>
          <Preview k={p.k} />
          <button type="button" className="btn btn-primary product-cta" onClick={() => go(p.key)} disabled={busy !== null}>
            {busy === p.key ? <span className="spinner" aria-hidden="true" /> : null}
            {t(`landing.${p.k}.cta` as Key)}
            <Icon name="arrowRight" size={18} />
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Small, honest pictures of each product built from the same sandbox numbers the journeys use. */
function Preview({ k }: { k: 'bk' | 'ak' | 'jod' }) {
  const { t } = useI18n();
  if (k === 'bk') {
    return (
      <div className="pv pv-bk" aria-hidden="true">
        <div className="pv-row">
          <span>{t('landing.pv.today')}</span>
          <Money paise={30000} />
        </div>
        <div className="pv-row">
          <span>{t('landing.pv.old')}</span>
          <Money paise={94000} />
        </div>
        <div className="pv-pay">
          {t('landing.pv.pay')} <Money paise={124000} />
        </div>
      </div>
    );
  }
  if (k === 'ak') {
    return (
      <div className="pv pv-ak" aria-hidden="true">
        {[
          ['Zomato', 148000, 'ok', t('landing.pv.credited')],
          ['CG', 60000, 'info', t('landing.pv.sent')],
          ['XYZ', 26000, 'warn', t('landing.pv.check')],
        ].map(([name, paise, tone, label]) => (
          <div className="pv-row" key={name as string}>
            <span className="pv-name">{name}</span>
            <Money paise={paise as number} />
            <span className={`pv-chip pv-${tone}`}>{label}</span>
          </div>
        ))}
        <div className="pv-foot">{t('landing.pv.bank')}</div>
      </div>
    );
  }
  return (
    <div className="pv pv-jod" aria-hidden="true">
      <div className="pv-sources">
        {['Swiggy', 'Zomato', 'Rapido', 'AIS', '26AS'].map((x) => (
          <span key={x}>
            <Icon name="check" size={12} />
            {x}
          </span>
        ))}
      </div>
      <div className="pv-refund">
        <span>{t('landing.pv.refund')}</span>
        <Money paise={396000} />
      </div>
    </div>
  );
}

export function LandingPage() {
  const { t } = useI18n();
  const headRef = useFocusHeading<HTMLHeadingElement>('landing');
  const { go, busy, err } = useTryIt();
  return (
    <AppShell
      stage
      right={
        <>
          <Link to="/about" className="topbar-link">
            Why Paisa Wapas
          </Link>
          <a href="#how" className="topbar-link">
            {t('landing.ctaHow')}
          </a>
        </>
      }
    >
      <div className="landing">
        <section className="hero" aria-labelledby="hero-h">
          <div className="hero-copy">
            <p className="eyebrow">{t('landing.eyebrow')}</p>
            <h1 id="hero-h" ref={headRef} tabIndex={-1}>
              {t('landing.title')}
            </h1>
            <p className="hero-sub">{t('landing.sub')}</p>
            <div className="hero-cta">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => go('bakipay')} disabled={busy !== null}>
                {busy ? <span className="spinner" aria-hidden="true" /> : null}
                {t('landing.ctaAll')}
                <Icon name="arrowRight" size={20} />
              </button>
              <span className="hero-note">{t('landing.ctaNote')}</span>
            </div>
            <InlineError error={err} />
          </div>
          <Street />
        </section>

        <section className="products" aria-labelledby="products-h">
          <div className="section-head">
            <h2 id="products-h">{t('landing.productsTitle')}</h2>
            <p className="muted">{t('landing.productsSub')}</p>
          </div>
          <ProductCards go={go} busy={busy} />
        </section>

        <section className="counter" aria-labelledby="counter-h">
          <div className="section-head">
            <h2 id="counter-h">{t('landing.counterTitle')}</h2>
            <p className="muted">{t('landing.counterSub')}</p>
          </div>
          <div className="counter-grid">
            <div className="counter-kpis">
              <KpiTile
                tone="primary"
                label={t('landing.kpiCollected')}
                paise={124000}
                split={[
                  { label: t('landing.pv.today'), paise: 30000 },
                  { label: t('landing.pv.old'), paise: 94000 },
                ]}
              />
              <KpiTile tone="gold" label={t('landing.kpiOld')} paise={94000} foot={t('landing.kpiOldFoot')} />
              <KpiTile label={t('landing.kpiOpen')} value="4" foot={t('landing.kpiOpenFoot')} />
            </div>
            <div className="counter-side">
              <div className="list-card" role="list" aria-label={t('landing.customersAria')}>
                <div role="listitem">
                  <ListRow name="Ramesh" sub={t('landing.rowRameshSub')} paise={0} status={{ tone: 'ok', label: t('landing.rowPaid') }} />
                </div>
                <div role="listitem">
                  <ListRow name="Sunita" sub={t('landing.rowSunitaSub')} paise={115000} status={{ tone: 'warn', label: t('landing.rowCash') }} />
                </div>
                <div role="listitem">
                  <ListRow name="Amit" sub={t('landing.rowAmitSub')} paise={210000} status={{ tone: 'bad', label: t('landing.rowStop'), icon: 'lock' }} />
                </div>
              </div>
              <Soundbox amountPaise={124000} eventId={null} sample />
            </div>
          </div>
        </section>

        <section id="how" className="how" aria-labelledby="how-h">
          <h2 id="how-h">{t('landing.howTitle')}</h2>
          <ol className="how-list" role="list">
            {[1, 2, 3].map((i) => (
              <li key={i}>
                <span className="how-n" aria-hidden="true">
                  {String(i).padStart(2, '0')}
                </span>
                <h3>{t(`landing.how${i}.t` as Key)}</h3>
                <p>{t(`landing.how${i}.d` as Key)}</p>
              </li>
            ))}
          </ol>
          <p className="how-more">
            <Link to="/about">Why Paisa Wapas: the proof, the 6-minute video and how it was built</Link>
          </p>
        </section>
      </div>
    </AppShell>
  );
}

/** The hero picture: one street, three stops, each with the receipt it ends in. */
function Street() {
  const { t } = useI18n();
  return (
    <div className="street" aria-hidden="true">
      <div className="street-line" />
      <div className="stop stop-1">
        <span className="stop-time">{t('landing.street.t1')}</span>
        <div className="stop-card">
          <span className="stop-icon">
            <Icon name="store" size={18} />
          </span>
          <div>
            <p className="stop-title">{t('landing.street.s1')}</p>
            <p className="stop-amount">
              <Money paise={124000} /> <span>{t('landing.street.a1')}</span>
            </p>
            <p className="stop-meta">{t('landing.street.m1')}</p>
          </div>
        </div>
      </div>
      <div className="stop stop-2">
        <span className="stop-time">{t('landing.street.t2')}</span>
        <div className="stop-card">
          <span className="stop-icon">
            <Icon name="bank" size={18} />
          </span>
          <div>
            <p className="stop-title">{t('landing.street.s2')}</p>
            <p className="stop-amount">
              <Money paise={148000} /> <span>{t('landing.street.a2')}</span>
            </p>
            <p className="stop-meta">{t('landing.street.m2')}</p>
          </div>
        </div>
      </div>
      <div className="stop stop-3">
        <span className="stop-time">{t('landing.street.t3')}</span>
        <div className="stop-card">
          <span className="stop-icon">
            <Icon name="shield" size={18} />
          </span>
          <div>
            <p className="stop-title">{t('landing.street.s3')}</p>
            <p className="stop-amount">
              <Money paise={396000} /> <span>{t('landing.street.a3')}</span>
            </p>
            <p className="stop-meta">{t('landing.street.m3')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
