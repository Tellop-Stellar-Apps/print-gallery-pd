/**
 * The app's calls to its `prints` contract (`contracts/prints/`): a gallery of
 * numbered prints that can pay the artist a part when a print is sold again.
 *
 *  - Readings, nothing signed: {@link readOverview}, {@link readWorks},
 *    {@link readPrint}, {@link readPrintsOf} and {@link readOffers}.
 *  - Changes, signed in the connected wallet: {@link makeWork}, {@link buyNew},
 *    {@link offerPrint}, {@link takeDownPrint}, {@link buyPrint} and
 *    {@link givePrint}. Each goes through `changeContract`, so a slow network
 *    never makes a person pay twice.
 *
 * Every answer from the network is checked for its shape; any other shape is
 * `unexpected-answer`. Money is a `bigint` of the test money's smallest units.
 * The contract's address comes from `loadContractRecord('prints')` on the
 * server; never written here.
 */

import { changeContract } from './change.ts';
import type { ChangeEnd, OnStage } from './change.ts';
import { readContract } from './contract.ts';
import type { ContractArgument } from './contract.ts';
import { isRecord } from './http.ts';
import { isAccountAddress, isContractAddress } from './network.ts';
import type { Endpoints, StellarProblem } from './network.ts';

/* The contract's own limits (`contracts/prints/src/lib.rs`). */
export const ARTIST_PERCENT_MOST = 25;
export const COPIES_MOST = 50;
export const WORKS_MOST = 40;
/** In bytes: a letter such as ş or ğ counts as two. */
export const TITLE_MOST_BYTES = 60;
const NAME_MOST_BYTES = 40;
/** The most works or prints one reading answers. */
export const LISTED_MOST = 20;
/** The lowest price is 1 unit, the highest 1,000,000 test XLM. */
export const PRICE_MOST = BigInt(1_000_000) * BigInt(10_000_000);
/** A print's number is its work's number times this, and its copy's number: copy 3 of work 7 is print 703. */
const NUMBER_STEP = 100;

/** Why the contract said no: the `code` beside `call-refused`. 900 and 901 can only meet the one who publishes. */
export const PRINT_REFUSALS = Object.freeze({
  titleOutOfRange: 902,
  priceOutOfRange: 903,
  copiesOutOfRange: 904,
  galleryFull: 905,
  noSuchWork: 906,
  soldOut: 907,
  noSuchPrint: 908,
  notYourPrint: 909,
  alreadyYours: 910,
  notForSale: 911,
  offerChanged: 912,
});

/** The test money's own refusal, in the same `code`: the wallet has less than the price and the 1 test XLM or so that the network keeps in it. */
export const MONEY_NOT_ENOUGH = 10;

/** Also the test money's: a wallet that is to be paid was closed or never opened, and less than 1 test XLM cannot open it. */
export const MONEY_WALLET_NOT_OPEN = 14;

/** A reading that did not go ahead, and why. `code` is the contract's own number when it refused. */
export type PrintProblem = { readonly ok: false; readonly reason: StellarProblem; readonly code?: number };

export type GalleryOverview = {
  readonly name: string;
  /** The artist's wallet: only this one makes works, and every new print is paid to it. */
  readonly artist: string;
  readonly moneyContract: string;
  /** The artist's part of a resale, in hundredths of the price: 0 to {@link ARTIST_PERCENT_MOST}. */
  readonly artistPercent: number;
  /** How many works there are: the newest one's number. */
  readonly workCount: number;
  /** What the artist's part of other people's sales has come to. */
  readonly artistTotal: bigint;
};

export type Work = {
  /** From 1. */
  readonly number: number;
  readonly title: string;
  /** The number the page draws the picture from. */
  readonly design: number;
  /** The price of a new copy, which never changes. */
  readonly price: bigint;
  readonly copies: number;
  readonly sold: number;
};

/** One sold print. */
export type Print = {
  readonly number: number;
  readonly work: number;
  /** "3 of 20" is copy 3 of 20 copies. */
  readonly copy: number;
  readonly copies: number;
  readonly title: string;
  readonly design: number;
  readonly holder: string;
  /** What the holder asks for it, or `null` when it is not for sale. */
  readonly price: bigint | null;
};

export type OverviewReading = { readonly ok: true; readonly overview: GalleryOverview } | PrintProblem;
export type WorksReading = { readonly ok: true; readonly works: readonly Work[] } | PrintProblem;
/** `print` is `null` when no sold print has the number. */
export type PrintReading = { readonly ok: true; readonly print: Print | null } | PrintProblem;
export type PrintsReading = { readonly ok: true; readonly prints: readonly Print[] } | PrintProblem;

const UNEXPECTED: PrintProblem = Object.freeze({ ok: false, reason: 'unexpected-answer' });
const NONE = BigInt(0);

function problemOf(answer: { readonly reason: StellarProblem; readonly code?: number }): PrintProblem {
  return answer.code === undefined ? { ok: false, reason: answer.reason } : { ok: false, reason: answer.reason, code: answer.code };
}

/* ------------------------------------------------------------------------ */
/* Plain sums                                                               */
/* ------------------------------------------------------------------------ */

/**
 * What a resale moves, worked out as the contract does: the artist's part is
 * rounded down and the seller gets the rest. An artist who sells gets the whole
 * price as the seller. An artist who buys keeps the part, so pays only the rest.
 */
export function resaleShares(
  price: bigint,
  overview: Pick<GalleryOverview, 'artist' | 'artistPercent'>,
  seller: string,
  buyer?: string,
): { readonly toArtist: bigint; readonly toSeller: bigint } {
  if (seller === overview.artist) return { toArtist: NONE, toSeller: price };
  const part = (price * BigInt(overview.artistPercent)) / BigInt(100);
  return { toArtist: buyer === overview.artist ? NONE : part, toSeller: price - part };
}

/** Whether a work can have this title: 1 to {@link TITLE_MOST_BYTES} bytes. */
export function titleFits(title: string): boolean {
  const bytes = new TextEncoder().encode(title).length;
  return bytes >= 1 && bytes <= TITLE_MOST_BYTES;
}

/** Whether a work or an offer can have this price. */
export function priceFits(price: bigint): boolean {
  return price > NONE && price <= PRICE_MOST;
}

/* ------------------------------------------------------------------------ */
/* Shapes                                                                   */
/* ------------------------------------------------------------------------ */

/** A whole number as the network gives a 32-bit one. */
function isWhole(value: unknown, least = 0, most = 4_294_967_295): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;
}

function isAmount(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= NONE;
}

function isText(value: unknown, mostBytes: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= mostBytes;
}

function isAddress(value: unknown): value is string {
  return isAccountAddress(value) || isContractAddress(value);
}

function overviewFrom(value: unknown): GalleryOverview | null {
  if (!isRecord(value)) return null;
  const { artist, gallery_name: name, money_contract: moneyContract, artist_percent: artistPercent, work_count: workCount, artist_total: artistTotal } = value;
  if (!isText(name, NAME_MOST_BYTES) || !isAddress(artist) || !isContractAddress(moneyContract)) return null;
  if (!isWhole(artistPercent, 0, ARTIST_PERCENT_MOST) || !isWhole(workCount, 0, WORKS_MOST) || !isAmount(artistTotal)) return null;
  return { name, artist, moneyContract, artistPercent, workCount, artistTotal };
}

function workFrom(value: unknown): Work | null {
  if (!isRecord(value)) return null;
  const { number, title, design, price, copies, sold } = value;
  if (!isWhole(number, 1, WORKS_MOST) || !isText(title, TITLE_MOST_BYTES) || !isWhole(design)) return null;
  if (!isAmount(price) || !priceFits(price) || !isWhole(copies, 1, COPIES_MOST) || !isWhole(sold, 0, copies)) return null;
  return { number, title, design, price, copies, sold };
}

function printFrom(value: unknown): Print | null {
  if (!isRecord(value)) return null;
  const { number, work, copy, copies, title, design, holder, price } = value;
  if (!isWhole(work, 1, WORKS_MOST) || !isWhole(copies, 1, COPIES_MOST) || !isWhole(copy, 1, copies)) return null;
  if (!isWhole(number) || number !== work * NUMBER_STEP + copy) return null;
  if (!isText(title, TITLE_MOST_BYTES) || !isWhole(design) || !isAddress(holder)) return null;
  if (!isAmount(price) || price > PRICE_MOST) return null;
  return { number, work, copy, copies, title, design, holder, price: price === NONE ? null : price };
}

/** A page of a list: at most {@link LISTED_MOST}, each number below the one before it and below `before`. */
function pageFrom<T extends { readonly number: number }>(value: unknown, before: number, itemFrom: (item: unknown) => T | null): readonly T[] | null {
  if (!Array.isArray(value) || value.length > LISTED_MOST) return null;
  const items: T[] = [];
  let below = before === 0 ? Infinity : before;
  for (const each of value) {
    const item = itemFrom(each);
    if (item === null || item.number >= below) return null;
    below = item.number;
    items.push(item);
  }
  return items;
}

const address = (value: string): ContractArgument => ({ type: 'address', value });
const whole = (value: number): ContractArgument => ({ type: 'u32', value: BigInt(value) });
const amount = (value: bigint): ContractArgument => ({ type: 'i128', value });

/* ------------------------------------------------------------------------ */
/* Readings                                                                 */
/* ------------------------------------------------------------------------ */

/** The gallery's values, how many works it has, and the artist's total from resales. */
export async function readOverview(contractId: string, endpoints?: Endpoints): Promise<OverviewReading> {
  const reading = await readContract(contractId, 'overview', [], endpoints);
  if (!reading.ok) return problemOf(reading);
  const overview = overviewFrom(reading.value);
  return overview === null ? UNEXPECTED : { ok: true, overview };
}

/**
 * The newest works first, at most {@link LISTED_MOST} for a call. For the next
 * ones, ask again with `before` as the smallest number so far. The lists of
 * prints work in the same way.
 */
export async function readWorks(contractId: string, before = 0, endpoints?: Endpoints): Promise<WorksReading> {
  if (!isWhole(before)) return { ok: false, reason: 'invalid-value' };
  const reading = await readContract(contractId, 'works', [whole(before), whole(LISTED_MOST)], endpoints);
  if (!reading.ok) return problemOf(reading);
  const works = pageFrom(reading.value, before, workFrom);
  return works === null ? UNEXPECTED : { ok: true, works };
}

/** One sold print, or `null` when no sold print has this number. */
export async function readPrint(contractId: string, number: number, endpoints?: Endpoints): Promise<PrintReading> {
  if (!isWhole(number)) return { ok: false, reason: 'invalid-value' };
  const reading = await readContract(contractId, 'print', [whole(number)], endpoints);
  if (!reading.ok) return problemOf(reading);
  if (reading.value === null || reading.value === undefined) return { ok: true, print: null };
  const print = printFrom(reading.value);
  return print === null || print.number !== number ? UNEXPECTED : { ok: true, print };
}

/** The prints `wallet` holds, from the highest number. */
export async function readPrintsOf(contractId: string, wallet: string, before = 0, endpoints?: Endpoints): Promise<PrintsReading> {
  if (!isAccountAddress(wallet)) return { ok: false, reason: 'invalid-address' };
  if (!isWhole(before)) return { ok: false, reason: 'invalid-value' };
  const reading = await readContract(contractId, 'prints_of', [address(wallet), whole(before), whole(LISTED_MOST)], endpoints);
  if (!reading.ok) return problemOf(reading);
  const prints = pageFrom(reading.value, before, printFrom);
  return prints === null || prints.some(({ holder }) => holder !== wallet) ? UNEXPECTED : { ok: true, prints };
}

/** The prints for sale again, from the highest number. Each of them has a price. */
export async function readOffers(contractId: string, before = 0, endpoints?: Endpoints): Promise<PrintsReading> {
  if (!isWhole(before)) return { ok: false, reason: 'invalid-value' };
  const reading = await readContract(contractId, 'offers', [whole(before), whole(LISTED_MOST)], endpoints);
  if (!reading.ok) return problemOf(reading);
  const prints = pageFrom(reading.value, before, printFrom);
  return prints === null || prints.some(({ price }) => price === null) ? UNEXPECTED : { ok: true, prints };
}

/* ------------------------------------------------------------------------ */
/* Changes                                                                  */
/* ------------------------------------------------------------------------ */

const NO_STAGES: OnStage = () => {};
const INVALID_VALUE: ChangeEnd = Object.freeze({ ok: false, reason: 'invalid-value', hash: null });

/** The artist hangs a new work. From any other wallet it ends as `needs-another-signature`, before the wallet opens. */
export async function makeWork(
  contractId: string,
  wallet: string,
  work: Pick<Work, 'title' | 'design' | 'price' | 'copies'>,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  const { title, design, price, copies } = work;
  if (!titleFits(title) || !isWhole(design) || !priceFits(price) || !isWhole(copies, 1, COPIES_MOST)) return INVALID_VALUE;
  const args: ContractArgument[] = [{ type: 'string', value: title }, whole(design), amount(price), whole(copies)];
  return changeContract(contractId, 'make_work', args, wallet, onStage, endpoints);
}

/** The connected wallet pays the work's price to the artist and gets the next copy: {@link readPrintsOf} then shows its number. */
export async function buyNew(
  contractId: string,
  wallet: string,
  work: number,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  if (!isWhole(work)) return INVALID_VALUE;
  return changeContract(contractId, 'buy_new', [address(wallet), whole(work)], wallet, onStage, endpoints);
}

/** The holder offers a print at `price`, or changes the price of its offer. */
export async function offerPrint(
  contractId: string,
  wallet: string,
  print: number,
  price: bigint,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  if (!isWhole(print) || !priceFits(price)) return INVALID_VALUE;
  return changeContract(contractId, 'offer', [address(wallet), whole(print), amount(price)], wallet, onStage, endpoints);
}

/** The holder ends the offer of a print. */
export async function takeDownPrint(
  contractId: string,
  wallet: string,
  print: number,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  if (!isWhole(print)) return INVALID_VALUE;
  return changeContract(contractId, 'take_down', [address(wallet), whole(print)], wallet, onStage, endpoints);
}

/**
 * The connected wallet buys a print that is for sale again. Give it the print
 * exactly as the page showed it: the call names that seller and that price, and
 * the contract refuses any other (`offerChanged`).
 */
export async function buyPrint(
  contractId: string,
  wallet: string,
  print: Pick<Print, 'number' | 'holder' | 'price'>,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  if (!isWhole(print.number) || print.price === null || !priceFits(print.price)) return INVALID_VALUE;
  const args = [address(wallet), whole(print.number), address(print.holder), amount(print.price)];
  return changeContract(contractId, 'buy', args, wallet, onStage, endpoints);
}

/** The holder gives a print to another wallet. No test XLM moves, and nobody but the new holder can give it back. */
export async function givePrint(
  contractId: string,
  wallet: string,
  to: string,
  print: number,
  onStage: OnStage = NO_STAGES,
  endpoints?: Endpoints,
): Promise<ChangeEnd> {
  if (!isAccountAddress(to)) return { ok: false, reason: 'invalid-address', hash: null };
  if (!isWhole(print)) return INVALID_VALUE;
  return changeContract(contractId, 'give', [address(wallet), address(to), whole(print)], wallet, onStage, endpoints);
}
