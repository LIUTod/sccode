/**
 * What is pressed in a repository (a commit, a push, a branch, a copy) has git run what the repository names: hooks,
 * commands in its settings. Those that came or changed since an agent first worked there are run only once the person
 * has seen them (`session/programs.ts`): the service did nothing and named them, they are shown here, and let through,
 * the same is asked again.
 */

import { useMemo } from 'react';
import { createPortal } from 'react-dom';

import type { Unknown } from '@sccode/session/requests/changes';

import { Confirm } from './floating.tsx';
import { nameOf } from './found.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions } from './store.ts';

type Asked = Parameters<typeof actions.ask>[0];
type Answered = Awaited<ReturnType<typeof actions.ask>>;
interface Question {
  readonly unknown: Unknown;
  readonly answer: (yes: boolean) => void;
}
const area = live<{ readonly question?: Question | undefined }>({});

const unknownIn = (answer: Answered): Unknown | undefined => ('did' in answer ? answer.did : 'copyDid' in answer ? answer.copyDid : 'requested' in answer ? answer.requested : undefined)?.unknown;

/** Asks for something the person pressed. Not let through, the answer is the refusal (`why: 'programs'`), of which nothing is left to say. */
export async function pressed(request: Asked): Promise<Answered> {
  for (;;) {
    const answer = await actions.ask(request);
    const unknown = unknownIn(answer);
    if (unknown === undefined) return answer;
    const yes = await new Promise<boolean>((resolve) => {
      area.get().question?.answer(false);
      area.set({ question: { unknown, answer: resolve } });
    });
    if (!yes) return answer;
    const let_ = await actions.ask({ kind: 'repository-do', project: unknown.project, act: { what: 'allow', marks: unknown.named.map(({ mark }) => mark) } });
    if (!let_.ok) return let_;
  }
}

const WIDTH = 440;

export function Programs() {
  const question = area.use((now) => now.question);
  // In the menu or the box it was pressed in: opened outside of it, it would close that one.
  const host = useMemo(() => [...document.querySelectorAll<HTMLElement>('[popover="auto"]:popover-open')].at(-1) ?? document.body, [question]);
  if (question === undefined) return null;
  const { unknown, answer } = question;
  const end = (yes: boolean): void => {
    answer(yes);
    area.set((now) => (now.question === question ? { question: undefined } : {}));
  };
  return createPortal(
    <Confirm
      at={{ x: (window.innerWidth - Math.min(WIDTH, window.innerWidth - 16)) / 2, y: Math.round(window.innerHeight * 0.2) }}
      title={t('仓库的钩子或设置有变化')}
      text={t('此操作会用到以下内容。这些内容在 Agent 开始处理「{name}」后新增或改动，可能由 Agent 写入。允许后，内容不变则不再询问。', { name: nameOf(unknown.project) })}
      yes={t('允许并继续')}
      harmless
      className="programs"
      onYes={() => end(true)}
      // It closes on a yes too, just before saying so.
      onClose={() => queueMicrotask(() => end(false))}
    >
      <ul tabIndex={0} aria-label={t('有变化的钩子和设置')}>
        {unknown.named.map(({ name, is, mark }) => (
          <li key={mark}>
            <span>{name}</span>
            {is === '' ? null : <pre>{is}</pre>}
          </li>
        ))}
      </ul>
    </Confirm>,
    host,
  );
}
