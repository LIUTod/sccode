/** What can be brought in: conversations had elsewhere (`importsessions.tsx`), and what the earlier app was set up with (`importsetup.tsx`), its notes and its skills. */

import { useState } from 'react';

import { useAnswer } from '../answer.ts';
import { Waiting } from '../controls.tsx';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { Part } from '../sections.tsx';
import { actions } from '../store.ts';
import { broughtIn } from './came.ts';
import { ImportSessions } from './importsessions.tsx';
import { ImportSetup } from './importsetup.tsx';
import { usePointed } from './parts.tsx';

const NONE = [] as const;

/** What came of the notes and skills, while the window is open. */
const brought = live<{ readonly grown?: string | undefined; readonly problem?: string | undefined }>({});

export function Import() {
  const found = useAnswer(() => actions.ask({ kind: 'import-sources' }), (answer) => ('sources' in answer ? answer : undefined));
  const { grown, problem } = brought.use((now) => now);
  const [taking, setTaking] = useState(false);
  const box = usePointed<HTMLDivElement>('import');
  if (found === null) return <Waiting />;
  const bringGrown = async (): Promise<void> => {
    setTaking(true);
    const answer = await actions.ask({ kind: 'import-grown' });
    setTaking(false);
    brought.set({ grown: undefined, problem: undefined, ...broughtIn(answer) });
  };
  return (
    <div className="set-stack" ref={box} data-row="import">
      <p className="set-text">{t('只读取，不改动原文件；已存在的内容不重复导入。')}</p>
      <ImportSetup />
      <ImportSessions sources={found?.sources ?? NONE} />
      <Part name={t('笔记和技能')}>
        <p className="set-text within">{t('旧 SC 的笔记和技能格式相同，按原样导入。')}</p>
        {problem === undefined ? null : (
          <p className="set-hint bad" role="alert">
            {t('未能导入：{why}', { why: problem })}
          </p>
        )}
        {grown === undefined ? (
          <div className="set-foot">
            <button type="button" className="btn quiet small" disabled={taking} onClick={() => void bringGrown()}>
              {taking ? t('正在导入…') : t('导入笔记和技能')}
            </button>
          </div>
        ) : (
          <p className="imp-grown" role="status">
            <i className="dot ok still" />
            <span>{grown}</span>
            <button type="button" className="link" onClick={() => toggleSmallWindow('grown')}>
              {t('查看变更记录')}
            </button>
          </p>
        )}
      </Part>
    </div>
  );
}
