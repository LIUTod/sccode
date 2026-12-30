/**
 * A page asks for proof that a person is there (`hands/browser/proof.ts`), in the input: which one, and a press that
 * puts it in the person's hands. In them, it is given back from here as from the page's own window; the agent waits.
 */

import type { Card } from './answering.ts';
import { OfMember, Pager } from './approve.tsx';
import type { Row } from './approving.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { deed, pages } from './pages.ts';
import { takePage } from './shownpages.tsx';
import { actions } from './store.ts';
import { leadOf } from './work.ts';

export function PageCard({ card, cards, row, writing }: { readonly card: Card; readonly cards: readonly Card[]; readonly row: Row; readonly writing: boolean }) {
  const question = card.questions[0];
  const session = leadOf(question.session);
  const held = pages.use((now) => now.views[session]?.held !== undefined);
  return (
    <div className="ask of-page" role="group" aria-label={t('待人工验证')}>
      <div className="q-head">
        <Icon name="browser" />
        <span>{t('待人工验证')}</span>
        <OfMember name={question.member} />
        <span className="spacer" />
        <Pager card={card} cards={cards} row={row} />
      </div>
      <p className="q-text">{t('{site} 要求确认由真人操作', { site: question.text })}</p>
      <p className="rule">{held ? t('网页已转为手动操作。完成验证后交还，Agent 从该网页继续。') : t('Agent 不处理此类验证，正在等待。接手网页，完成验证后交还。')}</p>
      <div className="row">
        <button type="button" className="btn quiet" data-act="skip" onClick={() => actions.answer(question.question, null)}>
          {t('跳过')} <kbd>Esc</kbd>
        </button>
        <span className="spacer" />
        {held ? (
          <button type="button" className="btn primary" data-act="give-back" onClick={() => void deed(session, { what: 'give-back' })}>
            {t('交还')}
          </button>
        ) : (
          <button type="button" className="btn primary" data-act="take" onClick={() => void takePage(question)}>
            {t('接手网页')} {writing ? null : <kbd>Enter</kbd>}
          </button>
        )}
      </div>
    </div>
  );
}
