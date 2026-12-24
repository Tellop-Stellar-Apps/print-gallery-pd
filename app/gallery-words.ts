/** The page's words for money, copies, a resale's payments and a contract's "no": plain code, so the server can use it too. */

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { ChangeRefused } from '../lib/stellar/change.ts';
import { STROOPS_PER_UNIT, formatTestMoney } from '../lib/stellar/network.ts';
import { MONEY_NOT_ENOUGH, MONEY_WALLET_NOT_OPEN, PRINT_REFUSALS, resaleShares } from '../lib/stellar/prints.ts';
import type { GalleryOverview, Work } from '../lib/stellar/prints.ts';

import type { WalletSeen } from './wallet-seen.ts';

/** The change under way, and the work or print it is about (0 for a new work). */
export type Doing = { readonly what: 'make' | 'buyNew' | 'buy' | 'offer' | 'takeDown' | 'give'; readonly number: number };

export function moneyWords(amount: bigint, locale: Locale): string {
  return t('stellar.testMoney', locale, { amount: formatDecimal(formatTestMoney(amount), locale) });
}

export function soldWords({ sold, copies }: Pick<Work, 'sold' | 'copies'>, locale: Locale): string {
  const counts = { sold: String(sold), copies: String(copies) };
  if (copies === 1) return sold === 1 ? t('print.soldOnly', locale) : t('print.onlyCopy', locale);
  if (sold === copies) return t('print.soldAll', locale, counts);
  return sold === 0 ? t('print.soldNone', locale, counts) : t('print.sold', locale, counts);
}

/** Who gets what when a print is sold again for `price`. `me` is the reader's wallet, if one is connected. */
export function shareWords(price: bigint, overview: GalleryOverview, seller: string, me: string | null, locale: Locale): string {
  const { toArtist, toSeller } = resaleShares(price, overview, seller, me ?? undefined);
  const parts = { artist: moneyWords(toArtist, locale), seller: moneyWords(toSeller, locale) };
  if (seller === overview.artist) return seller === me ? t('print.shareWholeYou', locale) : t('print.shareArtistSells', locale);
  if (toSeller === price) return overview.artistPercent === 0 ? (seller === me ? t('print.shareWholeYou', locale) : t('print.shareWhole', locale)) : t('print.shareTooSmall', locale);
  if (me === overview.artist) return t('print.shareArtistBuys', locale, parts);
  return seller === me ? t('print.shareSplitYou', locale, parts) : t('print.shareSplit', locale, parts);
}

/** Whether `wallet` surely has too little for `price`: the network keeps 1 test XLM in every wallet. */
export function tooDear(wallet: WalletSeen, price: bigint): boolean {
  return wallet.kind === 'connected' && typeof wallet.testMoney === 'bigint' && wallet.testMoney < price + STROOPS_PER_UNIT;
}

/** The app's words for a number the gallery or the test money refused with; `undefined` leaves the kit's words for the reason. */
export function refusalWords(end: ChangeRefused, what: Doing['what'], locale: Locale): string | undefined {
  if (end.reason !== 'call-refused') return undefined;
  switch (end.code) {
    case PRINT_REFUSALS.titleOutOfRange:
      return t('print.refusedTitle', locale);
    case PRINT_REFUSALS.priceOutOfRange:
      return t('print.refusedPrice', locale);
    case PRINT_REFUSALS.copiesOutOfRange:
      return t('print.refusedCopies', locale);
    case PRINT_REFUSALS.galleryFull:
      return t('print.full', locale);
    case PRINT_REFUSALS.noSuchWork:
      return t('print.refusedNoWork', locale);
    case PRINT_REFUSALS.soldOut:
      return t('print.refusedSoldOut', locale);
    case PRINT_REFUSALS.noSuchPrint:
      return t('print.refusedNoPrint', locale);
    case PRINT_REFUSALS.notYourPrint:
      return t('print.refusedNotYours', locale);
    case PRINT_REFUSALS.alreadyYours:
      if (what === 'give') return t('print.refusedOwnWallet', locale);
      return what === 'buyNew' ? t('print.refusedArtist', locale) : t('print.refusedAlreadyYours', locale);
    case PRINT_REFUSALS.notForSale:
      return t('print.refusedNotForSale', locale);
    case PRINT_REFUSALS.offerChanged:
      return t('print.refusedOfferChanged', locale);
    case MONEY_NOT_ENOUGH:
      return t('print.refusedMoney', locale);
    case MONEY_WALLET_NOT_OPEN:
      return t('print.refusedWalletNotOpen', locale);
    default:
      return undefined;
  }
}
