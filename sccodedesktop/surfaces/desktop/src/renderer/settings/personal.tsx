/**
 * The person's own instructions for every agent, as the one file they are: where it is and how it stands, and its
 * words, changed where they are read. When they are written, and over what: `instructions.ts`.
 */

import { useEffect, useState } from 'react';

import { bridge } from '../bridge.ts';
import { Difference } from '../difference.tsx';
import { ended } from '../editing.ts';
import { t } from '../i18n.ts';
import { causeOf } from '../problems.ts';
import { showPlace, showWords } from '../saved.ts';
import { Part } from '../sections.tsx';
import { Clash, whyFixed, whySaid } from '../windows/onefile.tsx';
import { both, discard, look, own, save, standing, textOf, type, useDraft } from './instructions.ts';
import { Path, sizeOf, Stands, usePointed } from './parts.tsx';
import { shortPath } from './paths.ts';

const counted = (n: number): string => n.toLocaleString('en-US');

/** Whether there is a place for them: asked once, when first looked for. */
export function useOwn(): boolean {
  useEffect(() => {
    if (!own.get().asked) void look();
  }, []);
  return own.use((now) => now.personal !== undefined);
}

export function Personal() {
  const { personal, busy, saved, failed } = own.use((now) => now);
  const draft = useDraft(personal?.path ?? '');
  const box = usePointed<HTMLDivElement>('personal');
  /** The two versions are shown instead of the words. */
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    own.set({ saved: false });
    // What the window went with before it was written, if the file is still what it was begun from.
    void look().then(() => save());
    const again = (): void => void look();
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener('focus', again);
      void save();
    };
  }, []);
  const state = draft === undefined || personal === undefined ? undefined : standing(draft, personal);
  const clash = state?.is === 'moved' ? state : undefined;
  const parted = clash !== undefined || state?.is === 'gone';
  useEffect(() => {
    if (!parted) setComparing(false);
  }, [parted]);
  if (personal === undefined) return null;

  const { path, file, problem, most } = personal;
  const text = textOf(personal, draft);
  // With something typed, its words stay in the field whatever became of the file.
  const shown = draft !== undefined || (problem === undefined && (file === undefined || file.text !== undefined));
  const why =
    problem !== undefined
      ? t('无法读取该文件：{error}', { error: causeOf(problem) })
      : draft !== undefined || file === undefined || file.hash !== undefined
        ? undefined
        : file.text !== undefined
          ? whyFixed({ why: 'encoding' })
          : file.big === true
            ? t('文件过大（{size}），不显示内容。', { size: sizeOf(file.bytes) })
            : t('二进制文件，不支持预览。');
  const compared = comparing && clash?.theirs !== undefined && draft !== undefined;
  return (
    <Part name={t('给 Agent 的说明')} foot={t('在所有项目中生效：新会话直接使用，进行中的会话会收到修改。其他使用此文件的 Agent 也会读取。停止输入后自动保存。')} bare>
      <div className="personal" data-row="personal" ref={box}>
        <div className="personal-head on-line">
          <Path path={shortPath(path, bridge.platform)} whole={path} />
          {busy ? <Stands how="busy">{t('正在保存…')}</Stands> : draft !== undefined ? null : saved ? <Stands how="ok">{t('已保存')}</Stands> : file === undefined && problem === undefined ? <span className="muted small">{t('尚未创建')}</span> : null}
          {file === undefined && problem === undefined ? null : (
            <button type="button" className="btn quiet small" data-act="show-own" onClick={() => void showPlace(path)}>
              {showWords()}
            </button>
          )}
        </div>
        {!parted ? null : <Clash gone={state?.is === 'gone'} state={clash} compared={compared} busy={busy} atOnce onCompare={() => setComparing(!compared)} onBoth={() => void both()} onMine={() => void save(true)} onTheirs={discard} />}
        {failed === undefined ? null : (
          <p className="personal-said">
            <Stands how="bad">{whySaid(failed, file === undefined ? undefined : { ...file, changed: 0 })}</Stands>
            <button type="button" className="link" onClick={() => void save()}>
              {t('重试')}
            </button>
          </p>
        )}
        {compared ? (
          <div className="personal-sides">
            <Difference before={ended(clash.theirs)} after={ended(draft.text)} path={path} compact />
          </div>
        ) : !shown ? null : (
          <textarea
            className="personal-text"
            aria-label={t('给 Agent 的说明')}
            placeholder={t('例如：回答使用简体中文；提交说明使用英文')}
            spellCheck={false}
            readOnly={why !== undefined && draft === undefined}
            value={text}
            onChange={(event) => type(event.target.value, (event.nativeEvent as InputEvent).isComposing)}
            onCompositionEnd={(event) => type(event.currentTarget.value)}
            onBlur={() => void save()}
          />
        )}
        {why === undefined ? null : <p className="personal-said">{why}</p>}
        {text.length <= most ? null : (
          <p className="personal-said">
            <Stands how="wait">{t('共 {n} 个字符，会话最多读取 {most} 个', { n: counted(text.length), most: counted(most) })}</Stands>
          </p>
        )}
      </div>
    </Part>
  );
}
