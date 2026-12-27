/**
 * What a session's line on the workbench opens to (`stageall.tsx`): what is asked and its answers; the latest steps with
 * the list and the files, while it works; what came of it once it is over. From here to its conversation, to its changes,
 * and to all that goes on in it (`stage.tsx`).
 */

import { useEffect, useState } from 'react';

import { AskBody } from './askrow.tsx';
import type { Doings, WaitingRow } from './benchrows.ts';
import { within } from './changed.ts';
import { endedWell } from './endwords.ts';
import { failureWords } from './failures.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { MidPath } from './midpath.tsx';
import { goOn, openIn, Steps } from './stageparts.tsx';
import type { SessionCard } from './stagerows.ts';
import { actions } from './store.ts';
import type { Answers } from './wentof.ts';

/** So many steps, and so many files by their names; the others are counted. */
const [STEPS, FILES] = [5, 4];

interface File {
  readonly path: string;
  readonly added?: number | undefined;
  readonly removed?: number | undefined;
}
function Files({ files, all, project }: { readonly files: readonly File[]; readonly all: number; readonly project: string }) {
  const shown = files.slice(0, FILES);
  return (
    <ul className="st-files">
      {shown.map(({ path, added, removed }) => (
        <li key={path}>
          <Icon name="doc" />
          <MidPath path={within(path, project)} title={path} className="st-path" />
          {added === undefined || added === 0 ? null : <span className="add num">+{added}</span>}
          {removed === undefined || removed === 0 ? null : <span className="del num">−{removed}</span>}
        </li>
      ))}
      {all > shown.length ? <li className="more">{t('另有 {n} 个文件', { n: all - shown.length })}</li> : null}
    </ul>
  );
}

interface InsideProps {
  readonly card: SessionCard;
  readonly doing: Doings[string] | undefined;
  readonly went: Answers | undefined;
  readonly project: string;
  readonly look: (session: string) => void;
}
export function Inside({ card, doing, went, project, look }: InsideProps) {
  const { key: session, ask, slim, steps, state } = card;
  const more = (
    <button type="button" className="btn plain small" data-act="look" onClick={() => look(session)}>
      {t('详情')}
    </button>
  );
  if (ask !== undefined) return <Asked ask={ask} project={project} more={more} />;
  const near = slim ? [] : (doing?.todo?.near ?? []);
  const edited: readonly File[] = slim ? (went?.files?.first ?? []) : (doing?.files ?? []).map((path) => ({ path }));
  const count = slim ? (went?.files?.count ?? 0) : edited.length;
  const files = edited.length === 0 ? null : <Files files={edited} all={count} project={project} />;
  return (
    <div className="st-open" data-kind={slim ? 'over' : 'works'}>
      {slim ? (
        <Came went={went} />
      ) : steps.length === 0 ? (
        <p className="st-word">{card.rests}</p>
      ) : (
        <Steps steps={steps} live project={project} most={STEPS} />
      )}
      {near.length === 0 && files === null ? null : (
        <div className="st-beside">
          {near.length === 0 ? null : (
            <ul className="st-list" aria-label={t('待办')}>
              {near.map(({ text, state: how }, n) => (
                <li key={n} data-state={how}>
                  {how === 'done' ? <Icon name="check" /> : <i aria-hidden="true" />}
                  <span className="ell" title={text}>
                    {text}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {files}
        </div>
      )}
      <Keys key={state} session={session} went={slim ? went : undefined} files={count}>
        {more}
      </Keys>
    </div>
  );
}

const Asked = ({ ask, project, more }: { readonly ask: WaitingRow; readonly project: string; readonly more: React.ReactNode }) => (
  <div className="st-open" data-kind="asks">
    <AskBody key={ask.key} row={ask} project={project} stage more={more} />
  </div>
);

/** What it said at the end, or why there is none. */
function Came({ went }: { readonly went: Answers | undefined }) {
  if (went === undefined) return null;
  const failed = went.state === 'failed' ? t(failureWords(went.failure, went.error).title) : undefined;
  const words = failed ?? went.said;
  if (words !== undefined) return <p className="st-came">{words}</p>;
  return went.files === undefined && endedWell(went) ? <p className="st-came none">{t('本轮没有文字回复')}</p> : null;
}

function Keys({ session, went, files, children }: { readonly session: string; readonly went: Answers | undefined; readonly files: number; readonly children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [session]);
  const left = went?.budget === undefined ? undefined : Math.max(0, went.budget.tokens - went.budget.spent);
  const on = went !== undefined && (went.cut === true || went.state === 'stopped' || went.state === 'budget');
  return (
    <div className="st-acts">
      {!on ? null : (
        <button
          type="button"
          className="btn primary small"
          data-act="go-on"
          disabled={busy || left === 0}
          title={left === 0 ? t('预算已用完，提高预算后可继续') : undefined}
          onClick={() => {
            setBusy(true);
            void goOn(session, went.cut === true).then((done) => done || setBusy(false));
          }}
        >
          {t('继续|turn')}
        </button>
      )}
      {went?.state !== 'budget' || went.capped === true ? null : (
        <button type="button" className="btn quiet small" data-act="budget" onClick={() => openIn(session, 'budget')}>
          {t('调整预算')}
        </button>
      )}
      {files === 0 ? null : (
        <button type="button" className="btn quiet small" data-act="changes" onClick={() => (went === undefined ? openIn(session, 'changes') : void actions.openAt(session, went.turn.n).then(() => actions.showTool(session, 'changes')))}>
          {t('查看改动')}
          <span className="num">{files}</span>
        </button>
      )}
      <button type="button" className="btn quiet small" data-act="open" onClick={() => void actions.open(session)}>
        {t('打开会话')}
      </button>
      {children}
    </div>
  );
}
