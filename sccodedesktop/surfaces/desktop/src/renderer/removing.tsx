/**
 * Deleting sessions, from the list (`windows/sessions.tsx`) or from a tab. One goes at once, with the way back in the
 * line that says so; asked first are several of them, and one that is at work, with what that stops.
 */

import type { SessionSummary } from '@sccode/session/protocol';

import { bench } from './bench.ts';
import { stopsWords } from './benchrows.ts';
import { Confirm, type At } from './floating.tsx';
import { sentences, t } from './i18n.ts';
import { live } from './live.ts';
import { removeSessions } from './several.ts';
import { called } from './tabwords.ts';

interface Asked {
  readonly which: readonly SessionSummary[];
  readonly at: At;
  /** Said yes to: what goes on in them is stopped first. */
  readonly yes: () => void;
}
const asking = live<{ readonly now?: Asked | undefined }>({});
/** The one the question is about stays marked in its list. */
export const useAskedOf = (): string | undefined => asking.use(({ now }) => (now?.which.length === 1 ? now.which[0]!.id : undefined));

/** `run`: how it is done, with how far it is where that is shown; `gone`: some were deleted, or taken back. */
export function remove(which: readonly SessionSummary[], at: At, gone: () => void = () => {}, run: (how: (told?: (done: number) => unknown) => Promise<unknown>) => Promise<unknown> = (how) => how()): void {
  const go = (stop: boolean): void => void run((told) => removeSessions(which, { told, stop, back: gone, ask: () => ask() })).then(gone);
  const ask = (): void => asking.set({ now: { which, at, yes: () => go(true) } });
  if (which.length === 1) go(false);
  else if (which.length > 1) ask();
}

/** The question, over whatever it was asked from. */
export function Removing() {
  const now = asking.use((one) => one.now);
  const doing = bench.use((one) => one.doing);
  if (now === undefined) return null;
  const { which, at, yes } = now;
  const one = which.length === 1 ? which[0]! : undefined;
  // One is asked about only when it is at work: with nothing told of it, it is a command of the person's own that runs.
  const stops = stopsWords(which, doing) ?? (one === undefined ? undefined : t('正在运行的命令'));
  const kept = t('会话保留 30 天，期间可在「已删除」中恢复；项目文件不受影响。');
  return (
    <Confirm
      at={at}
      title={one === undefined ? t('删除 {n} 个会话？', { n: which.length }) : t('删除「{title}」？', { title: called(one) })}
      text={sentences(stops !== undefined && (one === undefined ? t('删除前先停止：{what}。', { what: stops }) : t('会话正在运行，删除前先停止：{what}。', { what: stops })), kept)}
      yes={stops === undefined ? t('删除') : t('停止并删除')}
      onClose={() => asking.set({ now: undefined })}
      onYes={yes}
    />
  );
}
