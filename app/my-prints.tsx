'use client';

/** The connected wallet's own prints: put one on sale again, change or end its offer, or give it to another wallet. */

import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { isAccountAddress } from '../lib/stellar/network.ts';
import { givePrint, offerPrint, priceFits, readPrintsOf, takeDownPrint } from '../lib/stellar/prints.ts';
import type { Print } from '../lib/stellar/prints.ts';

import { amountProblemWords, readAmount } from './amount-text.ts';
import type { GalleryDesk } from './gallery-desk.ts';
import { Missed, PartButtons, useListPart } from './gallery-lists.tsx';
import { Framed } from './gallery-parts.tsx';
import { moneyWords, shareWords } from './gallery-words.ts';
import { shortAddress } from './short-address.ts';
import { problemWords } from './stellar-problems.ts';
import { WaitButton } from './wallet-card.tsx';
import { walletFirst } from './wallet-first.ts';

export function MyPrints({ desk, locale }: { readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { me } = desk;
  return (
    <section className="pg-room">
      <div className="pg-room-head">
        <h2>{t('print.mineTitle', locale)}</h2>
      </div>
      {me === null ? <p className="pg-empty">{walletFirst(desk.wallet, t('print.mineConnect', locale), locale)}</p> : <PrintsOf desk={desk} key={me} locale={locale} me={me} />}
    </section>
  );
}

function PrintsOf({ me, desk, locale }: { readonly me: string; readonly desk: GalleryDesk; readonly locale: Locale }) {
  const { value, missed, again, before, setBefore } = useListPart(me, (from) => readPrintsOf(desk.contractId, me, from), desk);
  const prints = value?.prints ?? null;
  const none = me === desk.overview.artist ? t('print.mineNoneArtist', locale) : t('print.mineNone', locale);
  return (
    <>
      <Missed locale={locale} onAgain={() => void again(true)} reason={missed} />
      {prints === null && missed === null ? <p role="status">{t('print.reading', locale)}</p> : null}
      {prints !== null && prints.length === 0 ? <p className="pg-empty">{before === 0 ? none : t('print.noMore', locale)}</p> : null}
      <ul className="pg-wall" data-size="small">
        {prints?.map((print) => (
          <MyPrint desk={desk} key={print.number} locale={locale} me={me} print={print} />
        ))}
      </ul>
      {prints === null ? null : <PartButtons before={before} locale={locale} onBefore={setBefore} shown={prints} />}
    </>
  );
}

type OwnPrint = { readonly me: string; readonly print: Print; readonly desk: GalleryDesk; readonly locale: Locale };

function MyPrint({ me, print, desk, locale }: OwnPrint) {
  const [open, setOpen] = useState<'offer' | 'give' | null>(null);
  const { number, price } = print;
  const close = () => setOpen(null);
  return (
    <li className="pg-hung">
      <Framed design={print.design} locale={locale} />
      <h3 dir="auto">{print.title}</h3>
      <p>{t('print.copy', locale, { copy: String(print.copy), copies: String(print.copies) })}</p>
      <p className={price === null ? undefined : 'pg-price'}>{price === null ? t('print.notForSale', locale) : t('print.forSaleFor', locale, { price: moneyWords(price, locale) })}</p>
      {open === 'offer' ? <OfferForm desk={desk} locale={locale} me={me} onClose={close} print={print} /> : null}
      {open === 'give' ? <GiveForm desk={desk} locale={locale} me={me} onClose={close} print={print} /> : null}
      {open !== null ? null : (
        <div className="pg-actions">
          <Button disabled={desk.busy} onClick={() => setOpen('offer')} variant="outline">
            {price === null ? t('print.sellAgain', locale) : t('print.changePrice', locale)}
          </Button>
          {price === null ? null : (
            <WaitButton
              busy={desk.busy}
              locale={locale}
              onClick={() => desk.press({ what: 'takeDown', number }, (onStage) => takeDownPrint(desk.contractId, me, number, onStage), t('print.takenDown', locale))}
              variant="outline"
              wait={desk.waitOf('takeDown', number)}
            >
              {t('print.takeDown', locale)}
            </WaitButton>
          )}
          <Button disabled={desk.busy} onClick={() => setOpen('give')} variant="outline">
            {t('print.give', locale)}
          </Button>
        </div>
      )}
    </li>
  );
}

function OfferForm({ me, print, desk, locale, onClose }: OwnPrint & { readonly onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [tried, setTried] = useState(false);
  const field = useId();
  const amount = readAmount(typed, locale);
  const price = amount.ok && priceFits(amount.stroops) ? amount.stroops : null;
  const problem = amount.ok ? t('print.refusedPrice', locale) : amountProblemWords(amount.problem, locale);

  const send = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (price === null) return;
    desk.press({ what: 'offer', number: print.number }, (onStage) => offerPrint(desk.contractId, me, print.number, price, onStage), t('print.offered', locale), onClose);
  };

  return (
    <form className="pg-form" noValidate onSubmit={send}>
      <Field>
        <FieldLabel htmlFor={field}>{t('print.offerPrice', locale)}</FieldLabel>
        <Input autoComplete="off" disabled={desk.busy} id={field} inputMode="decimal" onChange={(event) => setTyped(event.target.value)} value={typed} />
        {tried && price === null ? <FieldError>{problem}</FieldError> : null}
      </Field>
      {price === null ? null : <p role="status">{shareWords(price, desk.overview, me, me, locale)}</p>}
      <div className="pg-actions">
        <WaitButton busy={desk.busy} locale={locale} type="submit" wait={desk.waitOf('offer', print.number)}>
          {print.price === null ? t('print.offerAction', locale) : t('print.changeAction', locale)}
        </WaitButton>
        <Button disabled={desk.busy} onClick={onClose} variant="outline">
          {t('print.cancel', locale)}
        </Button>
      </div>
    </form>
  );
}

function GiveForm({ me, print, desk, locale, onClose }: OwnPrint & { readonly onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [tried, setTried] = useState(false);
  const field = useId();
  const to = typed.trim();
  const problem = !isAccountAddress(to) ? problemWords('invalid-address', locale) : to === me ? t('print.refusedOwnWallet', locale) : null;

  const send = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (problem !== null) return;
    desk.press({ what: 'give', number: print.number }, (onStage) => givePrint(desk.contractId, me, to, print.number, onStage), t('print.given', locale, { wallet: shortAddress(to) }), onClose);
  };

  return (
    <form className="pg-form" noValidate onSubmit={send}>
      <Field>
        <FieldLabel htmlFor={field}>{t('print.giveTo', locale)}</FieldLabel>
        <Input autoComplete="off" disabled={desk.busy} id={field} onChange={(event) => setTyped(event.target.value)} spellCheck={false} value={typed} />
        {tried && problem !== null ? <FieldError>{problem}</FieldError> : null}
      </Field>
      <p>
        {t('print.giveNote', locale)}
        {print.price === null ? null : ` ${t('print.giveEndsOffer', locale)}`}
      </p>
      <div className="pg-actions">
        <WaitButton busy={desk.busy} locale={locale} type="submit" wait={desk.waitOf('give', print.number)}>
          {t('print.giveAction', locale)}
        </WaitButton>
        <Button disabled={desk.busy} onClick={onClose} variant="outline">
          {t('print.cancel', locale)}
        </Button>
      </div>
    </form>
  );
}
