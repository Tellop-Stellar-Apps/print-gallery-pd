/** City: a skyline over water, a town of gables up a hill, or blocks seen from above. */

import { SHEET, at, box, circle, fill, line, shape } from './drawing.ts';
import type { Choices, Ink, Inks, Mark, Point } from './drawing.ts';

const { width: W, height: H } = SHEET;

/** Windows in even rows inside a wall. `kind` 0: squares, 1: tall ones, 2: long bands. */
function windows(x: number, y: number, width: number, height: number, kind: number): string {
  if (width < 20 || height < 24) return '';
  const [w, h, gapX, gapY] = [[7, 7, 7, 9], [5, 15, 7, 9], [width - 16, 5, 0, 8]][kind];
  const columns = kind === 2 ? 1 : Math.floor((width - 10 + gapX) / (w + gapX));
  const rows = Math.floor((height - 14 + gapY) / (h + gapY));
  const left = x + (width - columns * w - (columns - 1) * gapX) / 2;
  let path = '';
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) path += box(left + column * (w + gapX), y + 10 + row * (h + gapY), w, h);
  return path;
}

/** A tower's outline from its roof down to `foot`. */
function tower(x: number, top: number, width: number, foot: number, roof: number): string {
  const middle = x + width / 2;
  const right = x + width;
  const outline: Point[] =
    roof === 1 ? [[x, top + width * 0.55], [middle, top], [right, top + width * 0.55]]
    : roof === 2 ? [[x, top + 26], [x + width * 0.22, top + 26], [x + width * 0.22, top], [right - width * 0.22, top], [right - width * 0.22, top + 26], [right, top + 26]]
    : roof === 3 ? [[x, top], [right, top + width * 0.5]]
    : [[x, top], [right, top]];
  return shape([...outline, [right, foot], [x, foot]]);
}

export function skyline(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const shore = choose.between(355, 410);
  const moon = choose.between(48, 92);
  marks.push(fill(inks.main, circle(choose.between(0.25, 0.75) * W, choose.between(110, 190), moon)));
  for (let x = -10; x < W; ) {
    const width = choose.whole(34, 62);
    marks.push(fill(inks.far, tower(x, shore - choose.between(130, 260), width, shore, choose.whole(0, 3))));
    x += width + choose.pick([0, 0, 8]);
  }
  const walls: Ink[] = [inks.key, inks.second, inks.key, inks.main];
  let i = choose.whole(0, 3);
  for (let x = choose.whole(-20, 0); x < W; i += 1) {
    const width = choose.whole(42, 84);
    const high = choose.between(60, 215);
    const roof = choose.pick([0, 0, 1, 2, 3]);
    const wall = walls[i % walls.length];
    marks.push(fill(wall, tower(x, shore - high, width, shore, roof)));
    const under = [0, width * 0.55, 26, width * 0.5][roof];
    const panes = windows(x, shore - high + under, width, high - under, choose.whole(0, 2));
    if (panes !== '') marks.push(fill(inks.ground, panes));
    if (roof === 2) marks.push(line(wall, 3, `M${at([x + width / 2, shore - high + 1])}L${at([x + width / 2, shore - high - 34])}`));
    x += width + choose.pick([0, 0, 6]);
  }
  marks.push(fill(inks.key, box(0, shore, W, 5)));
  // The water holds the city's lights in broken lines that grow longer towards us.
  for (let row = 0, y = shore + 18; y < H - 8; row += 1, y += 11 + row) {
    for (let k = 0; k < 4; k += 1) {
      const long = choose.between(24, 60 + row * 12);
      marks.push(fill(choose.pick([inks.main, inks.key, inks.second, inks.far]), box(choose.between(0, W - long), y, long, 4)));
    }
  }
  return marks;
}

export function hillTown(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  marks.push(fill(inks.main, circle(choose.pick([0.24, 0.5, 0.76]) * W, choose.between(70, 105), choose.between(38, 64))));
  const rows = choose.whole(5, 6);
  const bend = choose.pick([-1, 1]) * choose.between(24, 60);
  const walls: Ink[] = [inks.ground, inks.far, inks.main, inks.second, inks.ground, inks.key];
  for (let row = 0; row < rows; row += 1) {
    const size = 50 + row * 7;
    let house = choose.whole(0, 5);
    for (let x = -choose.between(8, size); x < W; house += 1) {
      const width = size * choose.between(0.72, 1.15);
      const hill = bend * Math.sin(((x + width / 2) / W) * Math.PI - Math.PI / 2);
      const wallTop = 175 + row * 60 + hill * (1 - row / rows) + choose.between(-9, 9);
      const roof = width * choose.between(0.42, 0.62);
      const wall = walls[house % walls.length];
      const top = wall === inks.key ? inks.main : house % 3 === 0 ? inks.second === wall ? inks.key : inks.second : inks.key;
      const glass = wall === inks.key || wall === inks.main || wall === inks.second ? inks.ground : inks.key;
      marks.push(fill(wall, box(x, wallTop, width, H - wallTop + 10)));
      marks.push(fill(top, shape([[x - 3, wallTop + 1], [x + width / 2, wallTop - roof], [x + width + 3, wallTop + 1]])));
      const pane = width * 0.17;
      marks.push(fill(glass, `${box(x + width * 0.22, wallTop + 13, pane, pane * 1.4)}${box(x + width * 0.61, wallTop + 13, pane, pane * 1.4)}`));
      x += width;
    }
  }
  return marks;
}

/** A few streets of towers seen from above, each with a lit side and a dark one, on a disc. */
export function blocks(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const side = choose.pick([2, 3, 3, 4]);
  const half = 176 / side;
  const rise = half * 0.58;
  const tallest = choose.between(130, 230);
  const crown: Point = [choose.between(0.25, 0.75) * side, choose.between(0.25, 0.75) * side];
  const foot = H * 0.63 - side * rise;
  marks.push(fill(inks.far, circle(W / 2, H * choose.between(0.42, 0.5), choose.between(150, 190))));
  const roofs: Ink[] = [inks.second, inks.ground, inks.second];
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const x = W / 2 + (column - row) * half;
      const y = foot + (column + row + 2) * rise;
      const away = Math.hypot(column + 0.5 - crown[0], row + 0.5 - crown[1]) / side;
      const high = Math.max(20, tallest * (1 - away) * choose.between(0.55, 1.2));
      const roof = choose.pick(roofs);
      const w = half * 0.86;
      const h = rise * 0.86;
      const top = y - high;
      marks.push(fill(inks.main, shape([[x - w, top - h], [x, top], [x, y], [x - w, y - h]])));
      marks.push(fill(inks.key, shape([[x, top], [x + w, top - h], [x + w, y - h], [x, y]])));
      marks.push(fill(roof, shape([[x - w, top - h], [x, top - h * 2], [x + w, top - h], [x, top]])));
      let floors = '';
      for (let down = 13; down < high - 8; down += 13) floors += `M${at([x - w * 0.84, top + down - h * 0.84])}L${at([x - w * 0.16, top + down - h * 0.16])}`;
      if (floors !== '') marks.push(line(inks.key, 3, floors));
      let lights = '';
      for (let across = 0.2; across < 0.9; across += 0.2) if (high > 34) lights += `M${at([x + w * across, top + 10 - h * across])}L${at([x + w * across, y - 9 - h * across])}`;
      if (lights !== '') marks.push(line(inks.main, 2.5, lights));
    }
  }
  return marks;
}
