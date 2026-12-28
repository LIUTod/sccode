/**
 * What is written of notes and not saved (`notedrafts.ts`), where it is not open on the page in front: a line for each
 * over the notes, to go on with it or to let go of it. And what was written of a note that is there no more: open at
 * the top of its place.
 */

import { t } from '../i18n.ts';
import { keepNoteDraft, type KeptNote, type Stood } from '../notedrafts.ts';
import { bare } from '../notesrows.ts';
import { Editing } from './notelist.tsx';

/** `onGo`: gone on with. */
export const Unsaved = ({ kept, onGo }: { readonly kept: readonly KeptNote[]; readonly onGo: (one: KeptNote) => void }) =>
  kept.map(({ key, draft }) => {
    const note = bare(draft.text.replace(/\s+/g, ' ').trim());
    return (
      <div key={key} className="task-draft" data-draft={key === '' ? 'new' : 'edit'}>
        <span className="ell" title={note}>
          {draft.line === undefined ? t('未保存的新笔记：{note}', { note }) : t('未保存的修改：{note}', { note })}
        </span>
        <button type="button" className="link" data-act="go-on" onClick={() => onGo({ key, draft })}>
          {t('继续填写')}
        </button>
        <button type="button" className="link quiet" data-act="let-go" onClick={() => keepNoteDraft(key, undefined)}>
          {t('放弃')}
        </button>
      </div>
    );
  });

export const Lost = ({ stood, onDone }: { readonly stood: readonly Stood[]; readonly onDone: () => void }) => (
  <ul className="mem-list" aria-label={t('有未保存的修改')}>
    {stood.map(({ key, draft, about }) => (
      <li key={key} className="mem-note open" data-line={draft.line} data-lost="">
        <Editing about={about} entry={{ line: draft.line ?? '', text: draft.was ?? '', kind: draft.kind }} kept={{ key, draft }} lost onDone={onDone} />
      </li>
    ))}
  </ul>
);
