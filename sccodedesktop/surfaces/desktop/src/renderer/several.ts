/**
 * What is done to several sessions at once (`windows/sessions.tsx`): put away, removed, saved. One request each, so that
 * one that is refused does not hold up the others; what was not done is said with its reason, and what was done can be
 * undone where it can be.
 */

import type { SessionSummary } from '@sccode/session/protocol';

import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import { t } from './i18n.ts';
import { leftWords, removeEach, type Progress } from './picking.ts';
import { shortPath, showPlace, showWords } from './saved.ts';
import { getPrefs } from './prefs.ts';
import { actions, getState } from './store.ts';

const listedOr = async (kind: 'keep-session' | 'restore-session', session: string, rest: object = {}): Promise<string | undefined> => {
  const answer = await actions.ask({ kind, session, ...rest } as Parameters<typeof actions.ask>[0]);
  if (!('summary' in answer)) return failure(answer) ?? '';
  actions.listed(session, answer.summary);
  return undefined;
};

/** Puts them away, or takes them back into the list; answers whether any was. Undone, each is as it was, the pinned ones pinned. */
export async function archiveSessions(which: readonly SessionSummary[], archived: boolean, told: Progress = () => {}, undone: () => void = () => {}): Promise<boolean> {
  const its = which.filter((one) => (one.archived === undefined) === archived);
  const done: SessionSummary[] = [];
  let problem: string | undefined;
  for (const one of its) {
    const failed = await listedOr('keep-session', one.id, { archived });
    if (failed === undefined) told(done.push(one));
    else problem = failed;
  }
  actions.fail(t('更改未生效'), problem);
  if (done.length === 0) return false;
  const undo = async (): Promise<void> => {
    let bad: string | undefined;
    // The one pinned last is pinned last again: the order at the top is the same.
    for (const { id, pinned } of done.toSorted((a, b) => ((a.pinned ?? '') < (b.pinned ?? '') ? -1 : 1))) bad = (await listedOr('keep-session', id, { archived: !archived, ...(pinned === undefined ? {} : { pinned: true }) })) ?? bad;
    actions.fail(t('更改未生效'), bad);
    if (bad === undefined) actions.done(t('已撤销'));
    undone();
  };
  const n = done.length;
  actions.done(archived ? (n === 1 ? t('会话已归档') : t('已归档 {n} 个会话', { n })) : n === 1 ? t('会话已取消归档') : t('已取消归档 {n} 个会话', { n }), { act: { label: t('撤销'), run: () => void undo() } });
  return true;
}

/** Its tab goes; the sessions' window, open over it, stays over the one that comes to the front. */
function closeTab(session: string): void {
  const { active, panels } = getState();
  const over = active === session ? panels[active] : undefined;
  actions.close(session);
  if (over?.tool !== 'sessions' || getState().panels[getState().active]?.tool === 'sessions') return;
  actions.togglePanel('sessions');
  if (over.full) actions.toggleFull();
}

interface Removing {
  readonly told?: Progress | undefined;
  /** Some of them were taken back. */
  readonly back?: (() => void) | undefined;
  /** What goes on in them is stopped first: the person was asked. */
  readonly stop?: boolean | undefined;
  /** The only one is at work, and nothing was asked yet: asked now, in place of saying why it stays. */
  readonly ask?: (() => void) | undefined;
}
/** Moves them aside; their tabs go with them. Answers whether any was. */
export async function removeSessions(which: readonly SessionSummary[], { told = () => {}, back = () => {}, stop = false, ask }: Removing = {}): Promise<boolean> {
  let problem: string | undefined;
  const by: string[] = [];
  const { removed, left } = await removeEach(
    which.map((one) => one.id),
    async (session) => {
      const answer = await actions.ask({ kind: 'delete-session', session, ...(stop ? { stop: true } : {}) });
      if (!('removed' in answer)) {
        problem = failure(answer) ?? '';
        return undefined;
      }
      if (answer.removed) {
        actions.listed(session, undefined);
        if (getState().tabs.includes(session)) closeTab(session);
      } else by.push(...(answer.by ?? []).map((one) => t('「{title}」', { title: one.title === '' ? t('新会话') : one.title })));
      return answer;
    },
    told,
  );
  actions.fail(t('未能删除会话'), problem);
  const undo = {
    label: t('撤销'),
    run: () =>
      void (async () => {
        let bad: string | undefined;
        // What carries another on was removed before it, and comes back after it.
        for (const id of removed.toReversed()) bad = (await listedOr('restore-session', id)) ?? bad;
        actions.fail(t('未能恢复会话'), bad);
        if (bad === undefined) actions.done(t('已撤销'));
        back();
      })(),
  };
  const n = removed.length;
  if (which.length === 1 && left.length === 1) {
    const { why } = left[0]!;
    if (why === 'running' && ask !== undefined) ask();
    else if (why !== 'failed') actions.say(why === 'running' ? t('会话正在运行，停止后才能删除') : why === 'elsewhere' ? t('另一个 sccode 正在使用此会话，未删除') : t('{by} 由此会话继续而来，需先删除', { by: by.join(t('、')) }));
  } else if (n === 0) actions.say(t('未删除：{why}', { why: leftWords(left) }));
  else if (left.length > 0) actions.say(t('已删除 {n} 个会话，未删除：{why}', { n, why: leftWords(left) }), undo);
  else actions.done(n === 1 ? t('会话已删除') : t('已删除 {n} 个会话', { n }), { act: undo });
  return n > 0;
}

/** Each as a Markdown file in a folder the person chooses. `told` answering true ends it, with what is written so far. */
export async function exportSessions(which: readonly SessionSummary[], told: Progress = () => {}): Promise<void> {
  const folder = (await bridge.call('sessions.export-to')) as string | undefined;
  if (folder === undefined) return;
  let n = 0;
  let problem: string | undefined;
  for (const one of which) {
    const answer = await actions.ask({ kind: 'export', session: one.id, language: getPrefs().language });
    if ('markdown' in answer) {
      try {
        await bridge.call('sessions.export-file', answer.title ?? (one.title === '' ? t('新会话') : one.title), answer.markdown);
        n += 1;
      } catch (error) {
        // The folder takes no more: neither would it take the next.
        problem = error instanceof Error ? error.message : String(error);
        break;
      }
    } else problem = failure(answer) ?? '';
    if (told(n) === true) break;
  }
  actions.fail(t('未能导出'), problem, n === 0 ? t('会话未改变。') : t('已导出 {n} 个会话。', { n }));
  if (n > 0) actions.done(t('已导出 {n} 个会话到', { n }), { path: shortPath(folder), act: { label: showWords(), run: () => void showPlace(folder) } });
}
