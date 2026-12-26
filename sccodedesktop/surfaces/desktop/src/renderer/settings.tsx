/**
 * Settings (设置): seven sections at the left, the one in front on the right in parts (`sections.tsx`), and the window
 * keeps its height, so nothing jumps when another is chosen. The search looks through all of them by name, by what a setting
 * does and by other words for it; what is found by name is given right there, as the control it is. Every change holds
 * at once; there is nothing to save.
 */

import { useEffect, useRef, type ComponentType } from 'react';

import { bridge } from './bridge.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { getPrefs, usePrefs } from './prefs.ts';
import { Sectioned } from './sections.tsx';
import { About, aboutControls } from './settings/about.tsx';
import { Computer } from './settings/computer.tsx';
import { EMPTY_CONTROL, type Controls } from './settings/controls.ts';
import { Data, dataControls } from './settings/data.tsx';
import { entryOf, found, isNamed, pageOf, placeOf, SECTIONS, wordsIn, type EntryId } from './settings/entries.ts';
import { General } from './settings/general.tsx';
import { Growing, growingControls, useGrowing } from './settings/growing.tsx';
import { inputControls, Keys } from './settings/input.tsx';
import { Look, lookControls, Sample } from './settings/look.tsx';
import { Adding } from './settings/connect.tsx';
import { modelControls, Models, ModelsHead } from './settings/models.tsx';
import { find, goTo, nav, type PageId } from './settings/nav.ts';
import { noticeControls } from './settings/notices.tsx';
import { Marked } from './settings/parts.tsx';
import { permissionControls, Permissions } from './settings/permissions.tsx';
import { useOwn } from './settings/personal.tsx';
import { serviceControls } from './settings/service.tsx';
import { systemControls } from './settings/system.tsx';
import { updateControls, useUpdates } from './settings/updates.tsx';

const SHOWN: Readonly<Record<PageId, ComponentType>> = { general: General, look: Look, models: Models, permissions: Permissions, memory: Growing, data: Data, about: About, keys: Keys, computer: Computer, connect: Adding };
/** Beside a page's name: the one main thing to do there. */
const HEADS: Partial<Record<PageId, ComponentType>> = { models: ModelsHead };

/** The settings that are one row with its control, shown as they are where a search finds them. */
const CONTROLS: Controls = { ...lookControls, ...inputControls, ...noticeControls, ...modelControls, ...permissionControls, ...growingControls, ...serviceControls, ...dataControls, ...aboutControls, ...systemControls, ...updateControls };

/** What a setting is at now, beside one that is only led to. */
const VALUES: Partial<Record<EntryId, () => string>> = {
  zoom: () => `${String(Math.round(getPrefs().zoom * 100))}%`,
  text: () => String(getPrefs().textSize),
  code: () => String(getPrefs().codeSize),
};

/** The controls found, each with its section before its name; under those of the type, what they change. */
function Found({ query }: { readonly query: string }) {
  usePrefs();
  const growing = useGrowing();
  const personal = useOwn();
  const updates = useUpdates();
  const hidden: EntryId[] = [...(personal ? [] : (['personal'] as const)), ...(growing ? [] : (['keep', 'lookBack', 'grow'] as const)), ...(updates === undefined ? (['update', 'autoUpdate', 'remindUpdate'] as const) : []), ...(updates?.previews === true ? [] : (['channel'] as const))];
  const words = wordsIn(query);
  const hits = found(query, hidden);
  if (words.length === 0) return <p className="set-hint">{t('按名称和说明搜索全部分区。')}</p>;
  if (hits.length === 0) return <p className="set-none">{t('没有与「{query}」相关的设置', { query: query.trim() })}</p>;
  const controls = hits.filter((id) => isNamed(id, words) && (CONTROLS[id] ?? EMPTY_CONTROL) !== EMPTY_CONTROL);
  const leads = hits.filter((id) => !controls.includes(id));
  return (
    <>
      <p className="set-count" role="status">
        <span>{t('{n} 项匹配', { n: hits.length })}</span>
        <span>{t('全部分区')}</span>
      </p>
      {controls.length === 0 ? null : (
        <div className="set-hits">
          {controls.map((id) => {
            const Control = CONTROLS[id]!;
            return <Control key={id} query={query} />;
          })}
          {controls.some((id) => id === 'text' || id === 'code' || id === 'density') ? <Sample /> : null}
        </div>
      )}
      {leads.map((id) => (
        <Lead key={id} id={id} query={query} />
      ))}
      <p className="set-hint">{t('按名称和说明搜索全部分区。更改立即生效。')}</p>
    </>
  );
}

/** A setting that is more than one control, or found by what it does: where it is, how it stands, and the way there. */
function Lead({ id, query }: { readonly id: EntryId; readonly query: string }) {
  const { section, name, note } = entryOf(id);
  const value = VALUES[id]?.();
  return (
    <button type="button" className="set-lead" onClick={() => goTo(placeOf(id), id)}>
      <span className="set-name">
        <span>
          <span className="crumb">{t(SECTIONS.find((one) => one.id === section)!.name)} › </span>
          <Marked text={t(name)} query={query} />
        </span>
        {note === undefined || value !== undefined ? null : <small>{t(note)}</small>}
      </span>
      {value === undefined ? null : <span className="num">{value}</span>}
      <Icon name="right" />
    </button>
  );
}

function Search({ query }: { readonly query: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div className="set-search">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        value={query}
        placeholder={t('搜索设置')}
        aria-label={t('搜索设置')}
        spellCheck={false}
        onChange={(event) => nav.set({ query: event.target.value })}
        onKeyDown={(event) => {
          // Escape closes the search before it closes the window.
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          event.preventDefault();
          find(false);
        }}
      />
      {query === '' ? null : (
        <button type="button" aria-label={t('清空搜索')} onClick={() => (nav.set({ query: '' }), input.current?.focus())}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

/** Beside the window's name: the way into the search. */
export function SettingsHead() {
  const finding = nav.use((now) => now.finding);
  const keys = bridge.platform === 'darwin' ? '⌘F' : 'Ctrl+F';
  return (
    <button type="button" className="set-find on-line" data-act="find" aria-pressed={finding} aria-label={finding ? t('关闭搜索') : t('搜索设置（{keys}）', { keys })} onClick={() => find(!finding)}>
      <Icon name={finding ? 'x' : 'search'} />
      <span>{finding ? t('关闭搜索') : t('搜索设置')}</span>
      {finding ? null : <kbd>{keys}</kbd>}
    </button>
  );
}

export function Settings() {
  const { section, finding, query, inside } = nav.use((now) => now);
  const page = useRef<HTMLDivElement>(null);
  const Page = SHOWN[section];
  const Head = HEADS[section];
  const here = pageOf(section);
  // Another section begins at its top.
  useEffect(() => {
    if (page.current !== null) page.current.scrollTop = 0;
  }, [section, finding]);
  // The same keys as the search of a conversation, while the settings have the focus.
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'f' || !(bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (document.activeElement?.closest('.is-settings') == null) return;
      event.preventDefault();
      event.stopPropagation();
      if (!nav.get().finding) find(true);
      else document.querySelector<HTMLInputElement>('.set-search input')?.select();
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, []);
  return (
    <Sectioned
      label={t('设置的分区')}
      options={SECTIONS.map((one) => ({ value: one.id, name: t(one.name), icon: one.icon }))}
      value={finding ? undefined : here.section.id}
      onChange={(next) => goTo(next)}
      top={finding ? <Search query={query} /> : undefined}
      page={page}
      name={finding ? undefined : (inside?.name ?? t(here.name))}
      back={finding ? undefined : inside !== undefined ? { name: inside.back, run: inside.run } : here.own ? { name: t(here.section.name), run: () => goTo(here.section.id) } : undefined}
      side={finding ? undefined : inside !== undefined ? inside.side : Head === undefined ? undefined : <Head />}
    >
      <div className="set-body enter" key={finding ? '' : section} data-section={finding ? 'found' : section}>
        {finding ? <Found query={query} /> : <Page />}
      </div>
    </Sectioned>
  );
}
