/**
 * What ended in the background, as a line like that of any step: what it was, how it ended, how long it took; opened,
 * the command whole and the last it printed, or what the member answered. Several told together are one line. Where it
 * began the turn it stands under the words before it (`standing`), else among the steps, where it was told.
 */

import { memo, useMemo, type ReactNode } from 'react';

import { failedOf, sayingOf, togetherIn, type EndedNews } from './endednews.ts';
import { holding } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { Markdown } from './markdown.tsx';
import { Output } from './printed.tsx';
import { transcriptOf } from './steady.ts';
import { STEP_ICONS } from './stepicons.ts';
import { Fold, Given } from './steps.tsx';
import { TIMED_MS, tookOf, wholeInRow } from './stepview.ts';
import { getState } from './store.ts';

/** What is said of how it ended, where the words before it do not. */
const wordOf = ({ how, code, late, ms, steps }: EndedNews): string | undefined =>
  late === true && ms !== undefined ? t('超时（{n} 秒）', { n: Math.round(ms / 1000) }) : code !== undefined ? t('退出码 {code}', { code }) : how === 'unknown' ? t('结果不明') : steps !== undefined && steps > 0 ? t('{n} 步', { n: steps }) : undefined;

/** What several of a kind are told as together. */
const severalOf = (news: readonly EndedNews[]): string =>
  news[0]!.kind === 'member' ? t('{n} 个成员已结束', { n: news.length }) : news.every(({ how }) => how === 'stopped') ? t('{n} 个后台命令已停止', { n: news.length }) : t('{n} 个后台命令已结束', { n: news.length });
/** All of them in one line, for that of a turn with no step of its own. */
export const lineOfEnded = (news: readonly EndedNews[]): string =>
  togetherIn(news).map((some) => (some.length === 1 ? `${sayingOf(some[0]!)} ${some[0]!.name}` : [severalOf(some), ...(failedOf(some) === 0 ? [] : [t('{n} 个失败', { n: failedOf(some) })])].join(' · '))).join(' · ');
/** What a row of them reads like, for finding. */
export const wordsOfEnded = (news: readonly EndedNews[]): string => news.map((one) => [sayingOf(one), one.name].join('\n')).join('\n');

/** The command as the step gave it: what was told of it may be cut short. */
function commandOf(session: string, { id, command }: EndedNews): string {
  for (const turn of transcriptOf(getState().sessions[session]?.lines ?? []).turns) {
    for (const item of turn.items) {
      const call = item.kind === 'work' ? item.calls.find((one) => one.id === id) : undefined;
      if (call === undefined) continue;
      const { command: its, code } = (call.args ?? {}) as { readonly command?: unknown; readonly code?: unknown };
      return typeof its === 'string' ? its.trim() : typeof code === 'string' ? code.trim() : (command ?? '');
    }
  }
  return command ?? '';
}

function Opened({ session, one }: { readonly session: string; readonly one: EndedNews }) {
  const command = useMemo(() => (one.kind === 'job' ? commandOf(session, one) : ''), [session, one]);
  if (one.kind === 'member') return <div className="step-detail">{one.words === '' ? <p className="step-note">{t('没有输出')}</p> : <div className="step-words"><Markdown text={one.words} /></div>}</div>;
  return (
    <div className="step-detail">
      <div className="run-box">
        {command === one.name && wholeInRow(command) ? null : <Given text={command} language="bash" />}
        {one.words.trim() === '' && one.whole ? null : <Output name={`${session}:${one.key}`} text={one.words} source={one.whole ? undefined : { session, job: one.id }} />}
      </div>
      {one.words.trim() === '' && one.whole ? <p className="step-note">{t('没有输出')}</p> : null}
    </div>
  );
}

const Said = ({ one }: { readonly one: EndedNews }): ReactNode => {
  const word = wordOf(one);
  return (
    <>
      <span className={one.how === 'failed' ? 'step-what bad' : 'step-what'}>
        <span className="step-verb">{sayingOf(one)}</span>
        <span className={one.kind === 'member' ? 'object said' : 'object'} title={one.command}>{one.name}</span>
      </span>
      <span className="step-meta">
        {word === undefined ? null : <span className={one.how === 'failed' ? 'step-word bad' : 'step-word'}>{word}</span>}
        {one.ms === undefined || one.ms < TIMED_MS ? null : <span className="step-time">{tookOf(one.ms)}</span>}
      </span>
    </>
  );
};

function Row({ session, one }: { readonly session: string; readonly one: EndedNews }) {
  const [open, setOpen] = useKept(`ended:${session}:${one.key}`, false);
  return (
    <li className={`step ended-row${open ? ' open' : ''}`}>
      <div className="step-row">
        <button type="button" className="step-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot">
            {one.how === 'failed' ? <i className="dot bad" /> : <Icon name={STEP_ICONS[one.kind === 'member' ? 'member' : 'run']} className="step-icon" />}
            <Icon name="right" className="chev" />
          </span>
          <Said one={one} />
        </button>
      </div>
      <Fold open={open}>{() => <Opened session={session} one={one} />}</Fold>
    </li>
  );
}

/** Several of a kind in a line: how many, and how many of them failed. */
function Several({ session, news, standing }: { readonly session: string; readonly news: readonly EndedNews[]; readonly standing: boolean }) {
  const [open, setOpen] = useKept(`ended:${session}:${news[0]!.key}+`, false);
  const failures = failedOf(news);
  const member = news[0]!.kind === 'member';
  const line = (
    <>
      <span className="step-what">
        <span className="step-verb">{severalOf(news)}</span>
      </span>
      {failures === 0 ? null : <span className="step-word bad">{t('{n} 个失败', { n: failures })}</span>}
    </>
  );
  const its = (
    <Fold open={open}>
      {() => (
        <ol className={standing ? undefined : 'steps-in'}>
          {news.map((one) => (
            <Row key={one.key} session={session} one={one} />
          ))}
        </ol>
      )}
    </Fold>
  );
  const press = { 'type': 'button', 'aria-expanded': open, 'ref': open ? undefined : holding(() => wordsOfEnded(news)), 'onClick': () => setOpen(!open) } as const;
  if (!standing) {
    return (
      <li className={`step ended-row${open ? ' open' : ''}`}>
        <div className="step-row">
          <button {...press} className="step-line">
            <span className="slot">
              {failures > 0 ? <i className="dot bad" /> : <Icon name={STEP_ICONS[member ? 'member' : 'run']} className="step-icon" />}
              <Icon name="right" className="chev" />
            </span>
            {line}
          </button>
        </div>
        {its}
      </li>
    );
  }
  return (
    <div className={`stretch ended-row${open ? ' open' : ''}`}>
      <div className="step-row">
        <button {...press} className="stretch-line">
          <Icon name="right" className="chev" />
          {line}
        </button>
      </div>
      <div className="stretch-in">{its}</div>
    </div>
  );
}

function One({ session, one }: { readonly session: string; readonly one: EndedNews }) {
  const [open, setOpen] = useKept(`ended:${session}:${one.key}`, false);
  return (
    <div className={`stretch ended-row${open ? ' open' : ''}`}>
      <div className="step-row">
        <button type="button" className="stretch-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" className="chev" />
          <Said one={one} />
        </button>
      </div>
      <div className="stretch-in">
        <Fold open={open}>{() => <Opened session={session} one={one} />}</Fold>
      </div>
    </div>
  );
}

/** Those told at one place, a line for each kind. */
export const EndedRows = memo(function EndedRows({ session, news, standing = false }: { readonly session: string; readonly news: readonly EndedNews[]; readonly standing?: boolean }) {
  return togetherIn(news).map((some) =>
    some.length > 1 ? <Several key={some[0]!.key} session={session} news={some} standing={standing} /> : standing ? <One key={some[0]!.key} session={session} one={some[0]!} /> : <Row key={some[0]!.key} session={session} one={some[0]!} />,
  );
});
