'use client';

/** The prints that are for sale again: whose they are, what they cost, and who gets what part of that. */

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { buyPrint, readOffers, resaleShares } from '../lib/stellar/prints.ts';
import type { Print } from '../lib/stellar/prints.ts';

import type { GalleryDesk } from './gallery-desk.ts';
import { Missed, PartButtons, useListPart } from './gallery-lists.tsx';
import { Framed, ShareBar } from './gallery-parts.tsx';
import { moneyWords, shareWords, tooDear } from './gallery-words.ts';
import { shortAddress } from './short-address.ts';
import { WaitButton } from './wallet-card.tsx';
import { walletFirst } from './wallet-first.ts';

const NONE = BigInt(0);

export function SoldAgain({ desk, locale }: { readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { overview, me } = desk;
  const { value, missed, again, before, setBefore } = useListPart('offers', (from) => readOffers(desk.contractId, from), desk);
  const prints = value?.prints ?? null;
  const total = { amount: moneyWords(overview.artistTotal, locale) };
  return (
    <section className="pg-room">
      <div className="pg-room-head">
        <h2>{t('print.againTitle', locale)}</h2>
        {overview.artistPercent === 0 ? (
          <p>{t('print.shareWhole', locale)}</p>
        ) : (
          <p>
            {t('print.againRule', locale, { percent: String(overview.artistPercent) })}
            {overview.artistTotal === NONE ? null : ` ${me === overview.artist ? t('print.againTotalYou', locale, total) : t('print.againTotal', locale, total)}`}
          </p>
        )}
        {me === null && prints !== null && prints.length > 0 ? <p className="pg-first">{walletFirst(desk.wallet, t('print.connectToBuy', locale), locale)}</p> : null}
      </div>
      <Missed locale={locale} onAgain={() => void again(true)} reason={missed} />
      {prints === null && missed === null ? <p role="status">{t('print.reading', locale)}</p> : null}
      {prints !== null && prints.length === 0 ? <p className="pg-empty">{before === 0 ? t('print.againNone', locale) : t('print.noMore', locale)}</p> : null}
      <ul className="pg-wall" data-size="small">
        {prints?.map((print) => (
          <PrintForSale desk={desk} key={print.number} locale={locale} print={print} />
        ))}
      </ul>
      {prints === null ? null : <PartButtons before={before} locale={locale} onBefore={setBefore} shown={prints} />}
    </section>
  );
}

function PrintForSale({ print, desk, locale }: { readonly print: Print; readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { contractId, overview, wallet, me, busy } = desk;
  const price = print.price ?? NONE;
  const { toArtist, toSeller } = resaleShares(price, overview, print.holder, me ?? undefined);
  /** What leaves the connected wallet: an artist who buys keeps the artist's part. */
  const pays = toArtist + toSeller;
  const poor = tooDear(wallet, pays);
  const done = toArtist === NONE ? t('print.boughtNew', locale) : t('print.boughtAgain', locale, { artist: moneyWords(toArtist, locale) });
  return (
    <li className="pg-hung">
      <Framed design={print.design} locale={locale} />
      <h3 dir="auto">{print.title}</h3>
      <p title={print.holder}>
        {t('print.copy', locale, { copy: String(print.copy), copies: String(print.copies) })}
        {' · '}
        {print.holder === me ? t('print.sellerYou', locale) : t('print.seller', locale, { wallet: shortAddress(print.holder) })}
      </p>
      <p className="pg-price">{moneyWords(price, locale)}</p>
      {toArtist === NONE ? null : <ShareBar percent={overview.artistPercent} />}
      <p>{shareWords(price, overview, print.holder, me, locale)}</p>
      {print.holder === me ? null : (
        <>
          <WaitButton
            busy={busy || me === null || poor}
            locale={locale}
            onClick={() => me !== null && desk.press({ what: 'buy', number: print.number }, (onStage) => buyPrint(contractId, me, print, onStage), done)}
            size="lg"
            wait={desk.waitOf('buy', print.number)}
          >
            {t('print.buy', locale, { price: moneyWords(pays, locale) })}
          </WaitButton>
          {poor ? <p>{t('print.notEnough', locale)}</p> : null}
        </>
      )}
    </li>
  );
}
