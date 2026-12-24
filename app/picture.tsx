/**
 * A work's picture, drawn as a print from the number the contract keeps.
 * `lib/print-gallery/design.ts` makes it; its inks get their colours in
 * `gallery-look.css`.
 */

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { designOf } from '../lib/print-gallery/design.ts';
import type { Composition } from '../lib/print-gallery/design.ts';
import { SHEET } from '../lib/print-gallery/drawing.ts';

/** What a picture shows, in words, for a person who does not see it. */
export function pictureWords(composition: Composition, locale: Locale): string {
  switch (composition) {
    case 'swell':
      return t('print.showsSwell', locale);
    case 'ribbons':
      return t('print.showsRibbons', locale);
    case 'scales':
      return t('print.showsScales', locale);
    case 'skyline':
      return t('print.showsSkyline', locale);
    case 'hillTown':
      return t('print.showsHillTown', locale);
    case 'blocks':
      return t('print.showsBlocks', locale);
    case 'greatLeaf':
      return t('print.showsGreatLeaf', locale);
    case 'branch':
      return t('print.showsBranch', locale);
    case 'fan':
      return t('print.showsFan', locale);
    case 'field':
      return t('print.showsField', locale);
    case 'rings':
      return t('print.showsRings', locale);
    case 'cutCircles':
      return t('print.showsCutCircles', locale);
    case 'greatPlanet':
      return t('print.showsGreatPlanet', locale);
  }
}

export function Picture({ design, locale }: { readonly design: number; readonly locale: Locale }) {
  const { composition, marks } = designOf(design);
  return (
    <svg aria-label={pictureWords(composition, locale)} className="pg-picture" role="img" viewBox={`0 0 ${SHEET.width} ${SHEET.height}`}>
      {marks.map(({ ink, path, width }, place) =>
        width === undefined ? <path d={path} data-fill={ink} key={place} /> : <path d={path} data-line={ink} key={place} strokeWidth={width} />,
      )}
    </svg>
  );
}
