/**
 * Commands the person runs from the input themselves (`!npm test`, `session/ownrun.ts`): what typed text is one, and
 * which of what is under way Escape stops. Pure; drawn in `ownruns.tsx`.
 */

import { noCommands, takeCommand, type OwnCommand } from '@sccode/session/owncommands';

import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

/** Every command the person ran, each with the turn it was begun in or after, in the order begun; also those of turns taken back. */
export const commandsIn = (lines: readonly Line[]): Iterable<OwnCommand> => seenIn(lines).found.values();
const seenIn = scanned(noCommands, takeCommand);

/** Where no command begins: signs and letters of Chinese, Japanese and Korean, and the wide forms of others. */
const WIDE = /^[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/u;

/**
 * The command in what is typed: after `!` at the very start, with nothing between. `! ` and a `!` anywhere else are
 * text, and so is one that no command can follow (`!!`, `!重要`). A Chinese input method writes `！`: it is the same.
 */
export function typedOwn(text: string): string | undefined {
  if (!/^[!\uff01][^\s!\uff01]/u.test(text)) return undefined;
  const command = text.slice(1);
  return WIDE.test(command) ? undefined : command.trim();
}

/** Of the turn at work and the person's commands that run, the one begun last; undefined: nothing runs. */
export function stopsFirst(lines: readonly Line[], running: boolean): 'turn' | { readonly command: string } | undefined {
  const over = new Set<string>();
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    const line = lines[at]!;
    if (line.kind === 'command-end') over.add(line.id);
    else if (line.kind === 'command' && !over.has(line.id)) return { command: line.id };
    else if (line.kind === 'turn-start' && running) return 'turn';
  }
  return running ? 'turn' : undefined;
}
