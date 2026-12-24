/**
 * A merge that stopped, settled at one place: the lines of one side, of the other, or of both stay.
 * The file is written as if the person had typed it (`save-file`), over what it is at that moment; that the whole file
 * is settled is said apart from it (`pulling.tsx`).
 */

import { useState, type ReactNode } from 'react';

import { toEdit } from '@sccode/session/textfile';

import { settled, type Conflict, type Way } from './diff.ts';
import { phrase, t } from './i18n.ts';
import { bridge } from './bridge.ts';
import { wantFile, wroteFile, type FileView } from './projectfiles.ts';
import { actions, type SessionState } from './store.ts';

const WAYS: readonly { readonly way: Way; readonly label: string; readonly done: string }[] = [
  { way: 'ours', label: phrase('采用当前更改'), done: phrase('已采用当前更改') },
  { way: 'theirs', label: phrase('采用传入更改'), done: phrase('已采用传入更改') },
  { way: 'both', label: phrase('保留双方更改'), done: phrase('已保留双方更改') },
];

type Of = Pick<SessionState, 'id' | 'project'>;
/** Writes the file as `next` makes it of its lines now. What it was and which contents it is since; undefined: it was not written, and that was said. */
async function write({ id, project }: Of, path: string, next: (lines: readonly string[]) => readonly string[] | undefined): Promise<{ readonly was: string; readonly hash: string } | undefined> {
  const failed = (why: string): undefined => void actions.fail(t('未能修改文件'), why);
  try {
    const view = (await bridge.call('changes.read', project, path)) as FileView;
    if (view.text === undefined || view.hash === undefined) return failed(t('文件不是文本，或编码未知'));
    const was = toEdit(view.text);
    const lines = next(was.split('\n'));
    if (lines === undefined) return failed(t('这一段之后又有修改'));
    const text = lines.join('\n');
    const answer = await actions.ask({ kind: 'save-file', session: id, path, text, was: view.hash });
    if (!('edited' in answer)) return failed('error' in answer ? answer.error : '');
    const { hash, why, said } = answer.edited;
    if (why !== undefined || hash === undefined) return failed(why === 'changed' || why === 'gone' ? t('这一段之后又有修改') : (said ?? ''));
    wroteFile(project, path, { ...view, text, hash });
    void wantFile(project, path);
    actions.fail(t('未能修改文件'), undefined);
    return { was, hash };
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
}

async function settle(session: Of, path: string, conflict: Conflict, way: Way, done: string): Promise<void> {
  const wrote = await write(session, path, (lines) => settled(lines, conflict, way));
  if (wrote === undefined) return;
  // Back again only while the file is as this left it.
  const back = async (): Promise<void> => {
    const now = (await bridge.call('changes.read', session.project, path).catch(() => undefined)) as FileView | undefined;
    if (now?.hash !== wrote.hash) return actions.fail(t('未能修改文件'), t('之后又有修改'));
    if ((await write(session, path, () => wrote.was.split('\n'))) !== undefined) actions.done(t('已恢复冲突内容'), { path });
  };
  actions.done(t(done), { path, act: { label: t('撤销'), run: () => void back() } });
}

/** The three ways, beside a conflict's first mark. */
export function Settling({ session, path, conflict }: { readonly session: Of; readonly path: string; readonly conflict: () => Conflict | undefined }): ReactNode {
  const [doing, setDoing] = useState(false);
  const press = async (way: Way, done: string): Promise<void> => {
    const its = conflict();
    if (its === undefined) return;
    setDoing(true);
    await settle(session, path, its, way, done);
    setDoing(false);
  };
  return (
    <span className="settling" role="group" aria-label={t('解决此处冲突')}>
      {WAYS.map(({ way, label, done }) => (
        <button key={way} type="button" className="link" data-way={way} disabled={doing} onClick={() => void press(way, done)}>
          {t(label)}
        </button>
      ))}
    </span>
  );
}
