/** What holds for a scheduled task, as one sentence whose words are changed where they stand: of one that is there, and of a new one. */

import { useEffect, type ReactNode } from 'react';

import { amountOf, budgetWords, grouped } from '../amounts.ts';
import { everyOf, everyWords } from '../every.ts';
import { chooseThere } from '../farchoose.ts';
import { folderNames } from '../historyrows.ts';
import { sentences, t } from '../i18n.ts';
import { MODES } from '../modes.ts';
import type { Word } from '../sentence.tsx';
import { useShutIn } from '../shutin.ts';
import { actions, useStore } from '../store.ts';
import type { Draft, RunMode } from '../taskdrafts.ts';
import { localZone, zoneName } from '../zones.ts';

const RUN_MODES: readonly RunMode[] = ['ask', 'read-only'];
const OTHER = '\u0000other';
const THERE = '\u0000there';

/** What a run may do while nobody is there: what would be asked about is not done. */
const alone = (mode: RunMode, shutIn: boolean): string =>
  mode === 'read-only'
    ? shutIn
      ? t('只读取文件、运行不写入的命令，不做修改。')
      : t('只读取文件，不做修改，也不运行命令。')
    : sentences(shutIn ? t('可修改项目内的文件、运行命令。') : t('可修改项目内的文件、运行命令；本机没有沙箱，命令可写入项目外。'), t('需要批准的操作不执行，留待处理。'));

/** Said under the sentence: what its runs may do with nobody there. */
export function Alone({ mode }: { readonly mode: RunMode }) {
  const shutIn = useShutIn();
  return (
    <p className="task-alone">
      {t('运行时无人值守')}
      {t('：')}
      {alone(mode, shutIn)}
    </p>
  );
}

/** When it runs, as its word says it: with the time zone where that is not this computer's. */
export function whenWords({ every, timeZone }: Pick<Draft, 'every' | 'timeZone'>): string {
  const written = everyOf(every);
  if (written === undefined) return t('时间尚未填写完整');
  return timeZone === localZone() ? everyWords(written) : t('{when}，{zone}', { when: everyWords(written), zone: zoneName(timeZone) });
}
/** The same, told from every other time: two rules, or two time zones, can be said with the same words. */
export function whenWhole({ every, timeZone }: Pick<Draft, 'every' | 'timeZone'>): string {
  const written = everyOf(every);
  return t('{when}，{zone}', { when: written === undefined ? whenWords({ every, timeZone }) : written.kind === 'rule' ? written.rule : everyWords(written), zone: timeZone });
}
export const modeWords = (mode: RunMode): string => t(MODES[mode].name);

/** The projects one can be in, each by its name among the others; `gone`: those whose folder is not there. */
export function useProjects(project: string): { readonly called: (path: string) => string; readonly gone: ReadonlySet<string>; readonly paths: readonly string[] } {
  const views = useStore((state) => state.projectViews);
  useEffect(() => void actions.refreshProjects(), []);
  const paths = [...new Set([...views.map((one) => one.path), project])].filter((path) => path !== '');
  const names = folderNames(paths);
  return { called: (path) => names.get(path) ?? path, gone: new Set(views.flatMap((one) => (one.there ? [] : [one.path]))), paths };
}

/** The words of its sentence. `when`: what opens at the first one. `wrong`: what is said at a word that cannot stay so. */
export function useWords(draft: Draft, { opens, put, wrong = {} }: { readonly opens: (close: () => void) => ReactNode; readonly put: (to: Partial<Draft>) => void; readonly wrong?: { readonly when?: string | undefined; readonly project?: string | undefined } }): Readonly<Record<string, Word>> {
  const { called, gone, paths } = useProjects(draft.project);
  const pick = async (value: string): Promise<void> => {
    const project = value === OTHER ? await actions.addProject() : value === THERE ? await chooseThere() : value;
    if (project !== undefined && project !== draft.project) put({ project });
  };
  const budget = amountOf(draft.budget);
  return {
    when: { label: t('运行时间'), shown: whenWords(draft), wrong: wrong.when, opens },
    project: {
      label: t('所在项目'),
      value: draft.project,
      wrong: gone.has(draft.project) ? t('文件夹不存在，需选择其他项目') : wrong.project,
      ...(draft.project === '' ? { shown: t('选择项目') } : {}),
      options: [...paths.map((path) => ({ value: path, name: called(path), ...(gone.has(path) ? { note: t('文件夹不存在') } : {}) })), { value: OTHER, name: t('选择其他文件夹…') }, { value: THERE, name: t('选择服务器上的文件夹…') }],
      onChange: (value) => void pick(value),
    },
    mode: { label: t('权限'), value: draft.mode, options: RUN_MODES.map((value) => ({ value, name: modeWords(value) })), onChange: (mode) => put({ mode: mode as RunMode }) },
    budget: {
      label: t('每次的用量上限（token）'),
      shown: budget === undefined ? draft.budget : budgetWords(budget),
      typed: draft.budget,
      hint: t('达到上限即停止。'),
      refuse: (typed) => (amountOf(typed) === undefined ? t('填写 token 数，例如 200,000') : undefined),
      onChange: (typed) => put({ budget: grouped(amountOf(typed)!) }),
    },
  };
}
/** The whole of it. */
export const taskSays = (): string => t('{when}在{project}中运行，权限{mode}，每次最多{budget}。');
