/**
 * What every picture is drawn with: the sheet, its inks, the few shapes, and
 * choices that always come out the same for the same number.
 */

/** The sheet's size. A picture is drawn in these units and shown at any size. */
export const SHEET = Object.freeze({ width: 400, height: 500 });

/**
 * An ink by name, never a colour: `app/gallery-look.css` gives each its colour
 * from the page's tokens. A tint is the same ink printed lightly.
 */
export type Ink = 'paper' | 'ink1' | 'ink2' | 'ink3' | 'ink4' | 'ink5' | 'tint1' | 'tint2' | 'tint3' | 'tint4' | 'tint5';

/** One shape on the sheet: a filled one, or a line of some width. Later marks lie on earlier ones. */
export type Mark = { readonly path: string; readonly ink: Ink; readonly width?: number };

export const fill = (ink: Ink, path: string): Mark => ({ ink, path });
export const line = (ink: Ink, width: number, path: string): Mark => ({ ink, path, width });

/** The inks of one print, by what they do in it. All of them can be told from the ground. */
export type Inks = {
  readonly ground: Ink;
  /** The strongest one, for outlines and dark parts. */
  readonly key: Ink;
  readonly main: Ink;
  readonly second: Ink;
  /** The quiet one, for what lies far away. */
  readonly far: Ink;
};

export type Point = readonly [x: number, y: number];

/** One decimal is finer than anyone sees, and it is written the same way by the server and by every browser. */
const short = (value: number): string => String(Math.round(value * 10) / 10 + 0);
export const at = ([x, y]: Point): string => `${short(x)} ${short(y)}`;

export const shape = (points: readonly Point[]): string => `M${points.map(at).join('L')}Z`;
export const box = (x: number, y: number, width: number, height: number): string =>
  shape([[x, y], [x + width, y], [x + width, y + height], [x, y + height]]);

export function circle(x: number, y: number, radius: number): string {
  const r = short(radius);
  return `M${at([x - radius, y])}A${r} ${r} 0 1 1 ${at([x + radius, y])}A${r} ${r} 0 1 1 ${at([x - radius, y])}Z`;
}

/** Half a disc: the half that lies on the left when one looks along `angle`. */
export function halfDisc(x: number, y: number, radius: number, angle: number): string {
  const r = short(radius);
  const [dx, dy] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
  return `M${at([x - dx, y - dy])}A${r} ${r} 0 0 0 ${at([x + dx, y + dy])}Z`;
}

/** A soft line through (almost) all of these points. */
export function curve(points: readonly Point[]): string {
  let path = `M${at(points[0])}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [here, next] = [points[i], points[i + 1]];
    path += `Q${at(here)} ${at([(here[0] + next[0]) / 2, (here[1] + next[1]) / 2])}`;
  }
  return `${path}L${at(points[points.length - 1])}`;
}

/** The choices of one picture. They look free, but the same number always makes the same ones. */
export type Choices = {
  readonly between: (least: number, most: number) => number;
  /** A whole number, both ends included. */
  readonly whole: (least: number, most: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  /** Yes, this often: 0.25 is one time in four. */
  readonly yes: (often: number) => boolean;
};

/**
 * Each step stirs the last one well ("splitmix"), so neighbouring numbers do not
 * give neighbouring pictures. Whole-number steps only: every machine agrees on them.
 */
export function choicesFor(number: number): Choices {
  let state = number | 0;
  const stir = (value: number): number => {
    let stirred = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    stirred = Math.imul(stirred ^ (stirred >>> 15), 0x735a2d97);
    return stirred ^ (stirred >>> 15);
  };
  state = stir(state + 0x9e3779b9);
  const next = (): number => {
    state = (state + 0x9e3779b9) | 0;
    return (stir(state) >>> 0) / 4_294_967_296;
  };
  const whole = (least: number, most: number): number => least + Math.floor(next() * (most - least + 1));
  return {
    between: (least, most) => least + next() * (most - least),
    whole,
    pick: (from) => from[whole(0, from.length - 1)],
    yes: (often) => next() < often,
  };
}
