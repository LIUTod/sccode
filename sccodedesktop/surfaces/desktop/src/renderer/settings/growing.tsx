/**
 * What the person tells every agent, and whether it keeps notes by itself, looks for the earlier sessions a new one is
 * about, and changes its own way of working (记忆). The switches belong to the areas `memory` and `growth`
 * (`session/requests/`); each is shown only while the service answers its request (an older service still running may
 * not).
 */

import { useEffect } from 'react';

import type { Response } from '@sccode/session/protocol';

import { Switch } from '../controls.tsx';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { showMemory } from '../panels.tsx';
import { causeOf } from '../problems.ts';
import { Part, Way } from '../sections.tsx';
import { actions, useStore } from '../store.ts';
import type { Asking } from '../client.ts';
import type { Control, Controls } from './controls.ts';
import { entryOf, type EntryId } from './entries.ts';
import { Row } from './parts.tsx';
import { Personal } from './personal.tsx';
import { sentBy } from './sent.ts';

interface Upkeep {
  readonly id: EntryId & ('keep' | 'lookBack' | 'grow');
  /** What asks how it stands, and what sets it; as plain data, so a host without them only says it has no such request. */
  readonly ask: object;
  readonly set: (on: boolean) => object;
  /** Whether it is on, from the answer; undefined when the answer is not one. */
  readonly on: (answer: Record<string, unknown>) => boolean | undefined;
}
const flagIn = (value: unknown, name: string): boolean | undefined => {
  const found = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return typeof found[name] === 'boolean' ? found[name] : undefined;
};
const UPKEEP: readonly Upkeep[] = [
  {
    id: 'keep',
    ask: { kind: 'memory-settings' },
    set: (on) => ({ kind: 'memory-settings', keep: on }),
    on: (answer) => flagIn(answer['memorySettings'], 'keep'),
  },
  {
    id: 'lookBack',
    ask: { kind: 'memory-settings' },
    set: (on) => ({ kind: 'memory-settings', look: on }),
    on: (answer) => flagIn(answer['memorySettings'], 'look'),
  },
  {
    id: 'grow',
    ask: { kind: 'growth' },
    set: (on) => ({ kind: 'growth-going', going: on }),
    // Paused by the person, or stopped by itself after changes that did not help: off either way, and on starts it again.
    on: (answer) => {
      const drafting = (answer['growth'] as { readonly drafting?: { readonly state?: string } } | undefined)?.drafting;
      return drafting?.state === undefined ? undefined : drafting.state === 'going';
    },
  },
];

/** What stops one from working as it is set, in the answer beside the flag. */
const problemIn = (answer: Record<string, unknown>): string | undefined => {
  for (const value of Object.values(answer)) {
    const problem = typeof value === 'object' && value !== null ? (value as { readonly problem?: unknown }).problem : undefined;
    if (typeof problem === 'string') return problem;
  }
  return undefined;
};

const state = live<{ readonly asked: boolean; readonly on: Readonly<Record<string, boolean>>; readonly found?: string | undefined; readonly refused?: string | undefined }>({ asked: false, on: {} });
async function refresh(): Promise<void> {
  const answers = await Promise.all(UPKEEP.map(async (one) => [one.id, (await actions.ask(one.ask as Asking)) as Response & Record<string, unknown>] as const));
  const on = UPKEEP.flatMap((one, at) => {
    const flag = one.on(answers[at]![1]);
    return flag === undefined ? [] : [[one.id, flag] as const];
  });
  state.set({ asked: true, on: Object.fromEntries(on), found: answers.map(([, answer]) => problemIn(answer)).find((problem) => problem !== undefined) });
}

/** Whether there is anything to show here: asked once, when first looked for. */
export function useGrowing(): boolean {
  useEffect(() => {
    if (!state.get().asked) void refresh();
  }, []);
  return state.use((now) => Object.keys(now.on).length > 0);
}

const toggle = (one: Upkeep): Control =>
  function Toggle({ query }) {
    const on = state.use((now) => now.on[one.id]);
    const settings = useStore((now) => now.settings);
    if (on === undefined) return null;
    const set = async (value: boolean): Promise<void> => {
      const answer = await actions.ask(one.set(value) as Asking);
      state.set({ refused: answer.ok ? undefined : answer.error });
      await refresh();
    };
    return (
      <Row id={one.id} query={query ?? ''} sent={sentBy(one.id, settings, on)}>
        <Switch label={t(entryOf(one.id).name)} on={on} onChange={(value) => void set(value)} />
      </Row>
    );
  };
/** The same setting beside what it does, in the memory window; what stopped it from being changed is said at the top. */
export function UpkeepSwitch({ id }: { readonly id: Upkeep['id'] }) {
  const on = state.use((now) => now.on[id]);
  useEffect(() => void refresh(), []);
  if (on === undefined) return null;
  const set = async (value: boolean): Promise<void> => {
    const answer = await actions.ask(UPKEEP.find((one) => one.id === id)!.set(value) as Asking);
    actions.fail(t('更改未生效'), answer.ok ? undefined : answer.error);
    await refresh();
  };
  return <Switch label={t(entryOf(id).name)} on={on} onChange={(value) => void set(value)} />;
}

export const growingControls = { keep: toggle(UPKEEP[0]!), lookBack: toggle(UPKEEP[1]!), grow: toggle(UPKEEP[2]!) } satisfies Controls;

export function Growing() {
  const there = useGrowing();
  const problem = state.use((now) => now.refused ?? now.found);
  const { keep: Keep, lookBack: LookBack, grow: Grow } = growingControls;
  // Either may have changed elsewhere since: in its own window, or stopped by itself.
  useEffect(() => void refresh(), []);
  return (
    <>
      <Personal />
      {problem === undefined ? null : (
        <p className="set-problem" role="alert">
          {causeOf(problem)}
        </p>
      )}
      {there ? (
        <>
          <Part name={t('Agent 笔记')} foot={t('使用本机或局域网模型的会话，笔记由该模型记录；之后整理笔记，或其他会话用到笔记时，会发送到当时使用的模型。')}>
            <Keep />
            <LookBack />
          </Part>
          <Part name={t('行为准则')}>
            <Grow />
          </Part>
        </>
      ) : null}
      <Part name={t('已保存的内容')}>
        <Way act="notes" name={t('查看 Agent 笔记')} onPress={() => showMemory('notes')} />
        <Way act="ways" name={t('查看行为准则')} onPress={() => showMemory('ways')} />
        <Way act="grown" name={t('查看进化清单')} onPress={() => showMemory('grown')} />
      </Part>
    </>
  );
}
