/** The pictures: the same number always gives the same one, neighbours differ, and every number there is can be drawn. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { DESIGN_MOST, FAMILIES, designOf } = await import('../lib/print-gallery/design.ts');
const { SHEET } = await import('../lib/print-gallery/drawing.ts');

const INKS = new Set(['paper', ...[1, 2, 3, 4, 5].flatMap((n) => [`ink${n}`, `tint${n}`])]);
const drawing = (number) => JSON.stringify(designOf(number).marks);
/** Small numbers one by one, then others across the whole range, and its last ones. */
const NUMBERS = [
  ...Array.from({ length: 1200 }, (_, n) => n),
  ...Array.from({ length: 600 }, (_, n) => (n * 7_158_279) % DESIGN_MOST),
  DESIGN_MOST - 3, DESIGN_MOST - 2, DESIGN_MOST - 1, DESIGN_MOST,
];

test('the same number gives the same picture', () => {
  for (const number of [0, 7, 703, DESIGN_MOST]) assert.equal(drawing(number), drawing(number));
});

test('turning on by one meets the four families', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((number) => designOf(number).family), [...FAMILIES, FAMILIES[0]]);
});

test('every picture is whole: known inks, real numbers, near the sheet, and small enough for a wall of forty', () => {
  const met = new Set();
  for (const number of NUMBERS) {
    const { composition, marks } = designOf(number);
    met.add(composition);
    assert.ok(marks[0].path.includes(`${SHEET.width} ${SHEET.height}`), 'the first mark covers the sheet');
    assert.ok(marks.length > 5 && marks.length <= 260, `${number} has ${marks.length} marks`);
    for (const { ink, path, width } of marks) {
      assert.ok(INKS.has(ink) && path.startsWith('M'), `${number} ${ink}`);
      assert.ok(width === undefined || (width > 0 && width < 60), `${number} ${width}`);
      for (const value of path.match(/-?[0-9.]+|NaN|Infinity|undefined/gu)) assert.ok(Math.abs(Number(value)) < 1200, `${number}: ${value}`);
    }
  }
  assert.equal(met.size, 13);
});

test('neighbours and most others differ: no picture hides behind another number', () => {
  const pictures = NUMBERS.slice(0, 1200).map(drawing);
  assert.ok(new Set(pictures).size > 1130, `${new Set(pictures).size} of 1200`);
  for (let n = 4; n < pictures.length; n += 1) assert.notEqual(pictures[n], pictures[n - 4]);
});
