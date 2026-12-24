/** What the stand-in test network answers to this app's own questions; `state.landed` names the calls that went through. */

import { Buffer } from 'node:buffer';

import { StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';

import { scAddress, scI128 } from '../stellar/fake-network.mjs';

/** Where the test money lives in the stand-in network. */
const MONEY = StrKey.encodeContract(Buffer.alloc(32, 5));

export const u32 = (value) => xdr.ScVal.scvU32(value);
export const text = (value) => xdr.ScVal.scvString(value);
export const list = (values) => xdr.ScVal.scvVec(values);
/** A record as a contract answers it: its names in order. */
export const record = (fields) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })),
  );
export const XLM = BigInt(10_000_000);
export const times = (state, name) => state.landed.filter((landed) => landed === name).length;

/**
 * A stand-in for the `prints` contract that keeps what is done in it.
 * `works` start it, oldest first: `{ title, design, price, copies, prints }`,
 * where `prints` holds the sold copies in order, as `{ holder, price }`.
 * Prices are whole test XLM. A change is carried out once the network says it
 * went through, so a slow network shows the old gallery until then.
 */
export function standInGallery({ artist, name = 'White Wall', percent = 10, works: start = [], total = 0 }) {
  const works = start.map(({ prints = [], ...work }) => ({ ...work, prints: prints.map((print) => ({ price: null, ...print })) }));
  let artistTotal = BigInt(total) * XLM;
  let next = null;
  let done = 0;
  const units = (price) => (typeof price === 'bigint' ? price : BigInt(price) * XLM);
  const workAt = (at) => {
    const { title, design, price, copies, prints } = works[at];
    return record({ number: u32(at + 1), title: text(title), design: u32(design), price: scI128(units(price)), copies: u32(copies), sold: u32(prints.length) });
  };
  const allPrints = () => works.flatMap(({ prints }, at) => prints.map((print, copy) => ({ ...print, number: (at + 1) * 100 + copy + 1 }))).reverse();
  const printOf = ({ number, holder, price }) => {
    const [work, copy] = [Math.floor(number / 100), number % 100];
    const { title, design, copies } = works[work - 1];
    return record({ number: u32(number), work: u32(work), copy: u32(copy), copies: u32(copies), title: text(title), design: u32(design), holder: scAddress(holder), price: scI128(price === null ? 0 : units(price)) });
  };
  const page = (items, before, most) => items.filter(({ number }) => before === 0 || number < before).slice(0, most);
  const kept = (number) => works[Math.floor(number / 100) - 1]?.prints[(number % 100) - 1];

  const answer = ({ name: call, args }, state) => {
    if (state.landed.length > done) {
      done = state.landed.length;
      next?.();
      next = null;
    }
    const [a, b, c, d] = args.map((arg) => scValToNative(arg));
    const later = (work) => {
      next = work;
      return xdr.ScVal.scvVoid();
    };
    switch (call) {
      case 'overview':
        return record({ artist: scAddress(artist), money_contract: scAddress(MONEY), gallery_name: text(name), artist_percent: u32(percent), work_count: u32(works.length), artist_total: scI128(artistTotal) });
      case 'works':
        return list(page(works.map((_, at) => ({ number: at + 1 })).reverse(), a, b).map(({ number }) => workAt(number - 1)));
      case 'prints_of':
        return list(page(allPrints().filter(({ holder }) => holder === a), b, c).map(printOf));
      case 'offers':
        return list(page(allPrints().filter(({ price }) => price !== null), a, b).map(printOf));
      case 'make_work':
        return later(() => works.push({ title: a, design: b, price: c, copies: d, prints: [] }));
      case 'buy_new':
        if (works[b - 1].prints.length === works[b - 1].copies) return { refused: 907 };
        return later(() => works[b - 1].prints.push({ holder: a, price: null }));
      case 'offer':
        return later(() => Object.assign(kept(b), { price: c }));
      case 'take_down':
        return later(() => Object.assign(kept(b), { price: null }));
      case 'give':
        return later(() => Object.assign(kept(c), { holder: b, price: null }));
      case 'buy': {
        const print = kept(b);
        if (print.price === null) return { refused: 911 };
        if (print.holder !== c || units(print.price) !== d) return { refused: 912 };
        return later(() => {
          artistTotal += (d * BigInt(percent)) / BigInt(100);
          Object.assign(print, { holder: a, price: null });
        });
      }
      default:
        throw new Error(`no answer written for ${call}`);
    }
  };
  return { answer, works };
}
