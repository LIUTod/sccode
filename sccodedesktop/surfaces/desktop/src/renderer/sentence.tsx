/**
 * A sentence that says how something stands, and whose words are changed where they stand: a word is pressed, and a list
 * or a small field opens at it. The sentence is one phrase of the language it is said in, so its words come in that
 * language's own order. What is changed counts at once, without a key to save it; under the sentence stands what the word
 * was, with the way back to it.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { bridge } from './bridge.ts';
import { Choose, type Option } from './choose.tsx';
import { Floating } from './floating.tsx';
import { t } from './i18n.ts';
import { causeOf } from './problems.ts';

interface Named {
  /** What the word says of it: `权限`. */
  readonly label: string;
  /** What is wrong with it as it stands: the word is marked, and says so. */
  readonly wrong?: string | undefined;
}
/** One of a list; a long one is narrowed by typing (`choose.tsx`). */
interface OneOf extends Named {
  readonly value: string;
  readonly options: readonly Option[];
  /** What the word is, where that is not the chosen one's name. */
  readonly shown?: string;
  readonly onChange: (value: string) => void;
}
/** Written: a field with what stands there, which counts with Enter, or when the field is left. */
interface Written extends Named {
  readonly shown: string;
  readonly typed: string;
  readonly placeholder?: string;
  readonly hint?: ReactNode;
  /** Why what is typed cannot be taken; undefined: it can. */
  readonly refuse: (typed: string) => string | undefined;
  readonly onChange: (typed: string) => void;
}
/** Something of its own that opens at the word, and counts each change by itself. */
interface Own extends Named {
  readonly shown: string;
  /** Said where the word is pointed at. */
  readonly about?: string;
  readonly opens: (close: () => void) => ReactNode;
}
export type Word = OneOf | Written | Own;

/** The phrase cut at its `{words}`. */
export function piecesOf(text: string): readonly ({ readonly text: string } | { readonly word: string })[] {
  return text.split(/(\{\w+\})/).flatMap((piece) => {
    if (piece === '') return [];
    return /^\{\w+\}$/.test(piece) ? { word: piece.slice(1, -1) } : { text: piece };
  });
}

/**
 * A word that was changed: what it was, whole (of several lines the first is shown), and how it is that again; `back`
 * says why it could not be. `whole`: what it was in words nothing else is said with, where `was` can stand for several
 * things, such as two time zones of one name.
 */
export interface Changed {
  readonly word: string;
  readonly label: string;
  readonly was: string;
  readonly whole?: string;
  readonly back: () => Promise<string | undefined>;
}

/** With one more change; `now`: what the word is then, as whole as `Changed.whole`. A word changed several times in a row goes back at once to what it was before the first. */
export function after(steps: readonly Changed[], step: Changed, now: string): readonly Changed[] {
  const last = steps.at(-1);
  const first = last?.word === step.word ? last : step;
  const before = first === last ? steps.slice(0, -1) : steps;
  return (first.whole ?? first.was) === now ? before : [...before, first];
}

export interface Changes {
  readonly steps: readonly Changed[];
  readonly problem: string | undefined;
  /** Makes a change; `now`: as `after` has it. `make` says why it could not be made. */
  readonly change: (step: Changed & { readonly now: string }, make: () => Promise<string | undefined>) => Promise<void>;
  /** Takes back the last one. */
  readonly back: () => Promise<void>;
}

/** What was changed in a sentence while its page is open, to be taken back. */
export function useChanges(): Changes {
  const [steps, setSteps] = useState<readonly Changed[]>([]);
  const [problem, setProblem] = useState<string | undefined>();
  const going = useRef(false);
  return {
    steps,
    problem,
    change: async ({ now, ...step }, make) => {
      const why = await make();
      setProblem(why === undefined ? undefined : t('未能更改：{why}', { why: causeOf(why) }));
      if (why === undefined) setSteps((had) => after(had, step, now));
    },
    back: async () => {
      const last = steps.at(-1);
      if (last === undefined || going.current) return;
      going.current = true;
      const why = await last.back().finally(() => (going.current = false));
      setProblem(why === undefined ? undefined : t('未能撤销：{error}', { error: causeOf(why) }));
      if (why === undefined) setSteps((had) => had.filter((one) => one !== last));
    },
  };
}

/** What is typed counts once, whichever way the field is left; not when Escape drops it, nor while it cannot be read. */
export function Typing({ its, close }: { readonly its: Written; readonly close: () => void }) {
  const [typed, setTyped] = useState(its.typed);
  /** Typed, and not counted yet. */
  const open = useRef<string | undefined>(undefined);
  const latest = useRef(its);
  latest.current = its;
  const count = (): void => {
    const its = open.current;
    open.current = undefined;
    if (its !== undefined && its !== latest.current.typed && latest.current.refuse(its) === undefined) latest.current.onChange(its);
  };
  useEffect(() => count, []);
  const wrong = typed === its.typed ? undefined : its.refuse(typed);
  return (
    <label className="sentence-typed">
      <span>{its.label}</span>
      <input
        type="text"
        spellCheck={false}
        aria-invalid={wrong !== undefined}
        autoComplete="off"
        value={typed}
        placeholder={its.placeholder}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          open.current = event.target.value;
          setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') open.current = undefined;
          if (event.key !== 'Enter' || its.refuse(typed) !== undefined) return;
          event.preventDefault();
          close();
        }}
      />
      {wrong === undefined ? its.hint === undefined ? null : <small>{its.hint}</small> : <small role="alert">{wrong}</small>}
    </label>
  );
}

const FIRST = ':is(input, textarea, button, [role="slider"], [role="listbox"]):not([tabindex="-1"], :disabled)';

function Pressed({ name, its }: { readonly name: string; readonly its: Written | Own }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (): void => setOpen(false);
  return (
    <>
      <button
        type="button"
        ref={button}
        className={`sentence-word${its.wrong === undefined ? '' : ' wrong'}`}
        data-word={name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${its.label}: ${its.shown}${its.wrong === undefined ? '' : `, ${its.wrong}`}`}
        title={its.wrong ?? ('about' in its ? its.about : undefined)}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <span className="ell">{its.shown}</span>
      </button>
      {!open ? null : (
        <Floating at={button.current!} role="dialog" className="sentence-field" label={its.label} first={FIRST} inside onClose={close}>
          {'opens' in its ? its.opens(close) : <Typing its={its} close={close} />}
        </Floating>
      )}
    </>
  );
}

/** Of several lines the first, and that there are more. */
const firstOf = (text: string): string => ((at) => (at === -1 ? text : `${text.slice(0, at).trimEnd()}…`))(text.indexOf('\n'));

/** What the word of a sentence says as it stands. */
const saysOf = (its: Word | string | undefined): string | undefined => (typeof its !== 'object' ? its : (its.shown ?? ('options' in its ? its.options.find((one) => one.value === its.value)?.name : undefined)));
/** What a word was, told from what it is now. */
const wasOf = ({ was, whole }: Changed, now: string | undefined): string => firstOf(was === now ? (whole ?? was) : was);

/** What closes a clause at the beginning of a text: `，`, `。）`. */
const CLOSES = /^[\p{Pe}\p{Pf}\p{Po}]+/u;

interface Props {
  /** What the sentence says, for those who hear the page. */
  readonly label: string;
  /** One phrase with its words as `{name}`: `t('在 {project} 中运行。')`. */
  readonly text: string;
  /** A string is a word that is only read. */
  readonly words: Readonly<Record<string, Word | string>>;
  readonly changes?: Changes;
  /** It stands as a heading. */
  readonly heading?: boolean;
  /** Under the sentence, before what was changed: what follows from it. */
  readonly children?: ReactNode;
}

export function Sentence({ label, text, words, changes, heading = false, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const last = changes?.steps.at(-1);
  const back = async (): Promise<void> => {
    if (changes === undefined || last === undefined) return;
    await changes.back();
    // The key that was pressed is gone: the keys go on from the word, or from the first where it was something beside the sentence.
    const words = [...(box.current?.querySelectorAll<HTMLElement>('[data-word]') ?? [])];
    (words.find((one) => one.dataset['word'] === last.word) ?? words[0])?.focus({ preventScroll: true });
  };
  type Piece = ReturnType<typeof piecesOf>[number] | undefined;
  /** What closes the clause of the word to press before it, in the text after that. */
  const closes = (piece: Piece, before: Piece): string => (piece !== undefined && 'text' in piece && before !== undefined && 'word' in before && typeof words[before.word] === 'object' ? (CLOSES.exec(piece.text)?.[0] ?? '') : '');
  /** The keys that undo, anywhere in the sentence; in a field they are the field's. */
  const keys = (event: KeyboardEvent): void => {
    if (event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey || !(bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey) || last === undefined) return;
    event.preventDefault();
    void back();
  };
  return (
    <div className="sentence" data-heading={heading ? '' : undefined} role="group" aria-label={label} ref={box} onKeyDown={keys}>
      <div className="sentence-says">
        {piecesOf(text).map((piece, at, all) => {
          if ('text' in piece) {
            const rest = piece.text.slice(closes(piece, all[at - 1]).length);
            return rest === '' ? null : <span key={at}>{rest}</span>;
          }
          const its = words[piece.word];
          if (its === undefined || typeof its === 'string') return <span key={at}>{its ?? `{${piece.word}}`}</span>;
          // A line may always end after a button, whatever comes next: what closes its clause is held on its line with it.
          return (
            <span key={at} className="sentence-kept">
              {'options' in its ? <Choose word={piece.word} label={its.label} value={its.value} options={its.options} wrong={its.wrong} {...(its.shown === undefined ? {} : { shown: its.shown })} onChange={its.onChange} /> : <Pressed name={piece.word} its={its} />}
              {closes(all[at + 1], piece)}
            </span>
          );
        })}
      </div>
      {changes === undefined && (children === undefined || children === null) ? null : (
        <div className="sentence-foot">
          {children}
          {changes?.problem === undefined ? null : (
            <span className="sentence-problem" role="alert">
              {changes.problem}
            </span>
          )}
          {last === undefined ? null : (
            <span className="sentence-was" role="status">
              <span className="ell">{t('{label}原为「{was}」', { label: last.label, was: wasOf(last, saysOf(words[last.word])) })}</span>
              <button type="button" className="link" data-act="take-back" title={bridge.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z'} onClick={() => void back()}>
                {t('撤销')}
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
