/**
 * The window's part in the system around it: it says how the work stands when that changes, opens the
 * place the tray or the main process names, and says what quitting does to what runs or waits before it is done.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { taskName } from '@sccode/session/titles';

import { cardsOf } from './answering.ts';
import { bench, coming } from './bench.ts';
import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { getPrefs, usePref } from './prefs.ts';
import { openSettings } from './settings/nav.ts';
import { openSmall } from './small.tsx';
import { atWork, standingOf } from './standing.ts';
import { actions, getState, useStore } from './store.ts';
import { programs, terms, type TerminalView } from './terminals.ts';
import { soon } from './when.ts';

/** The most programs named before quitting. */
const NAMED = 3;
const namesOf = (all: readonly TerminalView[]): string => {
  const names = all.slice(0, NAMED).map((one) => t('{n} 号终端 · {name}', { n: one.n, name: one.name.replace(/\s+/g, ' ') }));
  return all.length > NAMED ? t('{names} 等 {n} 项', { names: names.join(t('、')), n: all.length }) : names.join(t('、'));
};

/** Nothing is known to be at work while the service is away. */
const STILL = {};
const useReached = (): boolean => useStore((state) => state.connected && !state.hostDown);

export function Desk() {
  const [quitting, setQuitting] = useState<{ readonly stays: boolean } | undefined>();
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  const reached = useReached();
  const known = bench.use((now) => now.doing);
  const doing = reached ? known : STILL;
  const inTerminals = terms.use((now) => programs(now.all).length);
  const language = getPrefs().language;
  const [counted, nextToo] = [usePref('trayCount'), usePref('trayNext')];
  const schedules = bench.use((now) => now.schedules);
  // The next one's time is said by its day: said again when that is another.
  const today = bench.use((now) => now.usage?.days.at(-1)?.day);
  const next = useMemo(() => {
    const first = nextToo ? coming(schedules)[0] : undefined;
    return first === undefined ? undefined : { title: taskName(first), at: soon(first.next).at };
  }, [schedules, nextToo, today, language]);
  // A title is read when the list of sessions or what waits changes, not while words stream into a session.
  const standing = useMemo(() => JSON.stringify({ ...standingOf(getState(), doing), counted, next, programs: reached ? inTerminals : 0, language }), [summaries, questions, doing, counted, next, reached, inTerminals, language]);
  useEffect(() => void bridge.call('platform.state', JSON.parse(standing)), [standing]);
  useEffect(() => {
    const stops = [
      bridge.on('platform.open', (id) => void actions.open(String(id))),
      bridge.on('platform.new', () => void actions.newSession()),
      bridge.on('platform.settings', () => openSettings()),
      bridge.on('platform.small', (how) => openSmall((how as { up?: unknown }).up === true)),
      bridge.on('platform.quitting', (how) => setQuitting({ stays: (how as { stays?: unknown }).stays === true })),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
  return quitting === undefined ? null : <Quit stays={quitting.stays} onClose={() => setQuitting(undefined)} />;
}

/** What happens to each thing under way. It closes by itself once nothing is left to say: then quitting is only a click. */
function Quit({ stays, onClose }: { readonly stays: boolean; readonly onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const waiting = useStore((state) => cardsOf(state.questions).length);
  const reached = useReached();
  const running = bench.use((now) => atWork(reached ? now.doing : STILL).running);
  const jobs = bench.use((now) => atWork(reached ? now.doing : STILL).jobs);
  const goals = bench.use((now) => atWork(reached ? now.doing : STILL).goals);
  const later = bench.use((now) => atWork(reached ? now.doing : STILL).later);
  const terminals = terms.use((now) => now.all);
  const typed = reached ? programs(terminals) : [];
  const [schedules, setSchedules] = useState(0);
  useEffect(() => {
    // Drawn: the main process, which quits without the word when no page says it, waits for the person now.
    void bridge.call('platform.asking');
    void actions.ask({ kind: 'schedules' }).then((answer) => 'schedules' in answer && setSchedules(answer.schedules.filter((one) => one.next !== undefined).length));
  }, []);
  // The keys are its own as soon as it is there, not once it has been drawn: on a slow computer one pressed in between
  // would go to what is under it, an approval say.
  useLayoutEffect(() => {
    const before = document.activeElement;
    panel.current?.querySelector<HTMLElement>('.btn.primary')?.focus();
    const keys = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        // This one only: a small window under it stays.
        event.stopImmediatePropagation();
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab') return;
      const all = [...(panel.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const at = all.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      all[(at + (event.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const lines = [
    { dot: 'running', n: running, what: t('运行中 {n} 个会话', { n: running }), then: stays ? t('在后台继续运行') : t('在后台完成当前一轮后退出') },
    { dot: 'running', n: jobs, what: t('后台命令：{n} 个会话', { n: jobs }), then: stays ? t('在后台继续运行') : t('在后台运行到命令结束后退出') },
    { dot: 'running', n: typed.length, what: t('终端中运行的程序 {n} 个', { n: typed.length }), then: stays ? t('在后台继续运行') : t('退出后结束：{names}', { names: namesOf(typed) }) },
    { dot: 'waiting', n: waiting, what: t('待处理 {n} 项', { n: waiting }), then: t('退出 10 秒后仍未处理：需要批准的操作不执行，问题记为无人回答') },
    { dot: 'missed', n: stays ? 0 : goals, what: t('目标 {n} 个', { n: goals }), then: t('退出后不开始新的一轮，下次打开 sccode 时继续') },
    { dot: 'missed', n: stays ? 0 : later, what: t('等待自动继续 {n} 个', { n: later }), then: t('下次打开 sccode 时继续') },
    { dot: 'missed', n: schedules, what: t('定时任务 {n} 个', { n: schedules }), then: stays ? t('在后台按时执行') : t('下次打开 sccode 前不执行；错过超过 12 小时的不再补做') },
  ].filter((line) => line.n > 0);
  return (
    <div className="modal" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-panel quit" role="alertdialog" aria-modal="true" aria-labelledby="quit-title" aria-describedby="quit-lines" ref={panel}>
        <div className="panel-head">
          <span className="panel-title" id="quit-title">
            {t('退出 sccode')}
          </span>
          <button type="button" className="icon" aria-label={t('关闭')} title={t('关闭')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="panel-body">
          <ul className="list" id="quit-lines">
            {lines.map((line) => (
              <li className="block" key={line.what}>
                <span className="slot">
                  <i className={`dot still ${line.dot}`} />
                </span>
                <div className="body">
                  <strong>{line.what}</strong>
                  <span className="why">{line.then}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" className="btn quiet" onClick={onClose}>
              {t('取消')}
            </button>
            <button type="button" className="btn primary" onClick={() => void bridge.call('platform.quit')}>
              {t('退出')}
            </button>
          </div>
          {stays ? null : <p className="hint">{t('开启「{name}」后，退出只关闭窗口：任务在后台继续运行，定时任务按时执行。', { name: t('关闭窗口后继续运行') })}</p>}
        </div>
      </div>
    </div>
  );
}
