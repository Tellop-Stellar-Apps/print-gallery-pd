/**
 * The first page of Print Gallery. The works and the prints live in the
 * `prints` contract; its address comes from the record that Tellop writes when
 * the person publishes it, read here on every request. This server code asks no
 * network: every question to Stellar goes out from the browser.
 */

import { Badge } from '@/components/ui/badge';

import { getLocale, t } from '../lib/i18n/index.js';
import { loadContractRecord } from '../lib/stellar/server.ts';

import { BeforePublishing } from './before-publishing.tsx';
import { GalleryArea } from './gallery-area.tsx';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const locale = getLocale();
  const record = await loadContractRecord('prints');

  return (
    <main className="pg-page" data-tellop-app-marker="ok">
      <header className="pg-head">
        <h1>{t('app.title', locale)}</h1>
        <p>{t('app.tagline', locale)}</p>
        <div className="pg-head-facts">
          <Badge variant="outline">{t('stellar.testNetwork', locale)}</Badge>
          <p>{t('stellar.testMoneyApp', locale)}</p>
        </div>
      </header>
      {/* A contract published again has a new address: the working part starts afresh for it. */}
      {record.published ? <GalleryArea contractId={record.contractId} key={record.contractId} locale={locale} /> : <BeforePublishing locale={locale} />}
      <footer className="pg-foot">
        <p>{t('print.limitSales', locale)}</p>
        <p>{t('print.limitPicture', locale)}</p>
        <p>{t('print.limitNetwork', locale)}</p>
      </footer>
    </main>
  );
}
