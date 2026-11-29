import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource-variable/inter';
import './styles/app.css';
import './styles/product.css';
import { I18nProvider, useI18n } from './lib/i18n';
import { CheckoutPage } from './features/bakipay/Checkout';
import { MerchantPage } from './features/bakipay/Merchant';
import { CashierPage } from './features/bakipay/Cashier';
import { RiderPage } from './features/aajkikamai/Rider';
import { JodDraftPage, JodReviewPage, JodStartPage } from './features/jod/Jod';
import { ConsolePage } from './features/demo/Console';
import { StagePage } from './features/demo/Stage';
import { LandingPage } from './features/demo/Landing';
import { ReceiptPage, ResultsPage, RoadmapPage, SplitPage } from './features/demo/Pages';
import { AppShell, PageHeading } from './components/ui';
import { PitchDeckPage } from './features/pitch/PitchDeck';
import { AboutPage } from './features/about/About';
import { Link } from 'react-router-dom';

function TitleSync() {
  const loc = useLocation();
  useEffect(() => {
    const p = loc.pathname;
    if (p === '/') {
      document.title = 'Paisa Wapas · udhaar, day wages and tax refunds, brought home';
      return;
    }
    const name = p.startsWith('/bakipay/merchant')
      ? 'BakiPay merchant'
      : p.startsWith('/bakipay/cashier')
        ? 'BakiPay cash counter'
      : p.startsWith('/bakipay')
        ? 'BakiPay checkout'
        : p.startsWith('/aajkikamai')
          ? 'AajKiKamai'
          : p.startsWith('/jod')
            ? 'JOD'
            : p.startsWith('/demo/results')
              ? 'Demo results'
              : p.startsWith('/demo/roadmap')
                ? 'Roadmap'
                : p.startsWith('/stage')
                  ? 'Sandbox'
                  : 'Presenter console';
    document.title = `${name} · Paisa Wapas`;
  }, [loc.pathname]);
  return null;
}

function NotFound() {
  const { t } = useI18n();
  return (
    <AppShell stage>
      <div className="page page-narrow stack">
        <PageHeading>{t('common.notFound')}</PageHeading>
        <Link to="/demo" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
          {t('common.backToConsole')}
        </Link>
      </div>
    </AppShell>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        <TitleSync />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/stage" element={<StagePage />} />
          <Route path="/pitchdeck" element={<PitchDeckPage />} />
          <Route path="/pitch-deck" element={<PitchDeckPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/why" element={<AboutPage />} />
          <Route path="/demo" element={<ConsolePage />} />
          <Route path="/demo/results" element={<ResultsPage />} />
          <Route path="/demo/roadmap" element={<RoadmapPage />} />
          <Route path="/demo/split" element={<SplitPage />} />
          <Route path="/bakipay/checkout/:checkoutRef" element={<CheckoutPage />} />
          <Route path="/bakipay/merchant" element={<MerchantPage />} />
          <Route path="/bakipay/cashier" element={<CashierPage />} />
          <Route path="/aajkikamai" element={<RiderPage />} />
          <Route path="/jod" element={<JodStartPage />} />
          <Route path="/jod/review/:caseId" element={<JodReviewPage />} />
          <Route path="/jod/draft/:caseId" element={<JodDraftPage />} />
          <Route path="/r/:runId/:receiptId" element={<ReceiptPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </I18nProvider>
  </StrictMode>,
);
