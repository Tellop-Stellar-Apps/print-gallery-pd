/** What a gallery looks like, with made-up works marked as an example, and one resale worked out. It asks no network. */

import { Badge } from '@/components/ui/badge';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { STROOPS_PER_UNIT } from '../lib/stellar/network.ts';
import { resaleShares } from '../lib/stellar/prints.ts';

import { CopyDots, Framed, ShareBar } from './gallery-parts.tsx';
import { moneyWords, soldWords } from './gallery-words.ts';

const testXlm = (whole: number): bigint => BigInt(whole) * STROOPS_PER_UNIT;

/** One resale: Ada, who is not the artist, sells her print for 40 where the artist earns 10 percent. */
const PERCENT = 10;
const PRICE = testXlm(40);
const SHARES = resaleShares(PRICE, { artist: 'the artist', artistPercent: PERCENT }, 'Ada');

export function ExampleWall({ locale }: { readonly locale: Locale }) {
  const works = [
    { design: 9084, title: t('print.example1', locale), copies: 20, sold: 7, price: 25 },
    { design: 5013, title: t('print.example2', locale), copies: 12, sold: 12, price: 30 },
    { design: 9002, title: t('print.example3', locale), copies: 50, sold: 18, price: 8 },
    { design: 5091, title: t('print.example4', locale), copies: 15, sold: 4, price: 25 },
    { design: 9069, title: t('print.example5', locale), copies: 25, sold: 25, price: 18 },
    { design: 9028, title: t('print.example6', locale), copies: 10, sold: 0, price: 60 },
  ];
  return (
    <>
      <section className="pg-room">
        <div className="pg-room-head">
          <h2>{t('print.exampleTitle', locale)}</h2>
          <Badge variant="outline">{t('print.exampleBadge', locale)}</Badge>
        </div>
        <ul className="pg-wall">
          {works.map((work) => (
            <li className="pg-hung" key={work.design}>
              <Framed design={work.design} locale={locale} />
              <h3>{work.title}</h3>
              <CopyDots copies={work.copies} sold={work.sold} />
              <p>{soldWords(work, locale)}</p>
              <p className="pg-price">{moneyWords(testXlm(work.price), locale)}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="pg-resale">
        <div className="pg-resale-print">
          <Framed design={works[3].design} locale={locale} />
        </div>
        <div>
          <Badge variant="outline">{t('print.exampleBadge', locale)}</Badge>
          <h2>{t('print.exampleResaleTitle', locale)}</h2>
          <p>{t('print.exampleResaleWords', locale, { price: moneyWords(PRICE, locale), percent: String(PERCENT) })}</p>
          <ShareBar percent={PERCENT} />
          <dl className="pg-shares">
            <div data-part="artist">
              <dt>{t('print.exampleToArtist', locale)}</dt>
              <dd>{moneyWords(SHARES.toArtist, locale)}</dd>
            </div>
            <div>
              <dt>{t('print.exampleToSeller', locale)}</dt>
              <dd>{moneyWords(SHARES.toSeller, locale)}</dd>
            </div>
          </dl>
          <p>{t('print.exampleOneStep', locale)}</p>
        </div>
      </section>
    </>
  );
}
