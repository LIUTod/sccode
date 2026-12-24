/**
 * The line a new conversation begins with when earlier sessions were found that are about the same thing
 * (`session/earlier.ts`): how many, and on asking which: each opens that session at that turn. The model was told of
 * exactly these.
 */

import { useId, useState } from 'react';

import type { Earlier } from '@sccode/session/found';

import { t } from './i18n.ts';
import { actions, useStore } from './store.ts';
import { dayName } from './when.ts';

function Row({ one }: { readonly one: Earlier }) {
  const title = useStore((state) => state.summaries.find((each) => each.id === one.session)?.title) ?? '';
  // A session goes by its first words until it is named: the same words are not said twice.
  const said = title !== '' && one.text.startsWith(title.replace(/…$/, '')) ? '' : one.text;
  return (
    <li>
      <button type="button" className="found-row" title={t('打开该会话的第 {n} 轮', { n: one.turn })} onClick={() => void actions.openAt(one.session, one.turn)}>
        <span className="found-title">{title === '' ? t('新会话') : title}</span>
        <time dateTime={one.day}>{dayName(`${one.day}T12:00:00`).name}</time>
        {said === '' ? null : <span className="found-said">{said}</span>}
      </button>
    </li>
  );
}

export function Found({ earlier }: { readonly earlier: readonly Earlier[] }) {
  const [open, setOpen] = useState(false);
  const list = useId();
  return (
    <>
      <span>{t('找到 {n} 个相关会话', { n: earlier.length })}</span>
      <button type="button" className="link" aria-expanded={open} aria-controls={list} onClick={() => setOpen((was) => !was)}>
        {open ? t('收起') : t('查看')}
      </button>
      {open ? (
        <ul className="found-list" id={list}>
          {earlier.map((one) => (
            <Row key={one.session} one={one} />
          ))}
        </ul>
      ) : null}
    </>
  );
}
