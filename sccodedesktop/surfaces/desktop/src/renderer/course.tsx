/**
 * A turn that is over, before its last words, as one line (`course.ts`): a square for each step, the ones that failed red
 * and taller, then how many, how long and how many failed. A square says its step under the pointer and the arrow keys;
 * pressed, the line opens at that step. Opened it has a line for each thing the model said, and each of those opens to
 * the words and the steps as they were while it worked; those at once where it said one thing only.
 */

import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import type { CallView } from '@sccode/session/transcript';
import { longWords, membersOf, step, stretch } from '@sccode/session/words';

import { failedIn, failuresOf, SQUARES, squaresOf, stretchesOf, type Chapter, type Square, type Tone } from './course.ts';
import { branchName, CrewTree, crewName, wordsOfCrew } from './crewtree.tsx';
import { useReports } from './crewreports.ts';
import { lineOfEnded, wordsOfEnded } from './endedrows.tsx';
import { endedFrom, endedSince, notWaitedFor, type Ended } from './crewview.ts';
import { drawnWords } from './drawnwords.ts';
import { failedOf } from './endednews.ts';
import { holding } from './find.ts';
import { showWithin } from './follow.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { keep, keptAt, useKept } from './kept.ts';
import { getPrefs } from './prefs.ts';
import { Refused } from './stepanswer.tsx';
import { Fold, StepRows, StepsBox, workWords } from './steps.tsx';
import { seenAs, stateOf, TIMED_MS, tookOf, wordOf } from './stepview.ts';
import { useStore } from './store.ts';
import { leadOf } from './work.ts';

/** With so few steps there is room beside their squares for what they did. */
const TOLD = 12;

/** What was said, on one line. */
const lineOf = (text: string): string => drawnWords(text).replace(/\s+/g, ' ').trim();
const did = (calls: readonly CallView[], project: string): string => stretch(calls, project, getPrefs().language, false);
const time = (ms: number): string => longWords(ms, getPrefs().language);

/** A step in a few words, and what came of it. */
function saidOf(made: CallView, project: string, tone: Tone): { readonly what: string; readonly more: string; readonly bad: boolean } {
  const call = seenAs(made);
  // A member that did not do its task: the step itself, giving it, was done.
  const state = tone === 'bad' ? 'failed' : stateOf(call, false);
  const { verb, object } = step(call, project, getPrefs().language, true);
  const ms = call.result?.ms ?? 0;
  return { what: [verb, object].filter((one) => one !== '').join(' '), more: [wordOf(call, state)?.text, ms >= TIMED_MS ? tookOf(ms) : undefined].filter((one) => one !== undefined).join(' · '), bad: state === 'failed' };
}
/** A square of several steps says how many they are, and the one it is gone to by. */
const labelOf = ({ calls, call, tone }: Square, project: string): string => {
  const { what, more } = saidOf(call, project, tone);
  return [...(calls.length > 1 ? [t('{n} 步', { n: calls.length })] : []), what, more].filter((one) => one !== '').join(' · ');
};

interface SquaresProps {
  readonly project: string;
  readonly squares: readonly (readonly Square[])[];
  /** Goes to the step of a square. */
  readonly go: (square: Square) => void;
}

/** Between what of the view nothing covers: the bar with the tools lies over its top, the input over its foot. */
function clear(box: HTMLElement): { readonly roof: number; readonly floor: number } {
  const [view, style] = [box.getBoundingClientRect(), getComputedStyle(box)];
  const px = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;
  return { roof: view.top + px('--tools-h'), floor: view.bottom - px('--composer-h') - px('--over-h') };
}
/** Under the bar what goes by fades in over so much. */
const FADES = 16;

/** The squares, one stop of the Tab key: the arrows go from one to the next, and what each stands for is said over it. */
const Squares = memo(function Squares({ project, squares, go }: SquaresProps) {
  const all = useMemo(() => squares.flat(), [squares]);
  const [at, setAt] = useState<number | undefined>();
  /** The one the Tab key comes to: where it was last, first of all the first that failed. */
  const [stop, setStop] = useState(() => Math.max(0, all.findIndex(({ tone }) => tone === 'bad')));
  const box = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const cellAt = (n: number): HTMLElement | undefined => box.current?.querySelectorAll<HTMLElement>('.course-cell')[n];
  const numberOf = (target: EventTarget): number | undefined => {
    const n = (target as Element).closest<HTMLElement>('.course-cell')?.dataset['n'];
    return n === undefined ? undefined : Number(n);
  };
  // Over its square, or under it where the view ends above, and within the line.
  useLayoutEffect(() => {
    const cell = at === undefined ? undefined : cellAt(at);
    if (cell === undefined || tip.current === null || box.current === null) return;
    const [line, its] = [box.current.closest('.course-line')!.getBoundingClientRect(), cell.getBoundingClientRect()];
    const left = `${String(Math.max(0, Math.min(its.left - line.left - 10, line.width - tip.current.offsetWidth)))}px`;
    const over = its.top - clear(box.current.closest<HTMLElement>('.chat')!).roof >= FADES + tip.current.offsetHeight + 4;
    tip.current.style.inset = over ? `auto auto ${String(line.bottom - its.top + 4)}px ${left}` : `${String(its.bottom - line.top + 4)}px auto auto ${left}`;
  }, [at]);
  const turn = (event: KeyboardEvent): void => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const from = numberOf(event.target) ?? stop;
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : by === undefined ? undefined : from + by;
    if (to === undefined || all[to] === undefined) return;
    event.preventDefault();
    setStop(to);
    cellAt(to)?.focus();
  };
  const told = at === undefined ? undefined : all[at];
  const its = told === undefined ? undefined : saidOf(told.call, project, told.tone);
  let n = -1;
  return (
    <>
      <span
        ref={box}
        className="course-run"
        role="toolbar"
        aria-label={t('步骤')}
        onPointerOver={(event) => setAt(numberOf(event.target))}
        onPointerLeave={() => setAt(undefined)}
        onFocus={(event) => setAt(numberOf(event.target))}
        onBlur={() => setAt(undefined)}
        onKeyDown={turn}
        onClick={(event) => {
          const pressed = numberOf(event.target);
          if (pressed === undefined) return;
          setAt(undefined);
          setStop(pressed);
          go(all[pressed]!);
        }}
      >
        {squares.map((some, part) =>
          some.length === 0 ? null : (
            <span key={part} className="course-part">
              {some.map((square) => {
                n += 1;
                return <button key={square.call.id} type="button" data-n={n} className={`course-cell ${square.tone}`} tabIndex={n === stop ? 0 : -1} aria-label={labelOf(square, project)} />;
              })}
            </span>
          ),
        )}
      </span>
      {its === undefined ? null : (
        <span ref={tip} className="course-tip" aria-hidden="true">
          {told!.calls.length > 1 ? <span>{t('{n} 步', { n: told!.calls.length })}</span> : null}
          <b>{its.what}</b>
          {its.more === '' ? null : <span className={its.bad ? 'bad' : undefined}>{its.more}</span>}
        </span>
      )}
    </>
  );
});

const nameOf = (session: string, key: string): string => `chapter:${session}:${key}`;

/** What the model said and the steps after it, as they were. */
const Inside = ({ session, project, chapter }: { readonly session: string; readonly project: string; readonly chapter: Chapter<ReactNode> }) => (
  <div className="course-in">
    {chapter.rows.map((row, n) => (
      <div key={n} className="course-said">
        {row}
      </div>
    ))}
    {stretchesOf(chapter).map(({ calls, thoughts, news, crew }, n) =>
      crew ? <CrewTree key={calls[0]!.id} session={session} project={project} name={calls[0]!.id} calls={calls} live={false} /> : <StepRows key={calls[0]?.id ?? `thought${String(n)}`} session={session} project={project} calls={calls} thoughts={thoughts} news={news} />,
    )}
  </div>
);

/** How the members given a task in these steps and not waited for ended since. */
function useEnded(session: string, calls: readonly CallView[]): Ended {
  const given = useMemo(() => notWaitedFor(calls), [calls]);
  const told = useReports(session, calls);
  const since = useStore((state) => (given.length === 0 ? '' : endedSince(state.members[leadOf(session)]?.members, given, told)));
  return useMemo(() => endedFrom(since), [since]);
}

/** One thing the model said and the steps after it: a line, opened to both as they were. */
const ChapterRow = memo(function ChapterRow({ session, project, chapter }: { readonly session: string; readonly project: string; readonly chapter: Chapter<ReactNode> }) {
  const { calls, text, ms } = chapter;
  const [open, setOpen] = useKept(nameOf(session, chapter.key), false);
  const said = useMemo(() => lineOf(text), [text]);
  const failures = failedIn(calls, useEnded(session, calls)) + failedOf([...chapter.news.values()].flat());
  // Opened, its words are under it whole, and the line says what was done.
  const brief = said !== '' && !(open && calls.length > 0);
  const line = brief ? said : did(calls, project);
  return (
    <li className={open ? 'step open' : 'step'}>
      <div className="step-row">
        <button
          type="button"
          className="step-line"
          data-more=""
          aria-expanded={open}
          ref={open ? undefined : holding(() => wordsOfChapter(chapter, project, session))}
          onClick={() => setOpen(!open)}
        >
          <span className="slot">
            <Icon name="right" className="chev" />
          </span>
          <span className="step-what">
            <span className="object said" data-brief={brief ? '' : undefined} data-told={brief ? undefined : ''}>
              {line === '' ? t('已思考') : line}
            </span>
          </span>
          {failures === 0 ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
          {open ? null : <Refused calls={calls} project={project} />}
          {ms === undefined || ms < TIMED_MS ? null : <span className="step-time">{time(ms)}</span>}
        </button>
      </div>
      <Fold open={open}>{() => <Inside session={session} project={project} chapter={chapter} />}</Fold>
    </li>
  );
});

/** What finding in the session looks through: everything that is in it when it is open. */
const wordsOfChapter = (chapter: Chapter<ReactNode>, project: string, session: string): string => [drawnWords(chapter.text), ...stretchesOf(chapter).map(({ calls, news, crew }) => (crew ? wordsOfCrew(calls, session) : [workWords(calls, project), ...[...news.values()].map(wordsOfEnded)].join('\n')))].join('\n');
export const wordsOfCourse = (chapters: readonly Chapter<ReactNode>[], project: string, session: string): string => chapters.map((one) => wordsOfChapter(one, project, session)).join('\n');

/** What of a turn's line is open is kept by this name. */
export const courseName = (session: string, name: string): string => `course:${session}:${name}`;
/** Opens a course at the first of its chapters that says one of `words`; whether anything was closed over them. */
export function openCourse(session: string, name: string, chapters: readonly Chapter<ReactNode>[], project: string, says: (text: string) => boolean): boolean {
  const its = chapters.find((one) => says(wordsOfChapter(one, project, session)));
  if (its === undefined) return false;
  const names = [courseName(session, name), nameOf(session, its.key)];
  const closed = names.filter((one) => keptAt(one) !== true);
  for (const one of closed) keep(one, true);
  return closed.length > 0;
}

/** Brings a step into the part of the conversation that nothing covers, a third of the way down when it was not there. */
function bring(step: HTMLElement): void {
  const box = step.closest<HTMLElement>('.chat');
  if (box === null) return;
  showWithin(box, step);
  const its = step.getBoundingClientRect();
  const [roof, floor] = [clear(box).roof + 24, clear(box).floor - 24];
  if (its.top >= roof && Math.min(its.bottom, its.top + (floor - roof) / 2) <= floor) return;
  box.scrollTo({ top: box.scrollTop + its.top - roof - (floor - roof) / 3, behavior: 'instant' });
}

/** Goes to the step asked for once it is drawn: open there at once, without the time its opening takes. */
function useStep(course: RefObject<HTMLElement | null>): (id: string) => void {
  const [to, setTo] = useState<{ readonly id: string } | undefined>();
  useLayoutEffect(() => {
    const row = to === undefined ? undefined : course.current?.querySelector<HTMLElement>(`[data-step="${CSS.escape(to.id)}"]`);
    if (row === null || row === undefined) return;
    for (const one of course.current!.getAnimations({ subtree: true })) if (one.playState === 'running') one.finish();
    bring(row);
    row.querySelector<HTMLElement>('.step-line, .branch-line')?.focus({ preventScroll: true });
    row.classList.remove('arrived');
    void row.offsetWidth;
    row.classList.add('arrived');
  }, [to]);
  return (id) => setTo({ id });
}

interface CourseProps {
  readonly session: string;
  readonly project: string;
  /** Of the turn, for what of it is open. */
  readonly name: string;
  readonly chapters: readonly Chapter<ReactNode>[];
  /** How long it took, up to what follows it. */
  readonly ms: number | undefined;
}

export const Course = memo(function Course({ session, project, name, chapters, ms }: CourseProps) {
  const [open, setOpen] = useKept(courseName(session, name), false);
  const facts = useId();
  const box = useRef<HTMLDivElement>(null);
  const goTo = useStep(box);
  const calls = useMemo(() => chapters.flatMap((one) => one.calls), [chapters]);
  const ended = useEnded(session, calls);
  const squares = useMemo(() => squaresOf(chapters, SQUARES, ended), [chapters, ended]);
  const news = chapters.flatMap((one) => [...one.news.values()].flat());
  const failures = failuresOf(chapters, ended) + failedOf(news);
  const members = membersOf(chapters.flatMap(({ crews }) => crews.flat()));
  const go = ({ chapter, call, tone }: Square): void => {
    const { key, crews } = chapters[chapter]!;
    const crew = crews.find((one) => one.includes(call));
    if (crew !== undefined) keep(crewName(session, crew[0]!.id), false);
    if (tone === 'bad') keep(crew === undefined ? `step:${session}:${call.id}` : branchName(session, call.id), true);
    keep(nameOf(session, key), true);
    setOpen(true);
    goTo(call.id);
  };
  return (
    <div ref={box} className={open ? 'stretch course open' : 'stretch course'}>
      <div className="step-row course-line">
        <button type="button" className="stretch-line course-button" data-more="" aria-expanded={open} aria-labelledby={facts} ref={open ? undefined : holding(() => wordsOfCourse(chapters, project, session))} onClick={() => setOpen(!open)}>
          <Icon name="right" className="chev" />
        </button>
        <div className={calls.length > TOLD ? 'course-over' : 'course-over few'}>
          <Squares project={project} squares={squares} go={go} />
          <span className="course-facts" id={facts}>
            {calls.length === 0 ? (
              <span className="stretch-did course-did only">{lineOfEnded(news)}</span>
            ) : (
              <>
                {calls.length <= TOLD ? <span className="stretch-did course-did">{did(calls, project)}</span> : members === 0 ? null : <span className="step-time">{t('{n} 个成员', { n: members })}</span>}
                {failures === 0 ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
                <Refused calls={calls} project={project} />
                <span className="step-time">{t('{n} 步', { n: calls.length })}</span>
              </>
            )}
            {ms === undefined || ms < TIMED_MS ? null : <span className="step-time">{time(ms)}</span>}
          </span>
        </div>
      </div>
      <Fold open={open}>
        {() =>
          chapters.length === 1 && chapters[0]!.rows.length === 0 ? (
            <StepsBox name={courseName(session, name)}>
              <Inside session={session} project={project} chapter={chapters[0]!} />
            </StepsBox>
          ) : chapters.length === 1 ? (
            <Inside session={session} project={project} chapter={chapters[0]!} />
          ) : (
            <ol className="course-chapters">
              {chapters.map((chapter) => (
                <ChapterRow key={chapter.key} session={session} project={project} chapter={chapter} />
              ))}
            </ol>
          )
        }
      </Fold>
    </div>
  );
});
