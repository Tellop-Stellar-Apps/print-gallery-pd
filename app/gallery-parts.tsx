/** The small pieces the gallery is hung with: a framed picture, the copies as dots, and a resale's price cut in two. They only draw. */

import type { Locale } from '../lib/i18n/index.js';

import { Picture } from './picture.tsx';

export function Framed({ design, locale }: { readonly design: number; readonly locale: Locale }) {
  return (
    <div className="pg-frame">
      <Picture design={design} locale={locale} />
    </div>
  );
}

const DOTS_IN_A_ROW = 25;

/** A dot for each copy, as galleries mark what is sold. The words beside it say the same. */
export function CopyDots({ sold, copies }: { readonly sold: number; readonly copies: number }) {
  const [across, down] = [Math.min(copies, DOTS_IN_A_ROW), Math.ceil(copies / DOTS_IN_A_ROW)];
  return (
    <svg aria-hidden="true" className="pg-dots" height={down * 10} viewBox={`0 0 ${across * 10} ${down * 10}`} width={across * 10}>
      {Array.from({ length: copies }, (_, copy) => (
        <circle cx={(copy % DOTS_IN_A_ROW) * 10 + 5} cy={Math.floor(copy / DOTS_IN_A_ROW) * 10 + 5} data-sold={copy < sold} key={copy} r={3.4} />
      ))}
    </svg>
  );
}

/** A price as one bar: the artist's part, then the seller's. The words beside it say the same. */
export function ShareBar({ percent }: { readonly percent: number }) {
  return (
    <svg aria-hidden="true" className="pg-bar" preserveAspectRatio="none" viewBox="0 0 100 1">
      <rect height={1} width={100} />
      <rect data-part="artist" height={1} width={percent} />
    </svg>
  );
}
