/** Which files of instructions the model was told, and which were left out for their length. */

import { Fragment, useMemo, type ReactNode } from 'react';

import type { Told } from '@sccode/session/requests/work';
import { toldFiles } from '@sccode/session/toldfiles';

import { instructionsAt } from '../changed.ts';
import { t } from '../i18n.ts';
import { openFile } from '../projectfiles.ts';
import { nameIn } from '../review.ts';
import { shortPath, showPlace, showWords } from '../saved.ts';
import { own } from '../settings/instructions.ts';
import { openSettings } from '../settings/nav.ts';
import { useOwn } from '../settings/personal.tsx';
import type { SessionState } from '../store.ts';

/** The files of instructions the session was told, in their order, and those left out; each opens where it is read and changed. */
export function Instructed({ session, told }: { readonly session: SessionState; readonly told: Told }) {
  useOwn();
  const mine = own.use((now) => now.personal?.path);
  const { read, left } = useMemo(() => toldFiles(`${told.system}\n\n${told.here}`), [told]);
  if (read.length === 0 && left === undefined) return null;
  const inside = nameIn(session);
  const wayTo = (path: string): readonly [name: string, goes: string, go: () => void] =>
    ({
      settings: () => [shortPath(path), t('在设置中打开'), () => openSettings('memory', 'personal')] as const,
      project: () => [inside(path), t('在「文件」中打开'), () => openFile(session, inside(path))] as const,
      beside: () => [shortPath(path), showWords(), () => void showPlace(path)] as const,
      server: () => [path, '', () => undefined] as const,
    })[instructionsAt(path, session.project, mine)]();
  const links = (paths: readonly string[]): ReactNode =>
    paths.map((path, at) => {
      const [name, goes, go] = wayTo(path);
      return (
        <Fragment key={path}>
          {at === 0 ? null : ' · '}
          {goes === '' ? (
            <span>{name}</span>
          ) : (
            <button type="button" className="link quiet" title={`${path}\n${goes}`} onClick={go}>
              {name}
            </button>
          )}
        </Fragment>
      );
    });
  const [before, after] = left === undefined ? [] : t('合计超过 {most} 个字符，未读取：{paths}', { most: left.most.toLocaleString('en-US') }).split('{paths}');
  return (
    <div className="ctx-files" data-row="instructed">
      {read.length === 0 ? null : (
        <p>
          <span>{t('已读取的说明文件')}</span> {links(read)}
        </p>
      )}
      {left === undefined ? null : (
        <p>
          {before}
          {links(left.files)}
          {after}
        </p>
      )}
    </div>
  );
}
