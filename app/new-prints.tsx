'use client';

/** The wall: the works, newest first, and a new print of each for as long as there are copies. */

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { buyNew, readWorks } from '../lib/stellar/prints.ts';
import type { Work } from '../lib/stellar/prints.ts';

import type { GalleryDesk } from './gallery-desk.ts';
import { Missed, PartButtons, useListPart } from './gallery-lists.tsx';
import { CopyDots, Framed } from './gallery-parts.tsx';
import { moneyWords, soldWords, tooDear } from './gallery-words.ts';
import { shortAddress } from './short-address.ts';
import { WaitButton } from './wallet-card.tsx';
import { walletFirst } from './wallet-first.ts';

export function NewPrints({ desk, locale }: { readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { overview, me } = desk;
  const { value, missed, again, before, setBefore } = useListPart('works', (from) => readWorks(desk.contractId, from), desk);
  const works = value?.works ?? null;
  const isArtist = me === overview.artist;
  return (
    <section className="pg-room">
      <div className="pg-room-head">
        <h2>{overview.name}</h2>
        <p title={overview.artist}>{t('print.by', locale, { artist: shortAddress(overview.artist) })}</p>
        {me === null && works !== null && works.length > 0 ? <p className="pg-first">{walletFirst(desk.wallet, t('print.connectToBuy', locale), locale)}</p> : null}
      </div>
      <Missed locale={locale} onAgain={() => void again(true)} reason={missed} />
      {works === null && missed === null ? <p role="status">{t('print.reading', locale)}</p> : null}
      {works !== null && works.length === 0 ? <p className="pg-empty">{isArtist ? t('print.wallNoneYou', locale) : t('print.wallNone', locale)}</p> : null}
      <ul className="pg-wall">
        {works?.map((work) => (
          <WorkOnWall desk={desk} key={work.number} locale={locale} work={work} />
        ))}
      </ul>
      {works === null ? null : <PartButtons before={before} locale={locale} onBefore={setBefore} shown={works} />}
    </section>
  );
}

function WorkOnWall({ work, desk, locale }: { readonly work: Work; readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { contractId, wallet, me, busy } = desk;
  const poor = tooDear(wallet, work.price);
  return (
    <li className="pg-hung">
      <Framed design={work.design} locale={locale} />
      <h3 dir="auto">{work.title}</h3>
      <CopyDots copies={work.copies} sold={work.sold} />
      <p>{soldWords(work, locale)}</p>
      {work.sold === work.copies ? null : me === desk.overview.artist ? (
        <>
          <p className="pg-price">{moneyWords(work.price, locale)}</p>
          <p>{t('print.yourWork', locale)}</p>
        </>
      ) : (
        <>
          <WaitButton
            busy={busy || me === null || poor}
            locale={locale}
            onClick={() => me !== null && desk.press({ what: 'buyNew', number: work.number }, (onStage) => buyNew(contractId, me, work.number, onStage), t('print.boughtNew', locale))}
            size="lg"
            wait={desk.waitOf('buyNew', work.number)}
          >
            {t('print.buy', locale, { price: moneyWords(work.price, locale) })}
          </WaitButton>
          {poor ? <p>{t('print.notEnough', locale)}</p> : null}
        </>
      )}
    </li>
  );
}
