/**
 * What growing puts before the person on the workbench, only where it is theirs to decide: drafting stopped by itself,
 * skills lately taken out of use, tasks they ask for so regularly that a schedule could, and ways found on the web
 * (`evolving.tsx`). Accepted or declined in place. How far a trial or the next change is stands in the memory's window.
 */

import { useState } from 'react';

import type { OfferView } from '@sccode/session/protocol';

import { everyWords } from './every.ts';
import { useFound } from './evolving.tsx';
import { answerOffer, growth, openWords, setGoing, useGrowth } from './growth.ts';
import { t } from './i18n.ts';
import { asideTitle, harmWords } from './growthwords.ts';
import { tokens } from './meters.ts';
import { bare } from './notesrows.ts';
import { showMemory, showSkill } from './panels.tsx';
import { useStore } from './store.ts';
import { openTasks } from './taskview.ts';
import { Told } from './told.tsx';
import { dayName } from './when.ts';
import { projectName } from './foldername.ts';

/** How long a skill taken out of use is told of here, when nothing is done about it. */
const LATELY = 7 * 24 * 60 * 60_000;

/** One offer; answered, it says so where it stood until the person looks elsewhere. */
function Offer({ offer, onAnswer }: { readonly offer: OfferView; readonly onAnswer: (yes: boolean) => void }) {
  const busy = growth.use((state) => state.busy);
  // The latest few days it was asked for on: each opens the turn.
  const seen = offer.seen.slice(-4);
  return (
    <li className="g-offer" data-offer={offer.id}>
      <p className="g-task" title={bare(offer.task)}>
        <Told text={offer.task} />
      </p>
      <p className="why">
        {projectName(offer.project)}
        {' · '}
        {t('多次提出相同的任务：')}
        {seen.map((one, at) => (
          <span key={one.at} className="g-day">
            <button type="button" className="g-turn" title={t('打开会话')} onClick={() => openWords(one.session, one.turn)}>
              {dayName(one.at).name}
            </button>
            {at === seen.length - 1 ? '' : t('、')}
          </span>
        ))}
      </p>
      <div className="g-row">
        <span className="g-when">
          <b>{everyWords(offer.every)}</b>
          <small>{t('每次最多 {n} token', { n: tokens(offer.budget) })}</small>
        </span>
        <span className="g-answers">
          <button type="button" className="btn plain small" disabled={busy !== undefined} onClick={() => void answerOffer(offer.id, false).then((done) => done && onAnswer(false))}>
            {t('忽略')}
          </button>
          <button type="button" className="btn quiet small" disabled={busy !== undefined} onClick={() => void answerOffer(offer.id, true).then((done) => done && onAnswer(true))}>
            {t('设为定时任务')}
          </button>
        </span>
      </div>
    </li>
  );
}

export function GrowthOffers() {
  const connected = useStore((state) => state.connected);
  useGrowth('view', connected);
  const view = growth.use((state) => state.view);
  const busy = growth.use((state) => state.busy);
  const [answered, setAnswered] = useState<{ readonly offer: OfferView; readonly yes: boolean } | undefined>();
  const found = useFound();
  const offers = view?.offers ?? [];
  const stopped = view?.drafting.state === 'stopped';
  const aside = (view?.aside ?? []).filter((one) => Date.now() - Date.parse(one.at) < LATELY);
  return (
    <>
      {stopped || aside.length > 0 ? (
        <section className="sec" data-growth={stopped ? 'stopped' : 'skills'}>
          <h3>{t('行为准则')}</h3>
          <ul className="rows">
            {stopped ? (
              <li className="g-stopped">
                <span className="grow">
                  <span>{t('自动更新已停止')}</span>
                  <span className="why">{t('最近 {n} 次更新均未保留', { n: view?.back.length ?? 0 })}</span>
                </span>
                <span className="g-row">
                  <button type="button" className="btn quiet small" disabled={busy !== undefined} onClick={() => void setGoing(true)}>
                    {t('重新开启')}
                  </button>
                  <button type="button" className="btn plain small" onClick={() => showMemory('ways')}>
                    {t('查看')}
                  </button>
                </span>
              </li>
            ) : null}
            {aside.map((one) => (
              <li key={one.id} data-aside={one.skill}>
                <button type="button" className="bench-row" onClick={() => showSkill(one.path)}>
                  <span className="grow">
                    <span>{asideTitle(one)}</span>
                    <span className="why">{harmWords(one)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {offers.length > 0 || answered !== undefined || found.any ? (
        <section className="sec" data-growth="offers">
          <h3>{t('建议')}</h3>
          <ul className="g-offers">
            {answered === undefined ? null : (
              <li className="g-offer taken" role="status">
                <span>{answered.yes ? t('已设为定时任务：{when}', { when: everyWords(answered.offer.every) }) : t('不再建议此任务。可在定时任务中新建。')}</span>
                <button type="button" className="link" data-tool="tasks" onClick={() => openTasks({ page: 'list' })}>
                  {answered.yes ? t('查看任务') : t('定时任务')}
                </button>
              </li>
            )}
            {offers.map((offer) => (
              <Offer key={offer.id} offer={offer} onAnswer={(yes) => setAnswered({ offer, yes })} />
            ))}
            {found.rows}
          </ul>
        </section>
      ) : null}
    </>
  );
}
