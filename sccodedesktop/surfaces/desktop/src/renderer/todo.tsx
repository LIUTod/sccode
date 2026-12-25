/**
 * How far the work is, over the input: the list the model keeps of what its task takes (`session/todo.ts`). One line
 * while folded — how many are done, and the one it is at — and the whole list opened on a click. It stays while
 * anything on it is left, through later turns; with all of it done it folds as the turn ends, and goes with the next one.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { todoIn } from '@sccode/session/todo';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { transcriptOf } from './steady.ts';
import { useStore, type Line } from './store.ts';

const NONE: readonly Line[] = [];
/** Whether the person last had the list open: kept from one session to the next. */
let opened = false;

export function TodoStrip({ id }: { readonly id: string }) {
  const lines = useStore((state) => state.sessions[id]?.lines ?? NONE);
  const running = useStore((state) => state.sessions[id]?.running === true);
  const todo = useMemo(() => todoIn(transcriptOf(lines)), [lines]);
  /** All of it done and the turn over: it folds to its line, so that the answer is not behind it. */
  const over = todo !== undefined && !running && todo.done === todo.items.length;
  const [open, setOpen] = useState(opened && !over);
  const list = useRef<HTMLUListElement>(null);
  const at = todo?.items.findIndex((item) => item.state === 'doing') ?? -1;
  // Opened, the one it is at is in view.
  useEffect(() => {
    if (open) list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);
  useEffect(() => setOpen(opened && !over), [over]);
  if (todo === undefined) return null;
  const all = todo.items.length;
  const now = todo.items.find((item) => item.state === 'doing') ?? todo.items.find((item) => item.state === 'todo');
  return (
    <section className={open ? 'todo open' : 'todo'} aria-label={t('待办')}>
      <button
        type="button"
        className="todo-head on-line"
        aria-expanded={open}
        onClick={() => {
          if (!over) opened = !open;
          setOpen(!open);
        }}
      >
        <svg className="todo-ring" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" />
          <circle className="done" cx="10" cy="10" r="7.5" pathLength="100" strokeDasharray={`${String((todo.done / all) * 100)} 100`} />
        </svg>
        <b>{t('待办')}</b>
        <span className="num">
          {todo.done}/{all}
        </span>
        <span className="now">{now === undefined ? t('已全部完成') : now.text}</span>
        <Icon name="down" className="chev" />
      </button>
      <div className="todo-fold">
        <ul ref={list}>
          {todo.items.map((item, n) => (
            <li key={n} data-state={item.state}>
              <span className={item.state === 'done' ? 'task-mark done' : item.state === 'doing' ? `task-mark doing${running ? ' live' : ''}` : 'task-mark'} role="img" aria-label={item.state === 'done' ? t('已完成') : item.state === 'doing' ? t('进行中') : t('未开始')}>
                {item.state === 'done' ? <Icon name="check" /> : null}
              </span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
