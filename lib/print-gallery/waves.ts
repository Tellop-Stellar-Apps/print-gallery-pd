/** Waves: a swell under the sun, a sheet of ribbons, or rows of scales. */

import { SHEET, circle, curve, fill, line } from './drawing.ts';
import type { Choices, Ink, Inks, Mark, Point } from './drawing.ts';

const { width: W, height: H } = SHEET;

/** A line of water: its crests are sharper than its valleys, as at sea. */
function water(level: number, height: number, length: number, shift: number): Point[] {
  const points: Point[] = [];
  const turns = Math.ceil(W / length) + 2;
  const lean = Math.min(height * 0.8, length / 8);
  for (let step = -12; step <= turns * 12; step += 1) {
    const turn = (step / 12) * Math.PI * 2;
    points.push([(step / 12 - 1 + shift) * length + lean * Math.sin(turn), level + height * Math.cos(turn)]);
  }
  return points;
}

/** Everything below a line of water. */
const below = (points: readonly Point[]): string => `${curve(points)}L${W + 300} ${H + 40}L-300 ${H + 40}Z`;

export function swell(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const horizon = choose.between(170, 270);
  const sun = choose.between(52, 104);
  const sunX = choose.pick([0.3, 0.5, 0.68]) * W;
  marks.push(fill(inks.main, circle(sunX, horizon - sun * choose.between(0.15, 0.9), sun)));
  const count = choose.whole(4, 6);
  const bodies: Ink[] = choose.pick([
    [inks.far, inks.second, inks.key],
    [inks.key, inks.far, inks.second],
    [inks.second, inks.key, inks.far],
  ]);
  for (let i = 0; i < count; i += 1) {
    // Nearer waves are higher, longer and further apart.
    const near = i / (count - 1);
    const level = horizon + (H - 40 - horizon) * near ** 1.25;
    const height = 7 + 30 * near;
    const length = 105 + 175 * near;
    const shift = choose.between(0, 1);
    const body = bodies[i % bodies.length];
    marks.push(fill(body, below(water(level, height, length, shift))));
    const echo = body === inks.key ? inks.ground : inks.key;
    const gap = 7 + 7 * near;
    for (let k = 1; k <= 3; k += 1) marks.push(line(echo, 1.6 + near * 1.6, curve(water(level + gap * k, height * (1 - k * 0.12), length, shift))));
  }
  return marks;
}

/** Ribbons that lie still at one end of the sheet and rise and thicken towards the other. */
export function ribbons(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const upright = choose.yes(0.35);
  const [along, across] = upright ? [H, W] : [W, H];
  const count = choose.whole(9, 14) * 2;
  const sway = choose.between(30, 62);
  const length = along * choose.between(0.5, 1.05);
  const drift = choose.between(0.05, 0.16) * (choose.yes(0.5) ? 1 : -1);
  const turned = choose.between(0, 6);
  const accents = choose.pick([[4, 12, 20], [6, 8], [10, 18], [2, 4, 6, 8]]);
  for (let i = 0; i <= count; i += 1) {
    const near = i / count;
    const level = across * (0.04 + 1.1 * near ** 1.45);
    const points: Point[] = [];
    for (let x = -40; x <= along + 40; x += along / 16) {
      const y = level + sway * near ** 1.3 * Math.sin((x / length) * Math.PI * 2 + turned + i * drift);
      points.push(upright ? [y, x] : [x, y]);
    }
    const accent = accents.indexOf(i);
    const ink = i % 2 === 1 ? inks.ground : accent < 0 ? inks.key : accent % 2 === 0 ? inks.main : inks.second;
    marks.push(fill(ink, `${curve(points)}${upright ? `L${W + 90} ${H + 90}L${W + 90} -90Z` : `L${W + 90} ${H + 90}L-90 ${H + 90}Z`}`));
  }
  return marks;
}

export function scales(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const across = choose.pick([3, 4, 5]);
  const radius = W / across / 2;
  const top = choose.pick([-radius, H * 0.34, H * 0.44]);
  if (top > 0) marks.push(fill(inks.main, circle(W * choose.pick([0.3, 0.5, 0.7]), top - radius * 0.3, choose.between(78, 118))));
  const rings: Ink[] = choose.pick([
    [inks.key, inks.ground, inks.second, inks.ground, inks.key],
    [inks.second, inks.ground, inks.key, inks.ground, inks.main],
    [inks.key, inks.far, inks.main, inks.far, inks.second],
  ]);
  const rows = Math.ceil((H - top) / (radius / 2)) + 2;
  for (let row = 0; row < rows; row += 1) {
    const y = top + radius + (row * radius) / 2;
    const xs = Array.from({ length: across + 2 }, (_, i) => (i * 2 + (row % 2) - 1) * radius);
    rings.forEach((ink, ring) => {
      const r = radius * (1 - ring * 0.19) - (ring === 0 ? 0 : 1);
      marks.push(fill(ink, xs.map((x) => circle(x, y, r)).join('')));
    });
  }
  return marks;
}

