/** What can be done to a session from a list, opened or not: named, pinned, saved, carried on, brought back. To several: `several.ts`. */

import { failure } from './client.ts';
import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { copyText } from './copying.tsx';
import { saidSaved } from './saved.ts';
import { getPrefs } from './prefs.ts';
import { actions } from './store.ts';

type Keep = { readonly title?: string; readonly pinned?: boolean };

export async function keep(session: string, change: Keep): Promise<void> {
  const answer = await actions.ask({ kind: 'keep-session', session, ...change });
  if ('summary' in answer) actions.listed(session, answer.summary);
  else actions.fail(t('更改未生效'), failure(answer));
}

async function markdownOf(session: string): Promise<string | undefined> {
  const answer = await actions.ask({ kind: 'export', session, language: getPrefs().language });
  if ('markdown' in answer) return answer.markdown;
  actions.fail(t('未能导出'), failure(answer), t('会话未改变。'));
  return undefined;
}

/** Saved as Markdown where the person chooses. */
export async function exportOne(session: string, title: string): Promise<void> {
  const markdown = await markdownOf(session);
  if (markdown === undefined) return;
  const path = await bridge.saveText(`${title.slice(0, 60) || session}.md`, markdown);
  if (path !== undefined) saidSaved(path);
}

export async function copyOne(session: string): Promise<void> {
  const markdown = await markdownOf(session);
  if (markdown === undefined) return;
  await copyText(markdown);
  actions.done(t('已复制为 Markdown'));
}

/** A new session carrying this one on from where it stands. */
export async function carryOn(session: string, turn: number): Promise<void> {
  const answer = await actions.ask({ kind: 'fork', session, turn });
  if ('forked' in answer) await actions.open(answer.forked);
  else actions.fail(t('未能另开会话'), failure(answer));
}

export async function restore(session: string): Promise<void> {
  const answer = await actions.ask({ kind: 'restore-session', session });
  if ('summary' in answer) actions.listed(session, answer.summary);
  else actions.fail(t('未能恢复会话'), failure(answer));
}
