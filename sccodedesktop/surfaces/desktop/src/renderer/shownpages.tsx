/**
 * The pages a turn showed (`browser.show`), at its end in the conversation: a page shown lights its mark at the right
 * and opens no window by itself, so here is where a press opens it. Rows as those of finished files (`finished.tsx`);
 * a file that is among those has its page there.
 */

import { addressIn } from '@sccode/session/words';

import { hostOf } from './address.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { deed, pages, visit } from './pages.ts';
import { toggleSmallWindow } from './panels.tsx';
import { stillOpen, type ShownPage } from './shown.ts';
import { getState, type Question } from './store.ts';
import { leadOf } from './work.ts';

/** The page in front, in the browser window as it was last used; closed since, or gone on elsewhere, its address is opened anew. */
export function seePage(id: string, page: ShownPage): void {
  const session = leadOf(id);
  const there = stillOpen(pages.get().views[session]?.pages, page);
  void (there === undefined ? visit(session, page.url) : deed(session, { what: 'choose', page: there.page }));
  openBrowser();
}
/** The browser window, as it was last used; open already, it stays as it is. */
export function openBrowser(): void {
  const { active, panels, docks } = getState();
  if (panels[active]?.tool !== 'browser' && docks[active]?.open !== 'browser') toggleSmallWindow('browser');
}
/** A page asks for proof that a person is there: it comes to the front, in their hands. */
export async function takePage({ session: of, page }: Pick<Question, 'session' | 'page'>): Promise<void> {
  const session = leadOf(of);
  if (page !== undefined) await deed(session, { what: 'choose', page: page.page });
  await deed(session, { what: 'take' });
  openBrowser();
}

export function ShownPages({ session, project, shown }: { readonly session: string; readonly project: string; readonly shown: readonly ShownPage[] }) {
  const open = pages.use((now) => now.views[leadOf(session)]?.pages);
  return (
    <div className="changes-card shown-pages">
      <ul className="cc-list">
        {shown.map((page) => {
          const icon = stillOpen(open, page)?.icon;
          const name = page.title === '' ? hostOf(page.url) : page.title;
          return (
            <li key={page.page} className="cc-doc">
              <button type="button" className="cc-row" title={t('打开 {name}', { name })} onClick={() => seePage(session, page)}>
                {icon === undefined ? <Icon name="browser" /> : <img src={icon} alt="" />}
                <span className="doc-name">{name}</span>
                <span className="doc-in">{addressIn(page.url, project)}</span>
                <span className="link">{t('查看网页')}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
