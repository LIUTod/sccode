/**
 * What a command printed, as it was: its colours, the lines kept from wrapping into each other, a long one folded to
 * its end. The whole of a long one is fetched from the file the session keeps it in, a piece at a time from the end
 * back (`output`), so a log of tens of megabytes opens as fast as a short one.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { inked, lastLines, plainText } from './ansi.ts';
import { t } from './i18n.ts';
import { useKept } from './kept.ts';
import { CopyButton } from './copying.tsx';
import { causeOf } from './problems.ts';
import { outputOf, type OutputPiece } from './work.ts';

export const Inked = memo(function Inked({ text }: { readonly text: string }) {
  return inked(text).map((piece, at) => {
    const { text: words, hue, ...look } = piece;
    const names = [hue === undefined ? '' : `hue-${hue}`, ...Object.keys(look)].filter((name) => name !== '');
    return names.length === 0 ? words : <span key={at} className={names.join(' ')}>{words}</span>;
  });
});

/** Shown before the person asks for all of it. */
const FOLDED = 12;
/** Its words, until then. */
export const shownOf = (text: string): string => plainText(lastLines(text, FOLDED).text);

interface Whole {
  readonly text: string;
  /** Where in the output it begins; 0: this is all of it. */
  readonly from: number;
  readonly size: number;
}

export interface OutputProps {
  /** What it is called, for whether it is unfolded (`kept.ts`). */
  readonly name: string;
  /** What is at hand: all of it, or its end. */
  readonly text: string;
  /** Where the whole is kept, when what is at hand is not all of it. */
  readonly source?: { readonly session: string; readonly file?: string; readonly job?: string } | undefined;
  /** It is still being printed: kept at its end. */
  readonly live?: boolean;
}

export function Output({ name, text, source, live = false }: OutputProps) {
  const [all, setAll] = useKept(`out:${name}`, false);
  const [whole, setWhole] = useState<Whole | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const end = useMemo(() => lastLines(text, FOLDED), [text]);
  const folds = end.more || source !== undefined;

  /** The last piece, or the one before what is shown. */
  const fetchPiece = async (before?: number): Promise<void> => {
    if (source === undefined || busy) return;
    setBusy(true);
    const piece: OutputPiece | string = await outputOf(source, before);
    setBusy(false);
    if (typeof piece === 'string') return setProblem(piece);
    setProblem(undefined);
    const pre = box.current;
    const fromEnd = pre === null ? 0 : pre.scrollHeight - pre.scrollTop;
    setWhole((now) => (before === undefined || now === undefined ? piece : { text: piece.text + now.text, from: piece.from, size: piece.size }));
    if (before !== undefined) setRead((n) => n + 1);
    // Read back into: what was being read stays where it is.
    if (before !== undefined) requestAnimationFrame(() => pre !== null && (pre.scrollTop = pre.scrollHeight - fromEnd));
  };
  // Unfolded, and brought back after it was not drawn: fetched again.
  useLayoutEffect(() => {
    if (all && source !== undefined && whole === undefined && !busy) void fetchPiece();
  }, [all]);
  // Still printed: what is shown of its end is read again as it grows, once a second at most; pieces read back stay.
  const [read, setRead] = useState(0);
  useEffect(() => {
    if (!live || !all || source === undefined || read > 0) return;
    const timer = setTimeout(() => void fetchPiece(), 1000);
    return () => clearTimeout(timer);
  }, [text]);
  // Unfolded, or growing: at its end, where the news is.
  useLayoutEffect(() => {
    const pre = box.current;
    if (pre !== null && all && (whole?.from !== 0 || live)) pre.scrollTop = pre.scrollHeight;
  }, [all, live ? whole : whole === undefined]);

  const shown = all ? (whole?.text ?? text) : end.text;
  if (shown.trim() === '' && !folds) return null;
  const lines = whole === undefined && source === undefined ? text.replace(/\s+$/, '').split('\n').length : undefined;
  return (
    <div className={`output${all ? ' all' : ''}${end.more && !all ? ' folded' : ''}`}>
      <pre ref={box} tabIndex={all ? 0 : undefined} aria-label={t('输出')}>
        {all && whole !== undefined && whole.from > 0 ? (
          <button type="button" className="link earlier" disabled={busy} onClick={() => void fetchPiece(whole.from)}>
            {t('显示更早的输出')}
          </button>
        ) : null}
        <code>
          <Inked text={shown} />
        </code>
      </pre>
      <CopyButton text={() => plainText(whole?.text ?? text)} label={t('复制输出')} />
      {folds ? (
        <div className="output-foot">
          <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('收起') : lines === undefined ? t('显示全部') : t('显示全部 {n} 行', { n: lines })}
          </button>
          {problem === undefined ? null : <span className="muted">{t('无法读取完整输出：{error}', { error: causeOf(problem) })}</span>}
        </div>
      ) : null}
    </div>
  );
}
