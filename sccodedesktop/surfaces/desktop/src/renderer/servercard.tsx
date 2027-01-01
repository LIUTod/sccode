/**
 * What ssh asks of a server the session adds (`session/serverhands.ts`), in the input: whether the key it shows is the
 * right one, or what only the person knows. What is typed here goes to ssh, not into the conversation, so the field for
 * words to the agent is away while this one is there (`input.tsx`, `onCard`).
 */

import { useState } from 'react';

import type { Card } from './answering.ts';
import { Pager, StopTurn } from './approve.tsx';
import type { Row } from './approving.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { ASKED, serverSays } from './serverwords.ts';
import { actions } from './store.ts';

export function ServerCard({ card, cards, row, beside }: { readonly card: Card; readonly cards: readonly Card[]; readonly row: Row; /** The input is there as well. */ readonly beside: boolean }) {
  const [typed, type] = useState('');
  const { question, server } = card.questions[0];
  if (server === undefined) return null;
  const { address, asks } = server;
  const { kind, text, key } = asks;
  const print = kind === 'print';
  const { label } = ASKED[kind];
  const go = (): void => void (typed !== '' && actions.answer(question, typed));
  const no = (
    <button type="button" className="btn quiet" data-act="ask-no" onClick={() => actions.answer(question, null)}>
      {t('取消')} <kbd>Esc</kbd>
    </button>
  );
  return (
    <div className="ask of-server" role="group" aria-label={t('待登录')}>
      <div className="q-head">
        <Icon name="server" />
        <span>{t('待登录')}</span>
        <span className="ask-at">{address}</span>
        <span className="spacer" />
        <Pager card={card} cards={cards} row={row} />
        {beside ? null : <StopTurn />}
      </div>
      <p className="q-text">{serverSays(asks, address)}</p>
      {print ? (
        <pre className="cmd" tabIndex={0} aria-label={t(label)}>
          {key === undefined ? text : `${key.kind}  ${key.print}`}
        </pre>
      ) : (
        <form
          id={`in-${String(question)}`}
          className="q-own"
          onSubmit={(event) => {
            event.preventDefault();
            go();
          }}
        >
          <input name="secret" type="password" aria-label={t(label)} placeholder={t(label)} spellCheck={false} autoComplete="off" value={typed} onChange={(event) => type(event.target.value)} />
        </form>
      )}
      <p className="rule">{print ? t('指纹与服务器上的一致时再确认。') : kind === 'code' ? t('仅用于这次登录，不发送给模型。') : t('只保存在内存中，不写入磁盘，也不发送给模型。')}</p>
      <div className="row">
        {no}
        <span className="spacer" />
        {print ? (
          <button type="button" className="btn primary" data-act="print-yes" onClick={() => actions.answer(question, 'yes')}>
            {t('确认')}
          </button>
        ) : (
          <button type="submit" form={`in-${String(question)}`} className="btn primary" data-act="go-secret" disabled={typed === ''}>
            {t('登录')} <kbd>Enter</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
