/**
 * The picture of a work, drawn from its number: the same number always gives
 * the same picture, so the contract keeps only the number.
 *
 * The number's place in fours is its family (waves, city, leaves, orbits), so
 * turning on by one meets all four. Everything else comes from the number too:
 * the composition, the inks and every size. To add a composition, write a
 * function that answers marks, add it to its family here, and give it words in
 * `app/picture.tsx`.
 */

import { blocks, hillTown, skyline } from './city.ts';
import { SHEET, box, choicesFor, fill } from './drawing.ts';
import type { Choices, Inks, Mark } from './drawing.ts';
import { branch, fan, field, greatLeaf } from './leaves.ts';
import { cutCircles, greatPlanet, rings } from './orbits.ts';
import { ribbons, scales, swell } from './waves.ts';

type Draw = (choose: Choices, inks: Inks) => Mark[];

const COMPOSITIONS = {
  waves: { swell, ribbons, scales },
  city: { skyline, hillTown, blocks },
  leaves: { greatLeaf, branch, fan, field },
  orbits: { rings, cutCircles, greatPlanet },
} as const satisfies Record<string, Record<string, Draw>>;

export type Family = keyof typeof COMPOSITIONS;
export type Composition = { [F in Family]: keyof (typeof COMPOSITIONS)[F] }[Family];

export const FAMILIES = Object.freeze(Object.keys(COMPOSITIONS) as Family[]);
/** The contract keeps a design as a whole number from 0 to this. */
export const DESIGN_MOST = 4_294_967_295;

/** Sets of inks that look good together. Each print is made with one of them. */
const INK_SETS: readonly Inks[] = [
  { ground: 'paper', key: 'ink5', main: 'ink1', second: 'ink4', far: 'tint2' },
  { ground: 'paper', key: 'ink5', main: 'ink3', second: 'ink2', far: 'tint1' },
  { ground: 'tint2', key: 'ink5', main: 'ink1', second: 'ink3', far: 'paper' },
  { ground: 'tint4', key: 'ink5', main: 'ink1', second: 'paper', far: 'ink4' },
  { ground: 'tint1', key: 'ink5', main: 'ink3', second: 'ink1', far: 'paper' },
  { ground: 'ink5', key: 'paper', main: 'ink1', second: 'ink2', far: 'ink4' },
  { ground: 'ink5', key: 'tint2', main: 'ink2', second: 'ink3', far: 'tint4' },
  { ground: 'ink3', key: 'ink5', main: 'tint2', second: 'paper', far: 'tint3' },
  { ground: 'ink1', key: 'ink5', main: 'paper', second: 'tint2', far: 'tint1' },
  { ground: 'ink2', key: 'ink5', main: 'paper', second: 'ink1', far: 'tint2' },
];

export type Design = {
  readonly number: number;
  readonly family: Family;
  readonly composition: Composition;
  /** From the back to the front. The first one covers the sheet. */
  readonly marks: readonly Mark[];
};

export function designOf(number: number): Design {
  const choose = choicesFor(number);
  const family = FAMILIES[number % FAMILIES.length];
  const compositions = Object.entries(COMPOSITIONS[family]) as [Composition, Draw][];
  const [composition, draw] = choose.pick(compositions);
  const inks = choose.pick(INK_SETS);
  return { number, family, composition, marks: [fill(inks.ground, box(0, 0, SHEET.width, SHEET.height)), ...draw(choose, inks)] };
}
