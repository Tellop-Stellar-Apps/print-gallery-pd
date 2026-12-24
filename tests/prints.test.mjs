/**
 * The app's calls to its prints contract (`lib/stellar/prints.ts`), against the
 * kit's stand-in networks. Nothing reaches the network.
 *
 * Held here: each reading is one read-only call whose answer is checked part by
 * part; a purchase names the seller and the price that the page showed, and its
 * one approval covers both payments; a call that needs another wallet's
 * signature never reaches the wallet; refusals keep their numbers; a slow
 * network never takes a second payment.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Address, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';

import { XLM, list, record, text, times, u32 } from './fixtures/press/answers.mjs';
import { browser, standInNetwork } from './fixtures/press/page.mjs';
import {
  BENEFICIARY,
  CONTRACT_ID,
  ENDPOINTS,
  FRIEND,
  WALLET,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  readBack,
  scAddress,
  scBool,
  scI128,
  simulationError,
  simulationSuccess,
  sourceAccountSignatureEntry,
} from './fixtures/stellar/fake-network.mjs';

const {
  ARTIST_PERCENT_MOST,
  COPIES_MOST,
  LISTED_MOST,
  MONEY_NOT_ENOUGH,
  PRICE_MOST,
  PRINT_REFUSALS,
  TITLE_MOST_BYTES,
  WORKS_MOST,
  buyNew,
  buyPrint,
  givePrint,
  makeWork,
  offerPrint,
  priceFits,
  readOffers,
  readOverview,
  readPrint,
  readPrintsOf,
  readWorks,
  resaleShares,
  takeDownPrint,
  titleFits,
} = await import('../lib/stellar/prints.ts');

const ME = WALLET.publicKey();
const ADA = FRIEND.publicKey();
const ARTIST = BENEFICIARY.publicKey();
const MONEY = StrKey.encodeContract(Buffer.alloc(32, 5));
const PRICE = BigInt(40) * XLM;

const overviewAnswer = (changed = {}) =>
  record({
    artist: scAddress(ARTIST),
    money_contract: scAddress(MONEY),
    gallery_name: text('White Wall'),
    artist_percent: u32(10),
    work_count: u32(3),
    artist_total: scI128(BigInt(4) * XLM),
    ...changed,
  });

const workAnswer = (changed = {}) =>
  record({ number: u32(7), title: text('Low tide'), design: u32(12), price: scI128(PRICE), copies: u32(20), sold: u32(3), ...changed });

/** Copy 3 of work 7, which Ada offers for 40 test XLM. */
const printAnswer = (changed = {}) =>
  record({
    number: u32(703),
    work: u32(7),
    copy: u32(3),
    copies: u32(20),
    title: text('Low tide'),
    design: u32(12),
    holder: scAddress(ADA),
    price: scI128(PRICE),
    ...changed,
  });
const PRINT = { number: 703, work: 7, copy: 3, copies: 20, title: 'Low tide', design: 12, holder: ADA, price: PRICE };
const copyOf = (copy, changed = {}) => printAnswer({ number: u32(700 + copy), copy: u32(copy), ...changed });

/** Runs `check` on a network that answers every trial run by `answer(call)`, and gives the calls it was asked. */
async function onNetwork(answer, check) {
  const network = installFakeNetwork();
  const asked = [];
  network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(WALLET));
  network.rpc('simulateTransaction', ({ transaction }) => {
    const call = invocationOf(readBack(transaction));
    asked.push({ name: call.name, args: call.args.map(scValToNative) });
    const value = answer(call);
    return value instanceof xdr.ScVal ? simulationSuccess(value) : value;
  });
  try {
    await check(network);
  } finally {
    network.restore();
  }
  assert.deepEqual(network.unexpected, []);
  return asked;
}

const UNEXPECTED = { ok: false, reason: 'unexpected-answer' };
const INVALID = { ok: false, reason: 'invalid-value' };

/** `read` answers `unexpected-answer` for each of these answers. */
async function refusesEach(read, answers) {
  for (const [what, answer] of answers) {
    await onNetwork(() => answer, async () => assert.deepEqual(await read(), UNEXPECTED, what));
  }
}

/** Each wrong part in turn, in an answer that is right otherwise. */
const eachWrong = (answer, wrong) =>
  Object.entries(wrong).flatMap(([name, values]) => values.map((value, at) => [`${name} ${at}`, answer({ [name]: value })]));

test('the contract and this file agree on every limit and every refusal number', () => {
  const source = readFileSync(new URL('../contracts/prints/src/lib.rs', import.meta.url), 'utf8');
  const limit = (name) => Number(new RegExp(`const ${name}: u32 = (\\d+);`, 'u').exec(source)[1]);
  assert.deepEqual(
    ['MOST_ARTIST_PERCENT', 'MOST_COPIES', 'MOST_WORKS', 'MOST_TITLE_BYTES', 'MOST_LISTED'].map(limit),
    [ARTIST_PERCENT_MOST, COPIES_MOST, WORKS_MOST, TITLE_MOST_BYTES, LISTED_MOST],
  );
  const highest = /const HIGHEST_PRICE: i128 = ([\d_]+) \* ([\d_]+);/u.exec(source).slice(1);
  assert.equal(highest.map((part) => BigInt(part.replaceAll('_', ''))).reduce((a, b) => a * b), PRICE_MOST);
  const refusals = [...source.matchAll(/^ {4}([A-Z]\w+) = (9\d\d),$/gmu)].map(([, name, number]) => [name[0].toLowerCase() + name.slice(1), Number(number)]);
  assert.equal(refusals.length, 13);
  assert.deepEqual(Object.fromEntries(refusals.filter(([, number]) => number >= 902)), { ...PRINT_REFUSALS });
});

/* ---- Readings ---- */

test('the overview is one reading, in the page’s own names', async () => {
  const asked = await onNetwork(() => overviewAnswer(), async () => {
    assert.deepEqual(await readOverview(CONTRACT_ID, ENDPOINTS), {
      ok: true,
      overview: { name: 'White Wall', artist: ARTIST, moneyContract: MONEY, artistPercent: 10, workCount: 3, artistTotal: BigInt(4) * XLM },
    });
  });
  assert.deepEqual(asked, [{ name: 'overview', args: [] }]);
});

test('an overview with any wrong part is an unexpected answer', async () => {
  const wrong = {
    gallery_name: [text(''), text('x'.repeat(41)), u32(1)],
    artist: [text('a wallet')],
    money_contract: [scAddress(ARTIST)],
    artist_percent: [u32(ARTIST_PERCENT_MOST + 1), scI128(10)],
    work_count: [u32(WORKS_MOST + 1), scBool(true)],
    artist_total: [scI128(-1), u32(0)],
  };
  await refusesEach(() => readOverview(CONTRACT_ID, ENDPOINTS), [['nothing', xdr.ScVal.scvVoid()], ...eachWrong(overviewAnswer, wrong)]);
  for (const edge of [{ artist_percent: u32(0) }, { artist_percent: u32(ARTIST_PERCENT_MOST) }, { work_count: u32(0), artist_total: scI128(0) }]) {
    await onNetwork(() => overviewAnswer(edge), async () => assert.equal((await readOverview(CONTRACT_ID, ENDPOINTS)).ok, true));
  }
});

test('works come newest first, each with its price and what is left', async () => {
  const asked = await onNetwork(() => list([workAnswer(), workAnswer({ number: u32(2), sold: u32(20) })]), async () => {
    const reading = await readWorks(CONTRACT_ID, 9, ENDPOINTS);
    assert.deepEqual(reading.works[0], { number: 7, title: 'Low tide', design: 12, price: PRICE, copies: 20, sold: 3 });
    assert.deepEqual(reading.works.map(({ number, sold }) => [number, sold]), [[7, 3], [2, 20]]);
  });
  assert.deepEqual(asked, [{ name: 'works', args: [9, LISTED_MOST] }]);
  const wrong = {
    number: [u32(0), u32(WORKS_MOST + 1)],
    title: [text(''), text('x'.repeat(TITLE_MOST_BYTES + 1))],
    design: [scI128(1)],
    price: [scI128(0), scI128(-1), scI128(PRICE_MOST + BigInt(1)), u32(5)],
    copies: [u32(0), u32(COPIES_MOST + 1)],
    sold: [u32(21)],
  };
  await refusesEach(() => readWorks(CONTRACT_ID, 0, ENDPOINTS), eachWrong(workAnswer, wrong).map(([what, work]) => [what, list([work])]));
});

test('one print is one reading, and a number nobody bought has none', async () => {
  const asked = await onNetwork(() => printAnswer(), async () => {
    assert.deepEqual(await readPrint(CONTRACT_ID, 703, ENDPOINTS), { ok: true, print: PRINT });
  });
  assert.deepEqual(asked, [{ name: 'print', args: [703] }]);
  await onNetwork(() => printAnswer({ price: scI128(0) }), async () => {
    assert.equal((await readPrint(CONTRACT_ID, 703, ENDPOINTS)).print.price, null, 'a price of 0 means it is not for sale');
  });
  await onNetwork(() => xdr.ScVal.scvVoid(), async () => assert.deepEqual(await readPrint(CONTRACT_ID, 1, ENDPOINTS), { ok: true, print: null }));
  await refusesEach(() => readPrint(CONTRACT_ID, 702, ENDPOINTS), [['another print', printAnswer()]]);
  assert.deepEqual(await readPrint(CONTRACT_ID, -1, ENDPOINTS), INVALID);
});

test('a print with any wrong part is an unexpected answer', async () => {
  const wrong = {
    number: [u32(702), u32(803)],
    work: [u32(0), u32(6)],
    copy: [u32(0), u32(4)],
    copies: [u32(2), u32(COPIES_MOST + 1)],
    title: [text(''), u32(1)],
    design: [text('waves')],
    holder: [text('a wallet')],
    price: [scI128(-1), scI128(PRICE_MOST + BigInt(1)), u32(5)],
  };
  await refusesEach(() => readPrint(CONTRACT_ID, 703, ENDPOINTS), [['a list', list([])], ...eachWrong(printAnswer, wrong)]);
});

test('a wallet’s prints and the offers come in pages, from the highest number', async () => {
  const mine = await onNetwork(() => list([copyOf(9, { price: scI128(0) }), copyOf(4)]), async () => {
    const reading = await readPrintsOf(CONTRACT_ID, ADA, 710, ENDPOINTS);
    assert.deepEqual(reading.prints.map(({ number, price }) => [number, price]), [[709, null], [704, PRICE]]);
  });
  assert.deepEqual(mine, [{ name: 'prints_of', args: [ADA, 710, LISTED_MOST] }]);
  const offers = await onNetwork(() => list([copyOf(9), copyOf(4)]), async () => {
    assert.equal((await readOffers(CONTRACT_ID, undefined, ENDPOINTS)).prints.length, 2);
  });
  assert.deepEqual(offers, [{ name: 'offers', args: [0, LISTED_MOST] }]);

  await refusesEach(() => readPrintsOf(CONTRACT_ID, ADA, 0, ENDPOINTS), [['another wallet’s print', list([copyOf(4, { holder: scAddress(ME) })])]]);
  await refusesEach(() => readOffers(CONTRACT_ID, 0, ENDPOINTS), [['a print that is not for sale', list([copyOf(4, { price: scI128(0) })])]]);
  assert.deepEqual(await readPrintsOf(CONTRACT_ID, 'nobody', 0, ENDPOINTS), { ok: false, reason: 'invalid-address' });
});

test('every list is checked for its length and its order', async () => {
  const copies = Array.from({ length: LISTED_MOST + 1 }, (_, at) => copyOf(LISTED_MOST + 1 - at, { copies: u32(50) }));
  const lists = [
    ['works', (before) => readWorks(CONTRACT_ID, before, ENDPOINTS), (number) => workAnswer({ number: u32(number) }), 10],
    ['prints_of', (before) => readPrintsOf(CONTRACT_ID, ADA, before, ENDPOINTS), copyOf, 710],
    ['offers', (before) => readOffers(CONTRACT_ID, before, ENDPOINTS), copyOf, 710],
  ];
  for (const [name, read, item, before] of lists) {
    await onNetwork(() => list([]), async () => assert.equal((await read(before)).ok, true, name));
    await refusesEach(() => read(before), [
      [`${name}: the number asked for itself`, list([item(10)])],
      [`${name}: the same number twice`, list([item(9), item(9)])],
      [`${name}: lowest first`, list([item(4), item(9)])],
      [`${name}: not a list`, item(9)],
      [`${name}: not one of them`, list([u32(1)])],
    ]);
    for (const wrong of [-1, 1.5, 4_294_967_296, '3']) assert.deepEqual(await read(wrong), INVALID, name);
  }
  await onNetwork(() => list(copies.slice(1)), async () => assert.equal((await readOffers(CONTRACT_ID, 0, ENDPOINTS)).prints.length, LISTED_MOST));
  await refusesEach(() => readOffers(CONTRACT_ID, 0, ENDPOINTS), [['too many', list(copies)]]);
});

/* ---- Plain sums ---- */

test('a resale is shared as the contract shares it', () => {
  const gallery = { artist: ARTIST, artistPercent: 10 };
  const shares = (price, percent, seller = ADA, buyer = undefined) => {
    const { toArtist, toSeller } = resaleShares(BigInt(price), { ...gallery, artistPercent: percent }, seller, buyer);
    return [Number(toArtist), Number(toSeller)];
  };
  assert.deepEqual(shares(40, 10), [4, 36]);
  // Rounded down: the same edges as the contract's own test.
  for (const [percent, price, part] of [[0, 1, 0], [1, 99, 0], [1, 100, 1], [10, 9, 0], [10, 19, 1], [25, 3, 0], [25, 4, 1], [25, 7, 1]]) {
    assert.deepEqual(shares(price, percent), [part, price - part], `${percent}% of ${price}`);
  }
  assert.deepEqual(shares(40, 10, ARTIST), [0, 40], 'the artist sells');
  assert.deepEqual(shares(40, 10, ADA, ARTIST), [0, 36], 'the artist buys back');
  assert.deepEqual(shares(40, 10, ADA, ME), [4, 36]);
});

test('a title is counted in bytes, and a price has two ends', () => {
  assert.deepEqual(['', 'a', 'x'.repeat(60), 'x'.repeat(61), 'ş'.repeat(30), 'ş'.repeat(31)].map(titleFits), [false, true, true, false, true, false]);
  assert.deepEqual([BigInt(-1), BigInt(0), BigInt(1), PRICE_MOST, PRICE_MOST + BigInt(1)].map(priceFits), [false, false, true, true, false]);
});

/* ---- Changes ---- */

const WORK = { title: 'Gelgit ağı', design: 12, price: PRICE, copies: 20 };
const CHANGES = [
  ['make_work', (...rest) => makeWork(CONTRACT_ID, ME, WORK, ...rest), ['Gelgit ağı', 12, PRICE, 20]],
  ['buy_new', (...rest) => buyNew(CONTRACT_ID, ME, 7, ...rest), [ME, 7]],
  ['offer', (...rest) => offerPrint(CONTRACT_ID, ME, 703, PRICE, ...rest), [ME, 703, PRICE]],
  ['take_down', (...rest) => takeDownPrint(CONTRACT_ID, ME, 703, ...rest), [ME, 703]],
  ['buy', (...rest) => buyPrint(CONTRACT_ID, ME, PRINT, ...rest), [ME, 703, ADA, PRICE]],
  ['give', (...rest) => givePrint(CONTRACT_ID, ME, ADA, 703, ...rest), [ME, ADA, 703]],
];

/** The connected wallet on the stand-in network of the press tests; `calls` are the trial runs' calls in order. */
async function inBrowser(check) {
  const calls = [];
  const network = standInNetwork(({ name, args }) => {
    calls.push({ name, args: args.map(scValToNative) });
    return xdr.ScVal.scvVoid();
  });
  try {
    browser().openTab();
    await check(network, calls);
  } finally {
    network.restore();
  }
}

for (const [name, change, args] of CHANGES) {
  test(`${name}: one call with one approval, and on a slow network a second press sends no second one`, async () => {
    await inBrowser(async ({ state }, calls) => {
      const stages = [];
      const end = await change((stage) => stages.push(stage));
      assert.equal(end.ok, true);
      assert.deepEqual(calls, [{ name, args }]);
      assert.deepEqual([...new Set(stages)], ['preparing', 'approving', 'sending']);
      assert.equal(state.approvals, 1);
    });
    await inBrowser(async (network) => {
      network.state.slow = true;
      const first = await change();
      const second = await change();
      assert.deepEqual([first.reason, second.reason], ['still-pending', 'another-change']);
      assert.equal(second.hash, first.hash);
      network.land();
      assert.equal(times(network.state, name), 1);
      assert.equal(network.state.approvals, 1);
    });
  });
}

test('what the contract would refuse for its size is refused before the network is asked', async () => {
  const over = PRICE_MOST + BigInt(1);
  const zero = BigInt(0);
  const nothing = { ...INVALID, hash: null };
  await inBrowser(async ({ state }, calls) => {
    for (const wrong of [{ title: '' }, { title: 'ş'.repeat(31) }, { design: -1 }, { design: 1.5 }, { price: zero }, { price: over }, { copies: 0 }, { copies: 51 }]) {
      assert.deepEqual(await makeWork(CONTRACT_ID, ME, { ...WORK, ...wrong }), nothing);
    }
    for (const price of [zero, over]) assert.deepEqual(await offerPrint(CONTRACT_ID, ME, 703, price), nothing);
    assert.deepEqual(await buyPrint(CONTRACT_ID, ME, { ...PRINT, price: null }), nothing);
    assert.deepEqual(await buyNew(CONTRACT_ID, ME, 1.5), nothing);
    assert.deepEqual(await takeDownPrint(CONTRACT_ID, ME, -1), nothing);
    // A gift to a contract would leave the print with nobody.
    for (const to of ['nobody', CONTRACT_ID]) {
      assert.deepEqual(await givePrint(CONTRACT_ID, ME, to, 703), { ok: false, reason: 'invalid-address', hash: null });
    }
    assert.deepEqual(calls, []);
    assert.equal(state.approvals, 0);
  });
});

test('a refusal keeps its number, the contract’s own or the money’s', async () => {
  for (const [name, change] of CHANGES) {
    for (const code of [...Object.values(PRINT_REFUSALS), MONEY_NOT_ENOUGH]) {
      await onNetwork(
        () => simulationError(`Error(Contract, #${code})`),
        async () => assert.deepEqual(await change(undefined, ENDPOINTS), { ok: false, reason: 'call-refused', code, hash: null }, `${name} ${code}`),
      );
    }
  }
});

/** What the network says a `buy` needs agreed to: the call, and inside it the two payments. */
function buyAgreement(args) {
  const { toArtist, toSeller } = resaleShares(PRICE, { artist: ARTIST, artistPercent: 10 }, ADA);
  const pays = [[ARTIST, toArtist], [ADA, toSeller]].map(([to, sum]) =>
    sourceAccountSignatureEntry(MONEY, 'transfer', [scAddress(ME), scAddress(to), scI128(sum)]).rootInvocation(),
  );
  const entry = sourceAccountSignatureEntry(CONTRACT_ID, 'buy', args);
  entry.rootInvocation().subInvocations(pays);
  return entry;
}

test('one approval covers both payments: a sale whose buyer agrees to all goes to the wallet, and another’s does not', async () => {
  const stagesOf = async (agreement) => {
    const stages = [];
    let end;
    await onNetwork(
      ({ args }) => simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: [agreement(args)] }),
      async () => {
        end = await buyPrint(CONTRACT_ID, ME, PRINT, (stage) => stages.push(stage), ENDPOINTS);
      },
    );
    return [end.reason, stages.at(-1)];
  };
  const before = globalThis.window;
  delete globalThis.window;
  // With no wallet in this browser, the approval is the step that ends it: everything before it was in order.
  assert.deepEqual(await stagesOf(buyAgreement), ['wallet-missing', 'approving']);
  const byAnother = (args) => {
    const entry = buyAgreement(args);
    const who = new xdr.SorobanAddressCredentials({
      address: new Address(ADA).toScAddress(),
      nonce: new xdr.Int64(7),
      signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVoid(),
    });
    entry.credentials(xdr.SorobanCredentials.sorobanCredentialsAddress(who));
    return entry;
  };
  assert.deepEqual(await stagesOf(byAnother), ['needs-another-signature', 'preparing']);
  globalThis.window = before;
});
