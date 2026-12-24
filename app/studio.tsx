'use client';

/** The artist's part: turn through designs, pick one, and hang it as a new work with a title, a price and a number of copies. */

import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { DESIGN_MOST } from '../lib/print-gallery/design.ts';
import { COPIES_MOST, WORKS_MOST, makeWork, priceFits, titleFits } from '../lib/stellar/prints.ts';

import { amountProblemWords, readAmount } from './amount-text.ts';
import type { GalleryDesk } from './gallery-desk.ts';
import { Framed } from './gallery-parts.tsx';
import { Picture } from './picture.tsx';
import { WaitButton } from './wallet-card.tsx';

/** Two of each family at a time. */
const SHOWN = 8;
const ONE_OR_MORE = /^[1-9][0-9]?$/u;

export function Studio({ desk, me, locale }: { readonly desk: GalleryDesk; readonly me: string; readonly locale: Locale }) {
  const { workCount } = desk.overview;
  const [open, setOpen] = useState(false);
  if (workCount >= WORKS_MOST) return <p className="pg-empty">{t('print.full', locale)}</p>;
  // An empty wall is the artist's first job.
  if (!open && workCount > 0) {
    return (
      <Button className="pg-open" disabled={desk.busy} onClick={() => setOpen(true)} size="lg">
        {t('print.make', locale)}
      </Button>
    );
  }
  return <MakeForm desk={desk} key={workCount} locale={locale} me={me} onClose={() => setOpen(false)} />;
}

function MakeForm({ desk, me, locale, onClose }: { readonly desk: GalleryDesk; readonly me: string; readonly locale: Locale; readonly onClose: () => void }) {
  const { workCount } = desk.overview;
  /** The first design on show: each new work starts the artist at designs not shown for the last one. */
  const [first, setFirst] = useState(workCount * SHOWN);
  const [design, setDesign] = useState(first);
  const [title, setTitle] = useState('');
  const [typedPrice, setTypedPrice] = useState('');
  const [typedCopies, setTypedCopies] = useState('20');
  const [tried, setTried] = useState(false);
  const id = useId();

  const turn = (to: number) => {
    setFirst(to);
    setDesign(to);
  };
  const amount = readAmount(typedPrice, locale);
  const price = amount.ok && priceFits(amount.stroops) ? amount.stroops : null;
  const copies = ONE_OR_MORE.test(typedCopies.trim()) && Number(typedCopies) <= COPIES_MOST ? Number(typedCopies) : null;
  const named = titleFits(title.trim());

  const send = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!named || price === null || copies === null) return;
    const work = { title: title.trim(), design, price, copies };
    desk.press({ what: 'make', number: 0 }, (onStage) => makeWork(desk.contractId, me, work, onStage), t('print.made', locale), () => {
      // On an empty wall this form stays until the wall is read again: sent once more, it would hang the work twice.
      setTitle('');
      setTypedPrice('');
      setTried(false);
      onClose();
    });
  };

  return (
    <section className="pg-studio">
      <div className="pg-studio-print">
        <Framed design={design} locale={locale} />
      </div>
      <div className="pg-studio-side">
        <h2>{t('print.make', locale)}</h2>
        <p>{t('print.makeWords', locale)}</p>
        <ul className="pg-designs">
          {Array.from({ length: SHOWN }, (_, i) => first + i).map((number) => (
            <li key={number}>
              <Button aria-pressed={number === design} className="pg-design" disabled={desk.busy} onClick={() => setDesign(number)} variant="outline">
                <Picture design={number} locale={locale} />
                <span>{t('print.designNumber', locale, { number: String(number) })}</span>
              </Button>
            </li>
          ))}
        </ul>
        <div className="pg-actions">
          <Button disabled={desk.busy || first < SHOWN} onClick={() => turn(first - SHOWN)} variant="outline">
            {t('print.designsBack', locale)}
          </Button>
          <Button disabled={desk.busy || first + 2 * SHOWN > DESIGN_MOST} onClick={() => turn(first + SHOWN)} variant="outline">
            {t('print.designsNext', locale)}
          </Button>
        </div>
        <form className="pg-form" noValidate onSubmit={send}>
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>{t('print.workTitle', locale)}</FieldLabel>
            <Input autoComplete="off" disabled={desk.busy} id={`${id}-title`} onChange={(event) => setTitle(event.target.value)} value={title} />
            {tried && !named ? <FieldError>{t('print.refusedTitle', locale)}</FieldError> : null}
          </Field>
          <div className="pg-form-pair">
            <Field>
              <FieldLabel htmlFor={`${id}-price`}>{t('print.workPrice', locale)}</FieldLabel>
              <Input autoComplete="off" disabled={desk.busy} id={`${id}-price`} inputMode="decimal" onChange={(event) => setTypedPrice(event.target.value)} value={typedPrice} />
              {tried && price === null ? <FieldError>{amount.ok ? t('print.refusedPrice', locale) : amountProblemWords(amount.problem, locale)}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-copies`}>{t('print.workCopies', locale)}</FieldLabel>
              <Input autoComplete="off" disabled={desk.busy} id={`${id}-copies`} inputMode="numeric" onChange={(event) => setTypedCopies(event.target.value)} value={typedCopies} />
              {tried && copies === null ? <FieldError>{t('print.refusedCopies', locale)}</FieldError> : null}
            </Field>
          </div>
          <p>{t('print.makeForever', locale)}</p>
          <div className="pg-actions">
            <WaitButton busy={desk.busy} locale={locale} size="lg" type="submit" wait={desk.waitOf('make', 0)}>
              {t('print.makeAction', locale)}
            </WaitButton>
            {workCount === 0 ? null : (
              <Button disabled={desk.busy} onClick={onClose} size="lg" variant="outline">
                {t('print.cancel', locale)}
              </Button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
