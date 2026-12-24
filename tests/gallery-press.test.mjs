/**
 * The gallery's working part, pressed as a person presses it, on a stand-in
 * network with a stand-in gallery that really keeps what is done: every change
 * goes through once however slow the network is, the page shows the new gallery
 * after it, and a button that would always be refused rests or is not there.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scValToNative } from '@stellar/stellar-sdk';

import { XLM, standInGallery, times } from './fixtures/press/answers.mjs';
import { browser, leaveAll, openPage, standInNetwork } from './fixtures/press/page.mjs';
import { connected, goesThroughOnce, words } from './fixtures/press/twice.mjs';
import { BENEFICIARY, CONTRACT_ID, FRIEND, WALLET, invocationOf, readBack, simulationError } from './fixtures/stellar/fake-network.mjs';

const { createElement } = await import('react');
const { t } = await import('../lib/i18n/index.js');
const { GalleryArea } = await import('../app/gallery-area.tsx');

const ME = WALLET.publicKey();
const ADA = FRIEND.publicKey();
const ARTIST = BENEFICIARY.publicKey();
const area = () => createElement(GalleryArea, { contractId: CONTRACT_ID, locale: 'en' });
const say = (key, params) => t(key, 'en', params);
const buyFor = (price) => say('print.buy', { price: `${price} test XLM` });
const said = (page, key, params) => page.text().includes(say(key, params));

/** Two works: seven copies of the first are sold, and Ada offers three of them; the wallet holds two of the second. */
const usual = () => ({
  artist: ARTIST,
  works: [
    { title: 'Low tide', design: 12, price: 25, copies: 20, prints: [...[40, 41, 42].map((price) => ({ holder: ADA, price })), ...Array(4).fill({ holder: ADA })] },
    { title: 'Night city', design: 5, price: 30, copies: 6, prints: [{ holder: ME }, { holder: ME }] },
  ],
});

/** Each network gets a gallery of its own. */
function galleries(start = usual) {
  const kept = new WeakMap();
  const galleryOf = (state) => {
    if (!kept.has(state)) kept.set(state, standInGallery(start()));
    return kept.get(state);
  };
  return { galleryOf, answer: (call, state) => galleryOf(state).answer(call, state) };
}

async function withPage(start, check, { holds, ready = 'print.sellAgain', answer: other, open = (tabs) => connected(tabs, area, ready) } = {}) {
  const { answer, galleryOf } = galleries(start);
  const network = standInNetwork(other ?? answer, holds);
  try {
    const page = await open(browser());
    await check(page, network.state, galleryOf(network.state));
    page.leave();
  } finally {
    leaveAll();
    network.restore();
  }
}

/** The one call a change made, as plain values. */
const callOf = (change) => {
  const { name, args } = invocationOf(change);
  return [name, ...args.map(scValToNative)];
};

/** Opens a print's form when it is not open yet, fills it in and sends it. */
const send = (opener, action, value) => (page) => {
  if (page.button(words(action)) === undefined && !page.press(words(opener))) return false;
  if (page.button(words(action)).disabled) return false;
  page.type(words(action), value);
  return page.press(words(action));
};

goesThroughOnce({
  what: 'a new print',
  call: 'buy_new',
  answer: galleries().answer,
  holds: (state) => 10_000 - 25 * times(state, 'buy_new'),
  left: '9,975 test XLM',
  element: area,
  ready: 'print.sellAgain',
  start: (page) => page.press(buyFor(25)),
  // One more copy for the same price.
  stays: true,
});

goesThroughOnce({
  what: 'a print sold again',
  call: 'buy',
  answer: galleries().answer,
  holds: (state) => 10_000 - 42 * times(state, 'buy'),
  left: '9,958 test XLM',
  element: area,
  ready: 'print.sellAgain',
  // Each print is sold once: the first one still for sale.
  start: (page) => page.press([42, 41, 40].map(buyFor).find((each) => page.button(each) !== undefined)),
});

goesThroughOnce({
  what: 'a gift',
  call: 'give',
  answer: galleries().answer,
  left: '10,000 test XLM',
  element: area,
  ready: 'print.sellAgain',
  start: send('print.give', 'print.giveAction', ADA),
});

goesThroughOnce({
  what: 'an offer',
  call: 'offer',
  answer: galleries().answer,
  left: '10,000 test XLM',
  element: area,
  ready: 'print.sellAgain',
  start: send('print.sellAgain', 'print.offerAction', '50'),
});

const makeOne = (page) => {
  if (page.button(words('print.makeAction')) === undefined && !page.press(words('print.make'))) return false;
  if (page.button(words('print.makeAction')).disabled) return false;
  page.type(words('print.makeAction'), 'Two moons', '12', '5');
  return page.press(words('print.makeAction'));
};
goesThroughOnce({
  what: 'a new work',
  call: 'make_work',
  answer: galleries(() => ({ ...usual(), artist: ME })).answer,
  left: '10,000 test XLM',
  element: area,
  ready: 'print.sellAgain',
  start: makeOne,
});

test('a work told late to hang is not hung twice, also when the wall cannot be read again', async () => {
  let cut = false;
  const wall = galleries(() => ({ artist: ME, works: [] }));
  const answer = (call, state) => {
    if (cut) throw new Error('no answer');
    return wall.answer(call, state);
  };
  const network = standInNetwork(answer);
  try {
    const page = await connected(browser(), area, 'print.makeAction');
    network.state.slow = true;
    makeOne(page);
    await page.until(() => page.lineButton() !== undefined, 'it may still go through');
    network.land();
    cut = true;
    page.lineButton().onClick();
    await page.until(() => said(page, 'wallet.confirmed'), 'it went through');
    await page.settle();
    cut = false;
    page.press(words('print.makeAction'));
    await page.settle();
    assert.equal(network.state.approvals, 1, 'the wallet is asked once');
    assert.deepEqual(network.state.landed, ['make_work']);
  } finally {
    leaveAll();
    network.restore();
  }
});

test('a new print is paid at its price, hangs in “My prints” at once, and one more copy is sold', async () => {
  await withPage(usual, async (page, state) => {
    assert.ok(said(page, 'print.sold', { sold: '7', copies: '20' }) && !said(page, 'print.copy', { copy: '8', copies: '20' }));
    page.press(buyFor(25));
    await page.settle();
    assert.deepEqual(callOf(state.changes[0]), ['buy_new', ME, 1]);
    for (const key of ['print.boughtNew', 'wallet.seeOnExplorer']) assert.ok(said(page, key), key);
    assert.ok(said(page, 'print.sold', { sold: '8', copies: '20' }) && said(page, 'print.copy', { copy: '8', copies: '20' }));
    page.press(words('print.close'));
    assert.ok(!said(page, 'print.boughtNew'));
  });
});

test('while a change may still go through, every other change rests, and what the page shows can still be read', async () => {
  await withPage(() => ({ ...usual(), artist: ME }), async (page, state) => {
    state.slow = true;
    page.press(buyFor(36));
    await page.until(() => said(page, 'error.stellarStillPending'), 'it may still go through');
    const changing = [buyFor('36.9'), words('print.make'), words('print.sellAgain'), words('print.give')];
    for (const each of changing) assert.equal(page.button(each).disabled, true, each);
    assert.equal(page.lineButton().disabled, false);
    assert.ok(page.text().includes('Night city'));
  });
});

test('a print sold again: the page names each part first, the call names that seller and that price, and the artist’s total grows', async () => {
  await withPage(usual, async (page, state) => {
    assert.ok(said(page, 'print.shareSplit', { artist: '4 test XLM', seller: '36 test XLM' }));
    assert.ok(said(page, 'print.againRule', { percent: '10' }) && !page.text().includes('came to'));
    page.press(buyFor(40));
    await page.settle();
    assert.deepEqual(callOf(state.changes[0]), ['buy', ME, 101, ADA, BigInt(40) * XLM]);
    assert.ok(said(page, 'print.boughtAgain', { artist: '4 test XLM' }) && said(page, 'print.againTotal', { amount: '4 test XLM' }));
    assert.equal(page.button(buyFor(40)), undefined, 'the print left the offers');
  });
});

test('an offer that changed meanwhile moves nothing, and the page shows the new price', async () => {
  await withPage(usual, async (page, state, gallery) => {
    gallery.works[0].prints[0].price = 45;
    page.press(buyFor(40));
    await page.settle();
    assert.ok(said(page, 'print.refusedOfferChanged') && page.button(buyFor(45)) !== undefined);
    gallery.works[0].prints[1].price = null;
    page.press(buyFor(41));
    await page.settle();
    assert.ok(said(page, 'print.refusedNotForSale') && page.button(buyFor(41)) === undefined);
    assert.equal(state.sent, 0);
  });
});

test('a seller whose wallet is closed cannot take a small payment: the page says why, and the print stays for sale', async () => {
  const gallery = standInGallery(usual());
  const answer = (call, state) => (call.name === 'buy' ? { refused: 14 } : gallery.answer(call, state));
  await withPage(usual, async (page, state) => {
    page.press(buyFor(40));
    await page.settle();
    assert.ok(said(page, 'print.refusedWalletNotOpen') && page.button(buyFor(40)).disabled === false);
    assert.equal(state.sent, 0);
  }, { answer });
});

test('a price that goes up while the wallet is open: the network turns the sent change down, and the page shows the new price', async () => {
  await withPage(usual, async (page, state, gallery) => {
    const { sign } = globalThis.standInVarial;
    globalThis.standInVarial.sign = async (change) => {
      const signed = await sign(change);
      gallery.works[0].prints[0].price = 45;
      Object.assign(state, { slow: true, answerAs: { status: 'FAILED', hash: readBack(signed.signedTxXdr).hash().toString('hex') } });
      return signed;
    };
    page.press(buyFor(40));
    await page.settle();
    assert.equal(state.sent, 1);
    assert.ok(said(page, 'error.stellarRejected') && page.button(buyFor(40)) === undefined);
    assert.equal(page.button(buyFor(45)).disabled, false, 'it ended, so nothing rests');
  });
});

test('the last copy sold to another a moment before: the page says so and shows the work as sold out', async () => {
  const oneLeft = () => ({ artist: ARTIST, works: [{ title: 'Low tide', design: 12, price: 25, copies: 2, prints: [{ holder: ME }] }] });
  await withPage(oneLeft, async (page, state, gallery) => {
    gallery.works[0].prints.push({ holder: ADA, price: null });
    page.press(buyFor(25));
    await page.settle();
    assert.ok(said(page, 'print.refusedSoldOut') && said(page, 'print.soldAll', { copies: '2' }) && page.button(buyFor(25)) === undefined);
    assert.equal(state.sent, 0);
  });
});

test('my print: a price shows its parts before it is set, then it can change, come down and be given', async () => {
  await withPage(usual, async (page, state) => {
    assert.equal(page.button(words('print.takeDown')), undefined);
    page.press(words('print.sellAgain'));
    page.press(words('print.offerAction'));
    assert.ok(said(page, 'wallet.amountEmpty'));
    page.type(words('print.offerAction'), '1000001');
    assert.ok(said(page, 'print.refusedPrice'));
    page.type(words('print.offerAction'), '80');
    assert.ok(said(page, 'print.shareSplitYou', { artist: '8 test XLM', seller: '72 test XLM' }));
    assert.equal(state.sent, 0);
    page.press(words('print.offerAction'));
    await page.settle();
    assert.ok(said(page, 'print.offered') && said(page, 'print.forSaleFor', { price: '80 test XLM' }) && said(page, 'print.sellerYou'));
    assert.equal(page.button(buyFor(80)), undefined, 'nobody buys their own print');
    assert.equal(page.button(words('print.offerAction')), undefined, 'the form closed');

    page.press(words('print.changePrice'));
    page.type(words('print.changeAction'), '90');
    page.press(words('print.changeAction'));
    await page.settle();
    assert.ok(said(page, 'print.forSaleFor', { price: '90 test XLM' }));

    page.press(words('print.takeDown'));
    await page.settle();
    assert.ok(said(page, 'print.takenDown') && !said(page, 'print.forSaleFor', { price: '90 test XLM' }));

    page.press(words('print.give'));
    assert.ok(said(page, 'print.giveNote') && !said(page, 'print.giveEndsOffer'));
    page.press(words('print.giveAction'));
    assert.ok(said(page, 'error.stellarInvalidAddress'));
    page.type(words('print.giveAction'), ` ${ME} `);
    assert.ok(said(page, 'print.refusedOwnWallet'));
    page.type(words('print.giveAction'), ` ${ADA} `);
    page.press(words('print.giveAction'));
    await page.settle();
    assert.ok(!said(page, 'print.copy', { copy: '2', copies: '6' }) && said(page, 'print.copy', { copy: '1', copies: '6' }), 'it left my prints');
    assert.deepEqual(state.changes.map(callOf), [
      ['offer', ME, 202, BigInt(80) * XLM],
      ['offer', ME, 202, BigInt(90) * XLM],
      ['take_down', ME, 202],
      ['give', ME, ADA, 202],
    ]);
  });
});

test('the artist hangs the design on show, buys no new print, and pays only the seller’s part to buy one back', async () => {
  await withPage(() => ({ ...usual(), artist: ME }), async (page, state) => {
    assert.ok(said(page, 'print.yourWork') && page.button(buyFor(25)) === undefined);
    assert.ok(said(page, 'print.shareArtistBuys', { seller: '36 test XLM' }) && page.button(buyFor(36)) !== undefined && page.button(buyFor(40)) === undefined);
    page.press(words('print.make'));
    page.press(words('print.makeAction'));
    for (const key of ['print.refusedTitle', 'wallet.amountEmpty']) assert.ok(said(page, key), key);
    page.press(words('print.designsNext'));
    page.press(say('print.designNumber', { number: '27' }));
    page.type(words('print.makeAction'), 'ş'.repeat(31), '12', '51');
    page.press(words('print.makeAction'));
    assert.ok(said(page, 'print.refusedTitle') && said(page, 'print.refusedCopies'), '31 letters of two bytes, and 51 copies');
    assert.equal(state.sent, 0);
    page.type(words('print.makeAction'), ' Two moons ', '12.5', '50');
    page.press(words('print.makeAction'));
    await page.settle();
    assert.deepEqual(callOf(state.changes[0]), ['make_work', 'Two moons', 27, BigInt(125_000_000), 50]);
    assert.ok(said(page, 'print.made') && page.text().includes('Two moons') && page.button(words('print.make')) !== undefined);
  });
});

test('an empty gallery: its artist starts with the designs, anybody else reads that nothing hangs here', async () => {
  const empty = (artist) => () => ({ artist, works: [] });
  await withPage(empty(ME), async (page) => assert.ok(said(page, 'print.wallNoneYou') && said(page, 'print.mineNoneArtist')), { ready: 'print.makeAction' });
  const quiet = { open: async (tabs) => {
    tabs.openTab();
    const page = openPage(area());
    await page.settle();
    return page;
  } };
  await withPage(empty(ARTIST), async (page) => {
    for (const key of ['print.wallNone', 'print.againNone', 'print.mineConnect']) assert.ok(said(page, key), key);
    assert.ok(!said(page, 'print.mineNone') && page.button(words('print.makeAction')) === undefined, 'nobody is told they have none before a wallet is connected');
    assert.ok(!page.text().includes('came to'));
  }, quiet);
  await withPage(usual, async (page, state) => {
    assert.ok(page.button(buyFor(25)).disabled && page.button(buyFor(40)).disabled);
    assert.equal(page.text().split(say('print.connectToBuy')).length, 3, 'both walls with something to buy say what comes first');
    assert.equal(state.sent, 0);
  }, quiet);
});

test('a full gallery has no form for a new work', async () => {
  const full = () => ({ artist: ME, works: Array.from({ length: 40 }, (_, at) => ({ title: `Work ${at + 1}`, design: at, price: 5, copies: 2 })) });
  await withPage(full, async (page) => {
    assert.ok(said(page, 'print.full') && page.button(words('print.make')) === undefined);
    assert.ok(page.text().includes('Work 40') && page.text().includes('Work 21') && !page.text().includes('Work 20'));
    page.press(words('print.more'));
    await page.settle();
    assert.ok(page.text().includes('Work 20') && page.text().includes('Work 1') && !page.text().includes('Work 21'));
    assert.equal(page.button(words('print.more')), undefined, 'work 1 is the last');
    page.press(words('print.firstOnes'));
    await page.settle();
    assert.ok(page.text().includes('Work 40'));
  }, { ready: 'print.more' });
});

test('a wallet with too little test XLM: the dear print rests and says why, the cheaper one does not', async () => {
  await withPage(usual, async (page) => {
    assert.ok(page.button(buyFor(40)).disabled && !page.button(buyFor(25)).disabled && said(page, 'print.notEnough'));
  }, { holds: () => 40 });
  await withPage(usual, async (page) => {
    assert.ok(page.button(buyFor(25)).disabled && said(page, 'print.notEnough'), 'a new print too');
  }, { holds: () => 25 });
});

test('a cleared test network and one that does not answer are ordinary states', async () => {
  const open = async (tabs) => {
    tabs.openTab();
    const page = openPage(area());
    await page.settle();
    return page;
  };
  const down = standInNetwork(() => assert.fail('nothing is asked'));
  try {
    globalThis.fetch = async () => {
      throw new TypeError('no network');
    };
    const page = await open(browser());
    assert.ok(said(page, 'error.stellarUnreachable') && page.button(words('wallet.tryAgain')) !== undefined);
    // The network is back, but it was cleared.
    globalThis.fetch = async (input, init = {}) => {
      const asked = JSON.parse(String(init.body ?? (await input.text())));
      return Response.json({ jsonrpc: '2.0', id: asked.id, result: simulationError('Error(Storage, MissingValue)') });
    };
    page.press(words('wallet.tryAgain'));
    await page.settle();
    assert.ok(said(page, 'print.gone') && said(page, 'print.exampleBadge') && page.button(words('wallet.connect')) === undefined);
    page.leave();
  } finally {
    leaveAll();
    down.restore();
  }
});
