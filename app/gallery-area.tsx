'use client';

/**
 * The working part of the page once the contract is published. It keeps what
 * the walls share: the wallet, the gallery's own facts, the one change under
 * way, and the questions to ask again after it.
 */

import { useCallback, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { readOverview } from '../lib/stellar/prints.ts';

import { ExampleWall } from './example-wall.tsx';
import { useAskedAgain } from './gallery-desk.ts';
import type { Again, GalleryDesk } from './gallery-desk.ts';
import { Missed } from './gallery-lists.tsx';
import { refusalWords } from './gallery-words.ts';
import type { Doing } from './gallery-words.ts';
import { HeldChangeLine, useHeldChange } from './held-change.tsx';
import { MyPrints } from './my-prints.tsx';
import { NewPrints } from './new-prints.tsx';
import { NoticeLine } from './notice-line.tsx';
import { useReading } from './reading.ts';
import { SoldAgain } from './sold-again.tsx';
import { Studio } from './studio.tsx';
import { useChange } from './use-change.ts';
import { OutcomeLine, WalletCard } from './wallet-card.tsx';
import type { WalletSeen } from './wallet-seen.ts';

export function GalleryArea({ contractId, locale }: { readonly contractId: string; readonly locale: Locale }) {
  const [wallet, setWallet] = useState<WalletSeen>({ kind: 'checking' });
  const [working, setWorking] = useState(false);
  const [changes, setChanges] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  /** What the refusal's words are about: known at once, while `doing` waits for the next drawing. */
  const lastWhat = useRef<Doing['what']>('buyNew');
  const questions = useRef(new Set<Again>());
  const me = wallet.kind === 'connected' ? wallet.address : null;

  const keepAsking = useCallback((again: Again) => {
    questions.current.add(again);
    return () => {
      questions.current.delete(again);
    };
  }, []);
  const onChanged = useCallback(async () => {
    setChanges((count) => count + 1);
    await Promise.all([...questions.current].map((again) => again()));
  }, []);

  const held = useHeldChange(me, () => void onChanged());
  const busy = working || held.hash !== null;
  const change = useChange({ busy, onBusy: setWorking, holds: held.holds, wentThrough: held.wentThrough, onChanged }, (end) => refusalWords(end, lastWhat.current, locale));

  const about = useReading(contractId, () => readOverview(contractId));
  useAskedAgain({ keepAsking }, about.again);
  const missed = about.state.kind === 'problem' ? about.state.reason : about.state.kind === 'read' ? about.state.missed : null;
  const again = () => void about.again(true);

  if (missed === 'contract-not-found') {
    return (
      <>
        <div className="pg-missed">
          <NoticeLine kind="flag">{t('print.gone', locale)}</NoticeLine>
          <Button onClick={again} variant="outline">
            {t('wallet.tryAgain', locale)}
          </Button>
        </div>
        <ExampleWall locale={locale} />
      </>
    );
  }

  const desk: GalleryDesk | null =
    about.state.kind !== 'read'
      ? null
      : {
          contractId,
          overview: about.state.value.overview,
          wallet,
          me,
          busy,
          keepAsking,
          press(next, work, done, after) {
            lastWhat.current = next.what;
            setDoing(next);
            void change.start(work, done, after);
          },
          waitOf: (what, number) => (doing !== null && doing.what === what && doing.number === number ? change.wait : null),
        };

  return (
    <>
      <div className="pg-wallet">
        <WalletCard locale={locale} onWallet={setWallet} readAgain={changes} />
      </div>
      <Missed locale={locale} onAgain={again} reason={missed} />
      {desk === null ? (
        missed === null ? <p role="status">{t('print.reading', locale)}</p> : null
      ) : (
        <>
          {me !== null && me === desk.overview.artist ? <Studio desk={desk} locale={locale} me={me} /> : null}
          <NewPrints desk={desk} locale={locale} />
          <SoldAgain desk={desk} locale={locale} />
          <MyPrints desk={desk} locale={locale} />
        </>
      )}
      {/* How a change ended stays in view wherever the page stands: the print it was about may hang elsewhere by now. */}
      <div className="pg-told">
        <OutcomeLine locale={locale} outcome={change.outcome} />
        <HeldChangeLine busy={working} held={held} locale={locale} />
        {change.outcome === null ? null : (
          <Button onClick={change.clear} variant="outline">
            {t('print.close', locale)}
          </Button>
        )}
      </div>
    </>
  );
}
