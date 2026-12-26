/** The open tabs, each by its name (`tabwords.ts`), as the window's state has them. */

import { projectOf } from './belongs.ts';
import { goalWords } from './goalview.ts';
import { t } from './i18n.ts';
import { getPrefs } from './prefs.ts';
import { useStore, type State } from './store.ts';
import { firstWords, knownBy, tabNames, type TabName, type TabOf } from './tabwords.ts';

type From = Pick<State, 'tabs' | 'sessions' | 'summaries'>;
type Session = State['sessions'][string];
type Summary = State['summaries'][number];

/** What the list says of the open tabs: among thousands, so looked for again only when the list or the tabs are others. */
let listed: { readonly in: State['summaries']; readonly tabs: State['tabs']; readonly known: ReadonlyMap<string, Summary> } | undefined;
function listedNow(tabs: State['tabs'], summaries: State['summaries']): ReadonlyMap<string, Summary> {
  if (listed?.in === summaries && listed.tabs === tabs) return listed.known;
  const open = new Set(tabs);
  const known = new Map<string, Summary>();
  for (const one of summaries) {
    if (known.size === open.size) break;
    if (open.has(one.id)) known.set(one.id, one);
  }
  listed = { in: summaries, tabs, known };
  return known;
}

/** What each was called by, for as long as nothing of it is another: of all those at work, one changes at a time. */
const kept = new Map<string, { readonly session: Session | undefined; readonly summary: Summary | undefined; readonly language: string; readonly as: TabOf }>();
function tabNow(id: string, session: Session | undefined, summary: Summary | undefined, language: string): TabOf {
  const had = kept.get(id);
  if (had !== undefined && had.session === session && had.summary === summary && had.language === language) return had.as;
  const as = called(id, session, summary);
  kept.set(id, { session, summary, language, as });
  return as;
}
function called(id: string, session: Session | undefined, summary: Summary | undefined): TabOf {
  // Named by the person, a model or its schedule: by that, not by its first words.
  const project = session !== undefined ? projectOf(session) : summary !== undefined ? projectOf(summary) : '';
  if (session?.member !== undefined) return { id, title: t('成员 {name}', { name: session.member.name }), project };
  const by = summary?.titleBy;
  const first = firstWords(session?.lines);
  const words = knownBy(first, session, summary, goalWords(session?.lines));
  const more = { ...(session?.copy === undefined ? {} : { copy: true as const }), ...(words === '' ? {} : { said: words }) };
  const said = by === undefined || by === 'fork' ? first : '';
  const from = said !== '' ? undefined : by === 'fork' ? summary?.title : by === undefined ? session?.carried?.at(-1)?.title : undefined;
  if (from !== undefined && from !== '') return { id, title: from, project, fork: true, ...more };
  return { id, title: said !== '' ? said : summary === undefined || summary.title === '' ? t('新会话') : summary.title, project, ...more };
}

let worked: { readonly from: readonly unknown[]; readonly tabs: readonly TabOf[]; readonly names: ReadonlyMap<string, TabName> } | undefined;
/** The same answer until one of them is called something else: words streaming into a session draw no tab again. */
function tabsNow(state: From): NonNullable<typeof worked> {
  const from = [state.tabs, state.sessions, state.summaries, getPrefs().language];
  if (worked !== undefined && from.every((part, at) => part === worked!.from[at])) return worked;
  const known = listedNow(state.tabs, state.summaries);
  const language = getPrefs().language;
  const tabs = state.tabs.map((id) => tabNow(id, state.sessions[id], known.get(id), language));
  for (const id of kept.keys()) if (!state.tabs.includes(id)) kept.delete(id);
  const as = worked !== undefined && worked.from[3] === from[3] && worked.tabs.length === tabs.length && worked.tabs.every((had, at) => had.id === tabs[at]!.id && had.title === tabs[at]!.title && had.project === tabs[at]!.project && had.fork === tabs[at]!.fork && had.copy === tabs[at]!.copy && had.said === tabs[at]!.said) ? worked : undefined;
  worked = { from, tabs: as?.tabs ?? tabs, names: as?.names ?? tabNames(tabs) };
  return worked;
}
const NAMELESS: TabName = { title: '' };
/** Each of these answers with what is kept, never with something made for the asking. */
export const useTabName = (id: string): TabName => useStore((state) => tabsNow(state).names.get(id) ?? NAMELESS);
export const useTabs = (): readonly TabOf[] => useStore((state) => tabsNow(state).tabs);
