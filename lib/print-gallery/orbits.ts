/** Orbits: planets on their rings, circles cut in two, or one great planet with its ring. */

import { SHEET, at, circle, fill, halfDisc, line } from './drawing.ts';
import type { Choices, Ink, Inks, Mark, Point } from './drawing.ts';

const { width: W, height: H } = SHEET;
/** A half lies this much over the disc under it, so that no thin edge of the disc shows around it. */
const RIM = 0.6;

export function rings(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const sun: Point = [choose.pick([0.2, 0.36, 0.5, 0.8]) * W, choose.pick([0.22, 0.5, 0.78]) * H];
  const sunSize = choose.between(38, 66);
  const count = choose.whole(5, 7);
  const gap = choose.between(42, 58);
  const light = choose.between(0, Math.PI * 2);
  const inksOf: Ink[] = [inks.key, inks.second, inks.main, inks.far];
  const planets: Mark[] = [];
  const placed: { x: number; y: number; r: number }[] = [];
  const wide = choose.whole(1, count - 1);
  for (let i = 0; i < count; i += 1) {
    const radius = sunSize + gap * (i + 0.85);
    marks.push(line(i === wide ? inks.far : inks.key, i === wide ? gap * 0.6 : 2, circle(sun[0], sun[1], radius)));
    const r = choose.between(9, Math.min(30, gap * 0.5)) + (i === wide ? 4 : 0);
    // A place on this ring that is on the sheet and clear of the other planets.
    for (let tries = 0; tries < 24; tries += 1) {
      const angle = choose.between(0, Math.PI * 2);
      const [x, y] = [sun[0] + Math.cos(angle) * radius, sun[1] + Math.sin(angle) * radius];
      if (x < r + 14 || x > W - r - 14 || y < r + 14 || y > H - r - 14) continue;
      if (placed.some((other) => Math.hypot(other.x - x, other.y - y) < other.r + r + 26)) continue;
      placed.push({ x, y, r });
      const ink = inksOf[(i + 1) % 3];
      planets.push(fill(inks.ground, circle(x, y, r + 5)), fill(ink, circle(x, y, r)), fill(ink === inks.key ? inks.main : inks.key, halfDisc(x, y, r + RIM, light)));
      break;
    }
  }
  marks.push(fill(inks.main, circle(sun[0], sun[1], sunSize)), fill(inks.second, halfDisc(sun[0], sun[1], sunSize + RIM, light)));
  return [...marks, ...planets];
}

export function cutCircles(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  const cut = choose.pick([Math.PI / 2, Math.PI / 2, 0, Math.PI / 4]);
  const order: Ink[] = choose.pick([
    [inks.key, inks.main, inks.far, inks.second, inks.ground],
    [inks.main, inks.ground, inks.key, inks.far, inks.second],
    [inks.second, inks.key, inks.ground, inks.main, inks.far],
  ]);
  const layout = choose.pick(['one', 'two', 'six'] as const);
  const discs: { x: number; y: number; r: number; count: number }[] =
    layout === 'one' ? [{ x: W / 2, y: choose.between(0.34, 0.66) * H, r: choose.between(330, 400), count: choose.whole(6, 10) }]
    : layout === 'two' ? [0.27, 0.73].map((down) => ({ x: W * choose.between(0.36, 0.64), y: H * down, r: choose.between(88, 118), count: choose.whole(3, 6) }))
    : [0, 1, 2].flatMap((row) => [0, 1].map((column) => ({ x: W * (0.27 + column * 0.46), y: H * (0.18 + row * 0.32), r: 74, count: choose.whole(3, 5) })));
  // A small disc has no part in the ground's own ink: it would look broken off.
  const parts = layout === 'one' ? order : order.filter((ink) => ink !== inks.ground);
  discs.forEach((disc, which) => {
    const angle = layout === 'one' ? cut : cut + (which % 2) * (Math.PI / 2);
    for (let i = 0; i < disc.count; i += 1) {
      const r = disc.r * (1 - i / disc.count);
      marks.push(fill(parts[(i + which) % parts.length], halfDisc(disc.x, disc.y, r, angle)));
      marks.push(fill(parts[(i + which + 2) % parts.length], halfDisc(disc.x, disc.y, r, angle + Math.PI)));
    }
  });
  return marks;
}

/** Bands across a planet: from and to, as parts of its radius, and the ink. */
const WEATHER: readonly ((inks: Inks) => [number, number, Ink][])[] = [
  ({ far, second, key }) => [[-0.62, -0.4, far], [-0.16, 0.12, second], [0.34, 0.46, far], [0.62, 0.84, key]],
  ({ far, second, key }) => [[-0.8, -0.7, key], [-0.55, -0.05, second], [0.1, 0.2, key], [0.45, 0.72, far]],
  ({ far, second, key }) => [[-0.75, -0.5, second], [-0.3, -0.22, key], [-0.08, 0.36, far], [0.55, 0.7, second]],
];

export function greatPlanet(choose: Choices, inks: Inks): Mark[] {
  const marks: Mark[] = [];
  // With a ring it floats on the sheet; without one it is so near that the sheet cuts it.
  const ringed = choose.yes(0.65);
  const r = ringed ? choose.between(92, 136) : choose.between(190, 250);
  const [x, y] = ringed ? [W * choose.between(0.38, 0.62), H * choose.between(0.36, 0.64)] : [W * choose.pick([0.12, 0.5, 0.88]), H * choose.between(0.82, 1)];
  const tilt = choose.pick([-1, 1]) * choose.between(0.25, 0.7);
  for (let i = 0; i < 22; i += 1) {
    const [starX, starY] = [choose.between(14, W - 14), choose.between(14, H - 14)];
    if (Math.hypot(starX - x, starY - y) > r + 18) marks.push(fill(inks.key, circle(starX, starY, choose.pick([1.8, 2.4, 3.6]))));
  }
  /** A point on the ring: the ring is a circle seen from the side, then tilted. */
  const ringAt = (angle: number, size: number): Point => {
    const [u, v] = [Math.cos(angle) * size, Math.sin(angle) * size * 0.27];
    return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)];
  };
  const turned = Math.round((tilt * 180) / Math.PI);
  const arc = (size: number, front: boolean): string => {
    const [from, to] = front ? [0, Math.PI] : [Math.PI, Math.PI * 2];
    return `M${at(ringAt(from, size))}A${at([size, size * 0.27])} ${turned} 0 1 ${at(ringAt(to, size))}`;
  };
  const ringInks: [number, number, Ink][] = [[1.42, 13, inks.second], [1.6, 9, inks.key], [1.76, 5, inks.second]];
  if (ringed) for (const [size, width, ink] of ringInks) marks.push(line(ink, width, arc(r * size, false)));
  marks.push(fill(inks.main, circle(x, y, r)));
  // Bands of weather lie along the ring's own tilt.
  for (const [from, to, ink] of choose.pick(WEATHER)(inks)) {
    const edge = (level: number, side: number): Point => {
      const [u, v] = [side * Math.sqrt(1 - level * level) * r, level * r];
      return [x + u * Math.cos(tilt) - v * Math.sin(tilt), y + u * Math.sin(tilt) + v * Math.cos(tilt)];
    };
    const size = at([r, r]);
    marks.push(fill(ink, `M${at(edge(from, -1))}L${at(edge(from, 1))}A${size} 0 0 1 ${at(edge(to, 1))}L${at(edge(to, -1))}A${size} 0 0 1 ${at(edge(from, -1))}Z`));
  }
  if (ringed) for (const [size, width, ink] of ringInks) marks.push(line(ink, width, arc(r * size, true)));
  // Its moons stand on the side it leaves empty.
  const away = x > W / 2 ? 1 : -1;
  if (!ringed) marks.push(fill(inks.second, circle(W / 2 - away * choose.between(60, 120), H * choose.between(0.2, 0.32), choose.between(30, 52))));
  marks.push(fill(inks.key, circle(W / 2 + away * choose.between(90, 150), H * choose.between(0.1, 0.18), choose.between(8, 16))));
  return marks;
}
