/** What the parts of the published page share: the wallet, the gallery, the one change under way, and the questions to ask again after it. */

import { useEffect } from 'react';

import type { ChangeEnd, OnStage } from '../lib/stellar/change.ts';
import type { GalleryOverview } from '../lib/stellar/prints.ts';

import type { Doing } from './gallery-words.ts';
import type { WalletSeen } from './wallet-seen.ts';
import type { ChangeWait } from './wallet-wait.ts';

export type Again = (fresh?: boolean) => Promise<unknown>;

export type GalleryDesk = {
  readonly contractId: string;
  readonly overview: GalleryOverview;
  readonly wallet: WalletSeen;
  /** The connected wallet's address, or `null`. */
  readonly me: string | null;
  /** A change is under way, or one may still go through: every button for a change rests. */
  readonly busy: boolean;
  /**
   * Starts a change; a form closes itself in `after`, once its change went through. How it ends is told at
   * the foot of the page: the print it was about has often left its place by then.
   */
  readonly press: (doing: Doing, work: (onStage: OnStage) => Promise<ChangeEnd>, done: string, after?: () => void) => void;
  /** The steps of the change of this kind about this work or print, while it is the one under way. */
  readonly waitOf: (what: Doing['what'], number: number) => ChangeWait | null;
  /** Keeps a question to ask again after each change; answers how to forget it. */
  readonly keepAsking: (again: Again) => () => void;
};

/** Asks `again` after each change on the page, for as long as this part is drawn. */
export function useAskedAgain({ keepAsking }: Pick<GalleryDesk, 'keepAsking'>, again: Again): void {
  useEffect(() => keepAsking(again), [keepAsking, again]);
}
