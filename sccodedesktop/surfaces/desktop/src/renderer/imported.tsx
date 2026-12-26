/**
 * A conversation brought in from elsewhere, read where it is carried on: a line at the top that opens it, its messages
 * as rows among the conversation's own, and where it ends. When it is opened it is read from the host a part at a time
 * (`import-read`), each drawn as it comes; folded again, nothing of it is held.
 */

import type { ReactNode } from 'react';

import type { ImportSaid, SessionSummary } from '@sccode/session/protocol';

import { drawnWords } from './drawnwords.ts';
import { holding } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { rowsIn, type Part, type Reading, type Row } from './imported.ts';
import { useKept } from './kept.ts';
import { live } from './live.ts';
import { Markdown } from './markdown.tsx';
import { getPrefs } from './prefs.ts';
import { causeOf } from './problems.ts';
import { actions } from './store.ts';
import { stamp } from './when.ts';

const readings = live<{ readonly of: Readonly<Record<string, Reading>> }>({ of: {} });
export const useReading = (session: string | undefined): Reading | undefined => readings.use((now) => (session === undefined ? undefined : now.of[session]));

/** Read to its end, for as long as it stays open. Between two parts the window draws. */
async function read(session: string, mine: Reading): Promise<void> {
  let now = mine;
  while (now.next !== undefined) {
    const from = now.next;
    const answer = await actions.ask({ kind: 'import-read', session, from });
    // Folded meanwhile, and perhaps opened again: that one reads for itself.
    if (readings.get().of[session] !== now) return;
    now = 'said' in answer ? { parts: [...now.parts, { from, said: answer.said }], next: answer.onward } : { ...now, problem: answer.ok ? '' : answer.error };
    readings.set(({ of }) => ({ of: { ...of, [session]: now } }));
    if (now.problem !== undefined) return;
    await new Promise((done) => requestAnimationFrame(done));
  }
}

/** Opens it, or tries again where reading stopped. */
function openImported(session: string): void {
  const had = readings.get().of[session];
  const now: Reading = had === undefined ? { parts: [], next: 0 } : { parts: had.parts, next: had.next };
  readings.set(({ of }) => ({ of: { ...of, [session]: now } }));
  void read(session, now);
}
function foldImported(session: string): void {
  readings.set(({ of }) => ({ of: Object.fromEntries(Object.entries(of).filter(([id]) => id !== session)) }));
}

/** As `conversation.tsx` draws them. */
interface Entry {
  readonly key: string;
  readonly kind: string;
  readonly said: boolean;
  readonly guess: number;
  readonly body: ReactNode;
  readonly find?: (() => string) | undefined;
}

/** A long message of the person's shows its beginning, as in the conversation itself. */
const FOLD_LINES = 12;
const FOLD_CHARACTERS = 800;

function Words({ name, text }: { readonly name: string; readonly text: string }) {
  const lines = text.split('\n').length;
  const long = lines > FOLD_LINES || text.length > FOLD_CHARACTERS;
  const [open, setOpen] = useKept(name, false);
  return (
    <div className="bubble">
      <div className={long && !open ? 'said-words folded' : 'said-words'}>{text}</div>
      {long ? (
        <button type="button" className="link unfold-words" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('收起') : lines > FOLD_LINES ? t('展开全部 {n} 行', { n: lines }) : t('展开全部')}
        </button>
      ) : null}
    </div>
  );
}

/** `Read \`src/a.ts\``: the tool, and what it was pointed at. */
function didOf({ text }: ImportSaid): readonly [tool: string, target?: string] {
  const found = /^(\S+)(?: `([\s\S]*)`)?$/.exec(text);
  return found === null ? [text] : found[2] === undefined ? [found[1]!] : [found[1]!, found[2]];
}

function Tool({ name, said }: { readonly name: string; readonly said: ImportSaid }) {
  const [open, setOpen] = useKept(name, false);
  const [tool, target] = didOf(said);
  const line = (
    <>
      <Icon name={said.failed === true ? 'x' : 'check'} />
      <span className={`brought-what${said.failed === true ? ' bad' : ''}`}>{tool}</span>
      {target === undefined ? null : <span className="brought-object">{target}</span>}
    </>
  );
  if (said.output === undefined || said.output === '') return <div className="brought-tool on-line">{line}</div>;
  return (
    <>
      <button type="button" className="brought-tool on-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        {line}
        <Icon name="right" />
      </button>
      {open ? <pre className="brought-output">{said.output}</pre> : null}
    </>
  );
}

function Tools({ name, said }: { readonly name: string; readonly said: readonly ImportSaid[] }) {
  const [open, setOpen] = useKept(name, false);
  if (said.length === 1) return <Tool name={`${name}:0`} said={said[0]!} />;
  const failed = said.filter((one) => one.failed === true).length;
  return (
    <>
      <button type="button" className="brought-tool on-line" data-more="" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="brought-what">{t('{n} 步', { n: said.length })}</span>
        <span className="brought-names">{[...new Set(said.map((one) => one.text.split(' ', 1)[0]))].join(' · ')}</span>
        {failed === 0 ? null : <span className="brought-what bad">{t('{n} 步失败', { n: failed })}</span>}
        <Icon name="right" />
      </button>
      {open ? (
        <div className="brought-steps">
          {said.map((one, at) => (
            <Tool key={at} name={`${name}:${String(at)}`} said={one} />
          ))}
        </div>
      ) : null}
    </>
  );
}

function Before({ name, text }: { readonly name: string; readonly text: string }) {
  const [open, setOpen] = useKept(name, false);
  return (
    <>
      <span data-told="">{t('更早内容的摘要')}</span>
      <button type="button" className="link" aria-expanded={open} ref={open ? undefined : holding(() => drawnWords(text))} onClick={() => setOpen(!open)}>
        {open ? t('收起') : t('查看')}
      </button>
      {open ? (
        <div className="handoff-note">
          <Markdown text={text} />
        </div>
      ) : null}
    </>
  );
}

const guessOf = (text: string): number => text.split('\n').reduce((sum, line) => sum + (line === '' ? 4 : Math.ceil(line.length / 46) * 23), 24);

function entryOf({ key, who, said }: Row): Entry {
  const text = said[0]!.text;
  const find = () => text;
  switch (who) {
    case 'person':
    case 'meanwhile':
      return { key, kind: 'person', said: false, guess: Math.min(guessOf(text), 320), find, body: <Words name={key} text={text} /> };
    case 'agent':
      return { key, kind: 'agent', said: false, guess: guessOf(text), find, body: <Markdown text={text} /> };
    case 'tool':
      return { key, kind: 'work', said: false, guess: 32, find: () => said.flatMap(didOf).join('\n'), body: <Tools name={key} said={said} /> };
    case 'summary':
      return { key, kind: 'note', said: false, guess: 20, find: () => drawnWords(text), body: <Before name={key} text={text} /> };
    case 'note':
      return { key, kind: 'note', said: false, guess: 20, find, body: <span>{text}</span> };
  }
}

/** The rows of a part, made once: what is drawn of it stays as it is while the next ones come. */
const made = new WeakMap<Part, { readonly language: string; readonly entries: readonly Entry[] }>();
function entriesIn(part: Part): readonly Entry[] {
  const { language } = getPrefs();
  const had = made.get(part);
  if (had?.language === language) return had.entries;
  const entries = rowsIn(part.from, part.said).map(entryOf);
  made.set(part, { language, entries });
  return entries;
}

function Head({ brought, open }: { readonly brought: SessionSummary; readonly open: boolean }) {
  const from = brought.from as { readonly imported: string; readonly title?: string; readonly at?: string };
  return (
    <button type="button" className="brought-head" aria-expanded={open} onClick={() => (open ? foldImported : openImported)(brought.id)}>
      <Icon name="tray" />
      <span className="ell">{t('导入的会话：{title}', { title: from.title ?? '' })}</span>
      <small>{[t('来自 {where}', { where: from.imported }), ...(from.at === undefined ? [] : [stamp(from.at)])].join(' · ')}</small>
      <Icon name="right" />
    </button>
  );
}

function End({ session, reading }: { readonly session: string; readonly reading: Reading }) {
  if (reading.problem !== undefined)
    return (
      <>
        <span>{t('无法读取：{why}', { why: causeOf(reading.problem) })}</span>
        <button type="button" className="link" onClick={() => openImported(session)}>
          {t('重试')}
        </button>
      </>
    );
  if (reading.next !== undefined) return <span>{t('正在读取…')}</span>;
  return (
    <>
      <span>{t('以上为导入的对话')}</span>
      <button type="button" className="link" onClick={() => foldImported(session)}>
        {t('收起')}
      </button>
    </>
  );
}

/** Above the conversation's own rows. `begun`: something was said here since it was brought in. */
export function importedEntries(brought: SessionSummary, reading: Reading | undefined, begun: boolean): Entry[] {
  const note = (key: string, body: ReactNode): Entry => ({ key, kind: 'note', said: false, guess: 20, body });
  return [
    { key: 'i:head', kind: 'brought', said: false, guess: 40, body: <Head brought={brought} open={reading !== undefined} /> },
    ...(reading === undefined ? [] : [...reading.parts.flatMap(entriesIn), note('i:end', <End session={brought.id} reading={reading} />)]),
    ...(begun ? [] : [note('i:next', <span>{t('发送第一条消息时，这段对话将提供给 Agent。')}</span>)]),
  ];
}
