/** Leaves: one great leaf, a branch, a fan, or a field of them. */

import { SHEET, at, box, circle, fill, line } from './drawing.ts';
import type { Choices, Ink, Inks, Mark, Point } from './drawing.ts';

const { width: W, height: H } = SHEET;

/** A leaf from its foot at (x, y), `long` in the direction of `angle`, `broad` at its widest. */
function leaf(x: number, y: number, angle: number, long: number, broad: number) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  /** `along` goes from foot (0) to tip (1), `side` from the rib (0) to an edge (1 or -1). */
  const on = (along: number, side: number): Point => [x + along * long * cos - side * broad * 0.5 * sin, y + along * long * sin + side * broad * 0.5 * cos];
  const half = (side: 1 | -1): string => `M${at(on(0, 0))}C${at(on(0.22, side * 1.3))} ${at(on(0.66, side * 1.35))} ${at(on(1, 0))}Z`;
  const veins = (count: number, side: 1 | -1): string => {
    let path = '';
    for (let i = 0; i < count; i += 1) {
      const from = 0.14 + (i / count) * 0.72;
      const reach = Math.sin(Math.PI * Math.min(1, from + 0.13)) ** 0.8 * 0.9;
      path += `M${at(on(from, 0))}Q${at(on(from + 0.08, side * reach * 0.6))} ${at(on(from + 0.15, side * reach))}`;
    }
    return path;
  };
  return { left: half(-1), right: half(1), rib: `M${at(on(0, 0))}L${at(on(0.97, 0))}`, veins };
}

export function greatLeaf(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const lean = choose.between(-0.42, 0.42);
  const angle = -Math.PI / 2 + lean;
  if (choose.yes(0.6)) marks.push(fill(inks.far, circle(W / 2 - lean * 130, choose.between(170, 290), choose.between(120, 165))));
  else marks.push(fill(inks.far, lean > 0 ? box(0, 0, W / 2, H) : box(W / 2, 0, W / 2, H)));
  const long = choose.between(390, 440);
  const [x, y] = [W / 2 - Math.sin(lean) * long * 0.5, H / 2 + Math.cos(lean) * long * 0.5];
  const broad = choose.between(170, 250);
  const great = leaf(x, y, angle, long, broad);
  const [one, other] = choose.pick([[inks.main, inks.key], [inks.key, inks.main], [inks.main, inks.second], [inks.key, inks.second]] as const);
  const count = choose.whole(6, 9);
  marks.push(fill(one, great.left), fill(other, great.right));
  marks.push(line(inks.ground, 5, great.veins(count, -1)), line(inks.ground, 5, great.veins(count, 1)));
  marks.push(line(inks.ground, 7, great.rib));
  return marks;
}

export function branch(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const bend = choose.pick([-1, 1]) * choose.between(50, 120);
  const foot: Point = [W / 2 - bend * 0.7, H + 10];
  const middle: Point = [W / 2 + bend, H * 0.52];
  const tip: Point = [W / 2 - bend * 0.25, 112];
  marks.push(fill(inks.far, circle(W / 2 + bend * 0.2, choose.between(180, 250), choose.between(110, 160))));
  const pairs = choose.whole(5, 7);
  const wide = choose.between(0.36, 0.52);
  const pairsOf: Ink[] = choose.pick([[inks.main, inks.key], [inks.key, inks.second], [inks.main, inks.second]]);
  const leaves: Mark[] = [];
  for (let i = 0; i <= pairs; i += 1) {
    const t = 0.14 + (i / pairs) * 0.86;
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
    const x = a * foot[0] + b * middle[0] + c * tip[0];
    const y = a * foot[1] + b * middle[1] + c * tip[1];
    const heading = Math.atan2(2 * (1 - t) * (middle[1] - foot[1]) + 2 * t * (tip[1] - middle[1]), 2 * (1 - t) * (middle[0] - foot[0]) + 2 * t * (tip[0] - middle[0]));
    const long = 150 - t * 70;
    const sides = i === pairs ? [0] : [-0.95 + t * 0.2, 0.95 - t * 0.2];
    sides.forEach((turn, side) => {
      const one = leaf(x, y, heading + turn, long, long * wide);
      const ink = pairsOf[(i + side) % 2];
      leaves.push(fill(ink, one.left), fill(ink, one.right), line(inks.ground, 3, one.veins(5, side === 0 ? 1 : -1)), line(inks.ground, 3.5, one.rib));
    });
  }
  marks.push(line(inks.key, 6, `M${at(foot)}Q${at(middle)} ${at(tip)}`), ...leaves);
  return marks;
}

export function fan(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const x = choose.pick([0.5, 0.12, 0.88]) * W;
  const y = H - choose.between(24, 90);
  const blades = choose.whole(7, 14);
  const open = x === W / 2 ? choose.between(1, 1.6) : choose.between(0.75, 1.05);
  const facing = -Math.PI / 2 + (x < W / 2 ? 0.55 : x > W / 2 ? -0.55 : 0);
  const long = choose.between(340, 430);
  const broad = (choose.between(1.15, 1.5) * open * long) / blades;
  if (choose.yes(0.65)) marks.push(fill(inks.far, circle(x, y, long * choose.between(0.5, 0.74))));
  else marks.push(fill(inks.far, circle(W - x * 0.8 - 40, choose.between(80, 110), choose.between(40, 58))));
  // The outer blades lie under the inner ones.
  const middle = (blades - 1) / 2;
  const order = Array.from({ length: blades }, (_, i) => i).sort((one, two) => Math.abs(two - middle) - Math.abs(one - middle));
  const pairs = choose.pick<readonly [Ink, Ink][]>([
    [[inks.main, inks.key], [inks.key, inks.second]],
    [[inks.main, inks.key], [inks.main, inks.key]],
    [[inks.key, inks.key], [inks.main, inks.second]],
    [[inks.main, inks.main], [inks.key, inks.key], [inks.second, inks.second]],
  ]);
  for (const i of order) {
    const away = Math.abs(i - middle) / middle;
    const blade = leaf(x, y, facing + (i / middle - 1) * open, long * (1 - away * 0.3), broad);
    const [one, other] = pairs[i % pairs.length];
    marks.push(fill(one, blade.left), fill(other, blade.right), line(inks.ground, 2.5, blade.rib));
  }
  marks.push(fill(inks.key, circle(x, y, 18)));
  return marks;
}

export function field(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const [columns, rows] = choose.pick([[4, 5], [4, 5], [2, 2]]);
  const [w, h] = [W / columns, H / rows];
  const turnOf = choose.pick([
    (column: number, row: number) => (column + row) % 4,
    (column: number, row: number) => (column % 2) + (row % 2) * 2,
    (column: number, row: number) => (column + row) % 2,
    (column: number) => (column % 2) * 1,
  ]);
  const grounds: Ink[] = choose.pick([[inks.ground, inks.far], [inks.ground, inks.ground], [inks.far, inks.ground]]);
  const odd = [choose.whole(0, columns - 1), choose.whole(0, rows - 1)];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const chosen = column === odd[0] && row === odd[1];
      const ground = chosen ? inks.second : grounds[(column + row) % 2];
      if (ground !== inks.ground) marks.push(fill(ground, box(column * w, row * h, w, h)));
      const turn = turnOf(column, row);
      const [fromX, fromY] = [[0.12, 0.9], [0.88, 0.9], [0.12, 0.1], [0.88, 0.1]][turn];
      const [x, y] = [(column + fromX) * w, (row + fromY) * h];
      const [dx, dy] = [(1 - 2 * fromX) * w, (1 - 2 * fromY) * h];
      const long = Math.hypot(dx, dy);
      const one = leaf(x, y, Math.atan2(dy, dx), long, long * 0.52);
      marks.push(fill(inks.main, one.left), fill(inks.key, one.right));
      marks.push(line(ground, w * 0.03, one.veins(5, -1)), line(ground, w * 0.03, one.veins(5, 1)), line(ground, w * 0.035, one.rib));
    }
  }
  return marks;
}
