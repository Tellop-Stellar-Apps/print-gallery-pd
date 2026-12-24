'use client';

/** The page before its contract is published: an example gallery, what goes into each value, and the wallet whose address the first value needs. */

import { useState } from 'react';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { TEST_MONEY_CONTRACT } from '../lib/stellar/deployment.ts';

import { ExampleWall } from './example-wall.tsx';
import { PublishGuide } from './publish-guide.tsx';
import { WalletCard } from './wallet-card.tsx';
import type { WalletSeen } from './wallet-seen.ts';

export function BeforePublishing({ locale }: { readonly locale: Locale }) {
  const [wallet, setWallet] = useState<WalletSeen>({ kind: 'checking' });
  return (
    <>
      <ExampleWall locale={locale} />
      <div className="pg-publish">
        <PublishGuide
          locale={locale}
          values={[
            { input: 'artist', words: t('stellarValue.prints.artist', locale), copy: 'own-wallet' },
            { input: 'money_contract', words: t('stellarValue.prints.money_contract', locale), copy: { address: TEST_MONEY_CONTRACT } },
            { input: 'gallery_name', words: t('stellarValue.prints.gallery_name', locale) },
            { input: 'artist_percent', words: t('print.valuePercent', locale) },
          ]}
          wallet={wallet}
        />
        <WalletCard locale={locale} onWallet={setWallet} />
      </div>
    </>
  );
}
