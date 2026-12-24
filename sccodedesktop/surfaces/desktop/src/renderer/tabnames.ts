/** The open tabs, each by its name (`tabwords.ts`), as the window's state has them. */

import { projectOf } from './belongs.ts';
import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { useStore, type State } from './store.ts';
import { firstWords, tabNames, type TabName, type TabOf } from './tabwords.ts';

type From = Pick<State, 'tabs' | 'sessions' | 'summaries'>;
let worked: { readonly from: readonly unknown[]; readonly tabs: readonly TabOf[]; readonly names: ReadonlyMap<string, TabName> } | undefined;
/** The same answer until one of them is called something else: words streaming into a session draw no tab again. */
function tabsNow(state: From): NonNullable<typeof worked> {
  const from = [state.tabs, state.sessions, state.summaries, getPrefs().language];
  if (worked !== undefined && from.every((part, at) => part === worked!.from[at])) return worked;
  const open = new Set(state.tabs);
  const known = new Map(state.summaries.flatMap((one) => (open.has(one.id) ? [[one.id, one] as const] : [])));
  const tabs = state.tabs.map((id): TabOf => {
    const session = state.sessions[id];
    const summary = known.get(id);
    // Named by the person, a model or its schedule: by that, not by its first words.
    const project = session !== undefined ? projectOf(session) : summary !== undefined ? projectOf(summary) : '';
    if (session?.member !== undefined) return { id, title: t('成员 {name}', { name: session.member.name }), project };
    const by = summary?.titleBy;
    const first = firstWords(session?.lines);
    // Nothing said in it yet: what it was brought in from, or goes on from, was called something too.
    const words = first !== '' ? first : (session?.carried?.at(-1)?.title ?? '');
    const more = { ...(session?.copy === undefined ? {} : { copy: true as const }), ...(words === '' ? {} : { said: words }) };
    const said = by === undefined || by === 'fork' ? first : '';
    const from = said !== '' ? undefined : by === 'fork' ? summary?.title : by === undefined ? session?.carried?.at(-1)?.title : undefined;
    if (from !== undefined && from !== '') return { id, title: from, project, fork: true, ...more };
    return { id, title: said !== '' ? said : summary === undefined || summary.title === '' ? t('新会话') : summary.title, project, ...more };
  });
  const as = worked !== undefined && worked.from[3] === from[3] && worked.tabs.length === tabs.length && worked.tabs.every((had, at) => had.id === tabs[at]!.id && had.title === tabs[at]!.title && had.project === tabs[at]!.project && had.fork === tabs[at]!.fork && had.copy === tabs[at]!.copy && had.said === tabs[at]!.said) ? worked : undefined;
  worked = { from, tabs: as?.tabs ?? tabs, names: as?.names ?? tabNames(tabs) };
  return worked;
}
const NAMELESS: TabName = { title: '' };
/** Each of these answers with what is kept, never with something made for the asking. */
export const useTabName = (id: string): TabName => useStore((state) => tabsNow(state).names.get(id) ?? NAMELESS);
export const useTabs = (): readonly TabOf[] => useStore((state) => tabsNow(state).tabs);
