'use client';

/** What the page's three lists share: the part of a list on show, the way to the next part, and a reading that got no answer. */

import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { StellarProblem } from '../lib/stellar/network.ts';
import { LISTED_MOST } from '../lib/stellar/prints.ts';

import { useAskedAgain } from './gallery-desk.ts';
import type { GalleryDesk } from './gallery-desk.ts';
import { NoticeLine } from './notice-line.tsx';
import { useReading } from './reading.ts';
import type { Answer } from './reading.ts';
import { problemWords } from './stellar-problems.ts';

/** Reads one part of a list; `before` is 0 for the first part, or the last number of the part before. */
export function useListPart<T extends object>(about: string, ask: (before: number) => Promise<Answer<T>>, desk: GalleryDesk) {
  const [before, setBefore] = useState(0);
  const { state, again } = useReading(`${desk.contractId} ${about} ${before}`, () => ask(before));
  useAskedAgain(desk, again);
  const missed = state.kind === 'problem' ? state.reason : state.kind === 'read' ? state.missed : null;
  return { value: state.kind === 'read' ? state.value : null, missed, again, before, setBefore };
}

export function Missed(props: { readonly reason: StellarProblem | null; readonly onAgain: () => void; readonly locale: Locale }) {
  if (props.reason === null) return null;
  return (
    <div className="pg-missed">
      <NoticeLine kind="flag">{problemWords(props.reason, props.locale)}</NoticeLine>
      <Button onClick={props.onAgain} variant="outline">
        {t('wallet.tryAgain', props.locale)}
      </Button>
    </div>
  );
}

export function PartButtons(props: {
  readonly shown: readonly { readonly number: number }[];
  readonly before: number;
  readonly onBefore: (before: number) => void;
  readonly locale: Locale;
}) {
  const { shown, before, onBefore, locale } = props;
  const last = shown.length === LISTED_MOST ? shown[shown.length - 1].number : 1;
  // Number 1 is the first work: nothing hangs before it.
  if (before === 0 && last === 1) return null;
  return (
    <div className="pg-more">
      {before === 0 ? null : (
        <Button onClick={() => onBefore(0)} variant="outline">
          {t('print.firstOnes', locale)}
        </Button>
      )}
      {last === 1 ? null : (
        <Button onClick={() => onBefore(last)} variant="outline">
          {t('print.more', locale)}
        </Button>
      )}
    </div>
  );
}
