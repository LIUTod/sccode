/**
 * The side question's card, over the input: the question, its answer as it comes, and those that
 * followed; a Stop of its own, the session's staying where it is; at the foot what it took and read, and what can be
 * done with it: into the input as a quote, copied, made a session of its own. Escape closes it.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';

import type { CallView } from '@sccode/session/transcript';
import { stretch } from '@sccode/session/words';

import { asides, useTalk } from './asides.ts';
import { asideView, type AsideView } from './asideview.ts';
import { AgentWords } from './conversation.tsx';
import { keepAtEnd } from './follow.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { addQuote, draftOf, focusInput, keepDraft } from './inputs.ts';
import { copyText } from './copying.tsx';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { useSeconds } from './still.ts';
import { useStore } from './store.ts';

/** Until its first word: what it is doing, and for how long, so it is not taken for stuck. */
function Waiting({ calls, project, thinking }: { readonly calls: readonly CallView[]; readonly project: string; readonly thinking: boolean }) {
  const [began] = useState(() => performance.now());
  useSeconds();
  const seconds = Math.floor((performance.now() - began) / 1000);
  return (
    <p className="aside-doing">
      <i className="spin" />
      <span>{calls.length > 0 ? stretch(calls, project, getPrefs().language, true) : thinking ? t('思考中') : t('正在回答')}</span>
      {seconds < 1 ? null : <span className="num">{t('{n} 秒', { n: seconds })}</span>}
    </p>
  );
}

const Question = memo(function Question({ one, project, thinking, session }: { readonly one: AsideView['questions'][number]; readonly project: string; readonly thinking: boolean; readonly session: string }) {
  const running = one.state === 'running';
  return (
    <section className="aside-one">
      <p className="aside-q">{one.text}</p>
      {one.calls.length > 0 && (one.answer !== '' || !running) ? <p className="aside-steps">{stretch(one.calls, project, getPrefs().language, false)}</p> : null}
      {one.answer !== '' ? <AgentWords text={one.answer} streaming={running} /> : running ? <Waiting calls={one.calls} project={project} thinking={thinking} /> : null}
      {running || one.state === 'done' ? null : (
        <p className="aside-end">
          <span>{one.state === 'stopped' ? t('已停止') : one.error === undefined ? t('未完成') : t('未完成：{error}', { error: one.error })}</span>
          <button type="button" className="btn quiet small" onClick={() => asides.again(session)}>
            {t('重试')}
          </button>
        </p>
      )}
    </section>
  );
});

/** Questions and answers, as they are put into the input or copied. */
const told = (view: AsideView): string => view.questions.map((one) => `${one.text}\n\n${one.answer}`.trim()).join('\n\n');

export function AsideCard({ session }: { readonly session: string }) {
  const talk = useTalk(session);
  const project = useStore((state) => state.sessions[session]?.project ?? '');
  const view = useMemo(() => (talk === undefined ? undefined : asideView(talk)), [talk]);
  const body = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const count = view?.questions.length ?? 0;
  // A new question comes into view; an answer growing is followed while the end is what is being read. The foot that
  // comes back with the answer takes room from the end: that is followed too.
  useEffect(() => (body.current === null ? undefined : keepAtEnd(body.current)), [count, talk?.open]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  if (talk === undefined || view === undefined || !talk.open) return null;
  const answered = view.questions.some((one) => one.answer !== '');
  return (
    <section className="aside" role="region" aria-label={t('顺便问')}>
      <header className="aside-head">
        <span className="lbl">
          <Icon name="aside" />
          {t('顺便问')}
        </span>
        <span>{t('不进入对话 · 只读')}</span>
        <span className="spacer" />
        {view.running ? (
          <button type="button" className="btn quiet small" disabled={talk.id === undefined} onClick={() => asides.stop(session)}>
            {t('停止')}
          </button>
        ) : null}
        <button type="button" className="icon" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={() => closeAside(session)}>
          <Icon name="x" />
        </button>
      </header>
      <div className="aside-body" ref={body} tabIndex={0} aria-live="polite" aria-busy={view.running}>
        {view.questions.map((one, at) => (
          <Question key={at} one={one} project={project} thinking={talk.thought !== ''} session={session} />
        ))}
      </div>
      {view.running || !answered ? null : (
        <footer className="aside-foot">
          <span className="num">
            {t('{n} 问', { n: view.questions.length })} · {tokens(view.spent)} token
            {view.files === 0 ? '' : ` · ${t('读取 {n} 个文件', { n: view.files })}`}
          </span>
          <button
            type="button"
            className="btn quiet small"
            onClick={() => {
              addQuote(session, { text: told(view), aside: true });
              closeAside(session);
            }}
          >
            {t('放入输入框')}
          </button>
          <button type="button" className="btn quiet small" onClick={() => void copyText(told(view)).then(() => setCopied(true))}>
            {copied ? t('已复制') : t('复制')}
          </button>
          <button type="button" className="btn quiet small" title={t('保留为一个会话，在新标签中继续')} onClick={() => void asides.keep(session)}>
            {t('转为会话')}
          </button>
        </footer>
      )}
    </section>
  );
}

/** Closes the card, and takes the mark out of an input nothing is written in; says whether there was one. */
export function closeAside(session: string): boolean {
  if (!asides.show(session, false)) return false;
  const draft = draftOf(session);
  if (draft.chip?.kind === 'aside' && draft.text.trim() === '') keepDraft(session, { chip: undefined });
  focusInput();
  return true;
}
