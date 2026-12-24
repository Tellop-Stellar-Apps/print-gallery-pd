/**
 * The page as it is first drawn, in English and in Turkish, with nothing asked
 * of the network: the example before publishing, the page once there is a
 * record, the words of every picture, sum and refusal, and other people's
 * words as plain text.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BENEFICIARY, CONTRACT_ID, FRIEND, WALLET, captureConsole, installFakeNetwork } from './fixtures/stellar/fake-network.mjs';
import './fixtures/press/page.mjs';

const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const { t } = await import('../lib/i18n/index.js');
const { designOf } = await import('../lib/print-gallery/design.ts');
const { MONEY_NOT_ENOUGH, MONEY_WALLET_NOT_OPEN, PRINT_REFUSALS } = await import('../lib/stellar/prints.ts');
const { BeforePublishing } = await import('../app/before-publishing.tsx');
const { GalleryArea } = await import('../app/gallery-area.tsx');
const { moneyWords, refusalWords, shareWords, soldWords, tooDear } = await import('../app/gallery-words.ts');
const { default: Page } = await import('../app/page.tsx');
const { Picture, pictureWords } = await import('../app/picture.tsx');

const root = fileURLToPath(new URL('../', import.meta.url));
const wordsOf = (locale) => JSON.parse(readFileSync(`${root}lib/i18n/locales/${locale}.json`, 'utf8'));
const LOCALES = ['en', 'tr'];
const [ME, ADA, ARTIST] = [WALLET, FRIEND, BENEFICIARY].map((one) => one.publicKey());
const XLM = BigInt(10_000_000);
const plain = (html) => html.replaceAll(/<!--.*?-->/gu, '').replaceAll('&#x27;', "'");

/** Draws as the server does, and holds that nothing was asked or written to the console meanwhile. */
function drawn(element) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    return plain(renderToString(element));
  } finally {
    quiet.restore();
    network.restore();
    assert.deepEqual([network.requests, quiet.seen], [[], []]);
  }
}

test('before publishing: a wall of six works and one resale worked out, both marked as examples, with nothing to buy', () => {
  for (const locale of LOCALES) {
    const page = drawn(createElement(BeforePublishing, { locale }));
    for (const key of ['print.example1', 'print.example6', 'print.exampleResaleTitle', 'print.exampleOneStep', 'stellarValue.prints.artist', 'print.valuePercent', 'guide.title']) {
      assert.ok(page.includes(t(key, locale)), `${locale} ${key}`);
    }
    assert.equal(page.split(t('print.exampleBadge', locale)).length, 3);
    assert.equal(page.split('class="pg-picture"').length, 8);
    for (const amount of [4, 36, 40]) assert.ok(page.includes(moneyWords(BigInt(amount) * XLM, locale)), `${amount}`);
    assert.ok(!page.includes(t('print.buy', locale, { price: moneyWords(BigInt(25) * XLM, locale) })));
  }
});

test('the first page shows the example with no record, and the gallery once Tellop has written one', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'print-gallery-'));
  const here = process.cwd();
  try {
    process.chdir(folder);
    const before = drawn(await Page());
    for (const key of ['app.title', 'app.tagline', 'stellar.testNetwork', 'stellar.testMoneyApp', 'print.exampleBadge', 'print.limitSales', 'print.limitPicture', 'print.limitNetwork']) assert.ok(before.includes(t(key, 'en')), key);
    assert.ok(before.includes('data-tellop-app-marker="ok"'));
    mkdirSync('stellar/contracts', { recursive: true });
    writeFileSync('stellar/contracts/prints.json', JSON.stringify({ contractId: CONTRACT_ID, publishedAt: '2026-12-01T09:00:00Z', wasmSha256: 'a'.repeat(64), checked: false }));
    const after = drawn(await Page());
    assert.ok(after.includes(t('wallet.introStart', 'en')) && after.includes(t('print.reading', 'en')) && !after.includes(t('print.exampleBadge', 'en')));
  } finally {
    process.chdir(here);
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a published page asks nothing while the server draws it', () => {
  assert.ok(drawn(createElement(GalleryArea, { contractId: CONTRACT_ID, locale: 'tr' })).includes(t('print.reading', 'tr')));
});

test('every kind of picture has its own description in both languages, and uses no colour of its own', () => {
  const met = new Map();
  for (let number = 0; met.size < 13 && number < 500; number += 1) {
    const { composition } = designOf(number);
    if (met.has(composition)) continue;
    met.set(composition, number);
    const picture = drawn(createElement(Picture, { design: number, locale: 'en' }));
    assert.ok(picture.includes(`aria-label="${pictureWords(composition, 'en')}"`) && picture.includes('role="img"'));
    assert.ok(!/style=|#[0-9a-f]{3,6}|rgb/iu.test(picture.replace(/aria-label="[^"]*"/u, '')), composition);
  }
  for (const locale of LOCALES) assert.equal(new Set([...met.keys()].map((composition) => pictureWords(composition, locale))).size, 13, locale);
});

test('every ink has its colour in the look, from the page’s tokens', () => {
  const look = readFileSync(`${root}app/gallery-look.css`, 'utf8');
  const inks = new Set(Array.from({ length: 400 }, (_, number) => designOf(number).marks).flat().map(({ ink, width }) => `${width === undefined ? 'fill' : 'line'}="${ink}"`));
  for (const ink of inks) assert.ok(look.includes(`[data-${ink}]`), ink);
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu.test(look), 'no colour of its own');
});

test('who gets what is told for the one who reads it', () => {
  const at = (percent) => ({ name: 'White Wall', artist: ARTIST, moneyContract: CONTRACT_ID, artistPercent: percent, workCount: 1, artistTotal: BigInt(0) });
  const say = (key, params) => t(key, 'en', params);
  const parts = { artist: '4 test XLM', seller: '36 test XLM' };
  const cases = [
    [40, 10, ADA, null, say('print.shareSplit', parts)],
    [40, 10, ADA, ME, say('print.shareSplit', parts)],
    [40, 10, ME, ME, say('print.shareSplitYou', parts)],
    [40, 10, ADA, ARTIST, say('print.shareArtistBuys', parts)],
    [40, 10, ARTIST, ME, say('print.shareArtistSells')],
    [40, 10, ARTIST, ARTIST, say('print.shareWholeYou')],
    [40, 0, ADA, ME, say('print.shareWhole')],
    [40, 0, ME, ME, say('print.shareWholeYou')],
  ];
  for (const [price, percent, seller, me, words] of cases) assert.equal(shareWords(BigInt(price) * XLM, at(percent), seller, me, 'en'), words);
  assert.equal(shareWords(BigInt(9), at(10), ADA, ME, 'en'), say('print.shareTooSmall'));
  assert.equal(shareWords(BigInt(75_000_000), at(10), ADA, ME, 'tr'), '0,75 test XLM sanatçıya, 6,75 test XLM satıcıya');
});

test('copies in words, one copy and a sold-out work too', () => {
  const said = (sold, copies) => soldWords({ sold, copies }, 'en');
  assert.deepEqual([said(0, 20), said(3, 20), said(20, 20), said(0, 1), said(1, 1)], ['20 copies, none sold yet', '3 of 20 sold', 'Sold out: all 20 copies have an owner', 'One copy, not sold yet', 'The one copy is sold']);
});

test('a print costs its price and the 1 test XLM that stays in the wallet', () => {
  const has = (testMoney) => ({ kind: 'connected', address: ME, testMoney });
  const price = BigInt(40) * XLM;
  assert.deepEqual([price + XLM - BigInt(1), price + XLM, BigInt(0), 'reading', 'unread'].map((money) => tooDear(has(money), price)), [true, false, true, false, false]);
  assert.equal(tooDear({ kind: 'missing' }, price), false);
});

test('every refusal of the contract and of the money has the app’s own words, and number 910 the right one of three', () => {
  const refused = (code, what = 'buy', locale = 'en') => refusalWords({ ok: false, reason: 'call-refused', code, hash: null }, what, locale);
  for (const locale of LOCALES) {
    const all = [...Object.values(PRINT_REFUSALS), MONEY_NOT_ENOUGH, MONEY_WALLET_NOT_OPEN].map((code) => refused(code, 'buy', locale));
    assert.equal(new Set(all).size, 13, locale);
    assert.ok(all.every((words) => typeof words === 'string' && !words.startsWith('print.')));
  }
  assert.deepEqual(['buy', 'buyNew', 'give'].map((what) => refused(910, what)), ['print.refusedAlreadyYours', 'print.refusedArtist', 'print.refusedOwnWallet'].map((key) => t(key, 'en')));
  assert.equal(refused(77), undefined);
  assert.equal(refusalWords({ ok: false, reason: 'declined', hash: null }, 'buy', 'en'), undefined);
});

test('the app’s words are the same set in both languages, each filled in with the same parts', () => {
  const own = (words) => Object.entries(words).filter(([key]) => key.startsWith('print.'));
  const [en, tr] = [wordsOf('en'), wordsOf('tr')];
  assert.deepEqual(own(en).map(([key]) => key).sort(), own(tr).map(([key]) => key).sort());
  const parts = (sentence) => (sentence.match(/\{[a-z]+\}/gu) ?? []).sort().join();
  for (const [key, sentence] of own(en)) assert.equal(parts(tr[key]), parts(sentence), key);
});

test('the words for each value fit where Tellop shows them: one line of at most 160 characters', () => {
  for (const locale of LOCALES) {
    const values = Object.entries(wordsOf(locale)).filter(([key]) => key.startsWith('stellarValue.prints.'));
    assert.equal(values.length, 3, locale);
    for (const [key, words] of values) assert.ok(words.length <= 160 && !words.includes('\n'), `${locale} ${key}: ${words.length}`);
  }
});
