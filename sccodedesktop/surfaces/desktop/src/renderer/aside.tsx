/**
 * The side question, on a card over the input or in the column at the right: the question, its answer as it comes, and
 * those that followed; a Stop of its own, the session's staying where it is; at the foot what it took and read, and
 * what can be done with it: into the input as a quote, copied, made a session of its own. Escape closes the card. The
 * column has the list of all that were asked beside the session as well, and a field of its own, so that the input
 * stays the conversation's.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import type { CallView } from '@sccode/session/transcript';
import { stretch } from '@sccode/session/words';

import { asides, fieldOf, questionOf, useFront, useOnCard, useRows, useTalk, viewOf, wantsKeys, type AsideRow } from './asides.ts';
import type { AsideView, Talk } from './asideview.ts';
import { bridge } from './bridge.ts';
import { Choose } from './choose.tsx';
import { AgentWords } from './conversation.tsx';
import { keepAtEnd } from './follow.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useSendKeys } from './input.tsx';
import { addQuote, draftOf, focusInput, keepDraft, noteSaid, pressOf, setDraft, useDraft } from './inputs.ts';
import { copiedWords, copyText, useCopied } from './copying.tsx';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { causeOf } from './problems.ts';
import { QuoteIn } from './quote.tsx';
import { useSeconds } from './still.ts';
import { actions, getState, projectIn, useStore } from './store.ts';
import { stamp } from './when.ts';

/** Until its first word: what it is doing, and how long ago it was asked, so it is not taken for stuck. */
function Waiting({ since, calls, project, thinking }: { readonly since: string; readonly calls: readonly CallView[]; readonly project: string; readonly thinking: boolean }) {
  useSeconds();
  const seconds = Math.floor((Date.now() - Date.parse(since)) / 1000);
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
      {one.answer !== '' ? <AgentWords text={one.answer} streaming={running} /> : running ? <Waiting since={one.at} calls={one.calls} project={project} thinking={thinking} /> : null}
      {running || one.state === 'done' ? null : (
        <p className="aside-end">
          <span>{one.state === 'stopped' ? t('已停止') : one.error === undefined ? t('未完成') : t('未完成：{error}', { error: causeOf(one.error) })}</span>
          <button type="button" className="btn quiet small" onClick={() => asides.again(session, one.text)}>
            {t('重试')}
          </button>
        </p>
      )}
    </section>
  );
});

/** Questions and answers, as they are put into the input or copied. */
const told = (view: AsideView): string => view.questions.map((one) => `${one.text}\n\n${one.answer}`.trim()).join('\n\n');

/** What was asked and answered, one under the other. A new question comes into view; an answer growing is followed while the end is what is being read. */
function Said({ talk, view, session, className }: { readonly talk: Talk; readonly view: AsideView; readonly session: string; readonly className: string }) {
  const project = useStore((state) => state.sessions[session]?.project ?? '');
  const body = useRef<HTMLDivElement>(null);
  // The foot that comes back with the answer takes room from the end: that is followed too.
  useEffect(() => (body.current === null ? undefined : keepAtEnd(body.current)), [view.questions.length, talk.key]);
  return (
    <div className={className} ref={body} tabIndex={0} aria-live="polite" aria-busy={view.running}>
      {view.questions.map((one, at) => (
        <Question key={at} one={one} project={project} thinking={talk.thought !== ''} session={session} />
      ))}
    </div>
  );
}

/** What it took, and what can be done with it. */
function Foot({ view, session }: { readonly view: AsideView; readonly session: string }) {
  const { how, take } = useCopied();
  return (
    <footer className="aside-foot">
      <span className="num">
        {t('{n} 问', { n: view.questions.length })} · {tokens(view.spent)} token
        {view.files === 0 ? '' : ` · ${t('读取 {n} 个文件', { n: view.files })}`}
      </span>
      <span className="aside-acts">
        <button
          type="button"
          className="btn quiet small"
          onClick={() => {
            addQuote(session, { text: told(view), aside: true });
            // The card makes way for the input it was put in; at the right it is beside it.
            asides.closeCard(session);
          }}
        >
          {t('放入输入框')}
        </button>
        <button type="button" className="btn quiet small" onClick={() => take(copyText(told(view)))}>
          {copiedWords(how, t('复制'))}
        </button>
        <button type="button" className="btn quiet small" title={t('保留为一个会话，在新标签中继续')} onClick={() => void asides.keep(session)}>
          {t('转为会话')}
        </button>
      </span>
    </footer>
  );
}
const answered = (view: AsideView): boolean => !view.running && view.questions.some((one) => one.answer !== '');

export function AsideCard({ session }: { readonly session: string }) {
  const talk = useTalk(session);
  const open = useOnCard(session);
  if (talk === undefined || !open) return null;
  const view = viewOf(talk);
  return (
    <section className="aside" role="region" aria-label={t('单独问')}>
      <header className="aside-head">
        <span className="lbl">
          <Icon name="aside" />
          {t('单独问')}
        </span>
        <AsideNote />
        {view.running ? (
          <button type="button" className="btn quiet small" disabled={talk.id === undefined} onClick={() => asides.stop(session)}>
            {t('停止')}
          </button>
        ) : null}
        <button type="button" className="icon" data-act="dock" aria-label={t('侧边打开')} title={t('侧边打开')} onClick={() => asides.toRight(session)}>
          <Icon name="dock" />
        </button>
        <button type="button" className="icon" data-act="close" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={() => asides.closeCard(session)}>
          <Icon name="x" />
        </button>
      </header>
      <Said talk={talk} view={view} session={session} className="aside-body" />
      {answered(view) ? <Foot view={view} session={session} /> : null}
    </section>
  );
}

/** Beside the column's name. */
export const AsideNote = () => (
  <span className="aside-note" title={t('不进入对话 · 只读')}>
    {t('不进入对话 · 只读')}
  </span>
);

/** So much of a question names it in the list. */
const NAMED = 80;
const nameOf = (text: string): string => {
  const line = text.trim().split('\n')[0]!.replace(/^> ?/, '');
  return line.length > NAMED ? `${line.slice(0, NAMED)}…` : line;
};

/** Those asked beside the session, the one shown on the button; and a new one. */
function Asked({ session }: { readonly session: string }) {
  const said = useRows(session);
  const front = useFront(session);
  const rows = useMemo(() => JSON.parse(said) as readonly AsideRow[], [said]);
  if (rows.length === 0) return null;
  const at = rows.findIndex((one) => one.key === front);
  return (
    <div className="aside-pick">
      <Choose
        label={t('本会话的提问')}
        value={front ?? ''}
        {...(at < 0 ? { shown: t('新的提问') } : {})}
        options={rows.map((one, n) => {
          const name = nameOf(one.text);
          const when = one.running ? t('正在回答') : one.unseen ? t('新回答') : one.at === '' ? '' : stamp(one.at);
          return {
            value: one.key,
            name,
            note: [when, t('{n} 问', { n: one.questions })].filter((part) => part !== '').join(' · '),
            drawn: (
              <>
                <span className="ell">{name}</span>
                <small className="num">
                  {n + 1} / {rows.length}
                </small>
              </>
            ),
          };
        })}
        onChange={(key) => asides.pick(session, key)}
      />
      <button type="button" className="icon" data-act="new" aria-label={t('新的提问')} title={t('新的提问')} onClick={() => asides.fresh(session)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

/** The column's field: its words are for the question in front, or a new one, and kept until they are asked. */
function Say({ session, view }: { readonly session: string; readonly view: AsideView | undefined }) {
  const own = fieldOf(session);
  const draft = useDraft(own, (now) => now);
  const box = useRef<HTMLTextAreaElement>(null);
  const keys = useSendKeys();
  const running = view?.running === true;
  const something = questionOf(draft) !== '';
  const known = useTalk(session)?.id !== undefined;
  useLayoutEffect(() => {
    if (wantsKeys()) box.current?.focus();
  }, []);
  const send = (): void => {
    const now = draftOf(own);
    const question = questionOf(now);
    if (question === '' || actions.lacksModel(session)) return;
    if (now.text.trim() !== '') noteSaid(projectIn(getState(), session) ?? '', { session, text: now.text.trim() });
    setDraft(own, { text: '' });
    void asides.ask(session, question);
  };
  const stop = (quiet: boolean) => (
    <button type="button" className={quiet ? 'round ghost-stop' : 'round stop'} disabled={!known} aria-label={t('停止回答')} title={t('停止回答')} onClick={() => (asides.stop(session), box.current?.focus())}>
      <Icon name="stop" />
    </button>
  );
  return (
    <div className="aside-say">
      {(draft.quotes ?? []).map((quote, at) => (
        <QuoteIn key={at} quote={quote} onRemove={() => (keepDraft(own, { quotes: draft.quotes?.filter((one) => one !== quote) }), box.current?.focus())} />
      ))}
      <div className="aside-words">
        <textarea
          ref={box}
          rows={1}
          aria-label={t('单独问的输入框')}
          placeholder={view === undefined ? t('提问，不进入对话') : t('继续提问')}
          value={draft.text}
          onChange={(event) => keepDraft(own, { text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (pressOf(getPrefs().send, bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey, event.shiftKey) === 'line') return;
            event.preventDefault();
            if (!event.repeat) send();
          }}
        />
        {running && something ? stop(true) : null}
        {running && !something ? (
          stop(false)
        ) : (
          <button type="button" className="round go" disabled={!something} aria-label={t('提问')} title={t('提问（{keys}）', { keys: keys.enter })} onClick={send}>
            <Icon name="send" />
          </button>
        )}
      </div>
    </div>
  );
}

/** What the column at the right holds, and the window grown over the page. */
export function AsidePane({ session }: { readonly session: string }) {
  const talk = useTalk(session);
  const front = useFront(session);
  const box = useRef<HTMLDivElement>(null);
  const view = talk === undefined ? undefined : viewOf(talk);
  // Gone with the keys in it, they are the input's again.
  useLayoutEffect(
    () => () => {
      if (document.activeElement?.closest('.side-dock, .panel')?.contains(box.current) === true) focusInput();
    },
    [],
  );
  return (
    <div
      ref={box}
      className="aside-pane"
      onKeyDown={(event) => {
        // Docked it stays, as any window there does: Escape gives the keys back to the input. It is not the first of
        // the two presses that stop the turn, nor a no to what waits there.
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.currentTarget.closest('.side-dock') === null) return;
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        focusInput();
      }}
    >
      <Asked session={session} />
      {talk !== undefined && view !== undefined ? <Said talk={talk} view={view} session={session} className="aside-body" /> : <div className="aside-body">{front === null ? <p className="muted">{t('运行中也可提问。问题和回答不进入对话。')}</p> : null}</div>}
      {view !== undefined && answered(view) ? <Foot view={view} session={session} /> : null}
      <Say session={session} view={view} />
    </div>
  );
}
