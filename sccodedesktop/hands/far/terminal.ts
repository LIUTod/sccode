/**
 * What a terminal on a server runs there: a shell in the project's folder, told to ssh as one line that no shell of the
 * account takes for its own. Nothing is put on the server for it.
 *
 * - The person's is their own login shell, as any terminal of theirs on that server starts it.
 * - The agent's is bash without start-up files, with the marks of `terminal/shells.ts` in its prompt, so that what
 * stands at the prompt is known exactly, for the lock; where there is no bash, sh, which can mark nothing. What the
 * account's start-up files set is given to it, as to a command.
 */

import { BASH } from '../terminal/shells.ts';
import { quoted, type FarAccount } from './run.ts';

/** What stands for itself in every shell, between both kinds of quotes: bash 3.2 takes even `{a,b}` there for its own. */
const ITSELF = /^[\w @%+=:,./-]$/;
/** A script as a command for ssh, whatever the account's shell is: `sh` puts it together and runs it, with the terminal as its input. */
export const inAnyShell = (script: string): string =>
  `exec /bin/sh -c 'eval "$(printf %b "${[...Buffer.from(script, 'utf8')].map((byte) => (ITSELF.test(String.fromCharCode(byte)) ? String.fromCharCode(byte) : `\\0${byte.toString(8).padStart(3, '0')}`)).join('')}")"'`;

/** The person's: where the folder is not there any more the shell says so, and stands in the account's own. */
export const personsThere = (folder: string): string => inAnyShell(`cd -- ${quoted(folder)}; exec "\${SHELL:-/bin/sh}" -l`);

export const agentsThere = ({ folder, bash, env }: Pick<FarAccount, 'bash' | 'env'> & { readonly folder: string }): string =>
  inAnyShell(
    [
      `cd -- ${quoted(folder)} || exit 1`,
      ...Object.entries({ ...env, COLORTERM: 'truecolor' }).map(([name, value]) => `export ${name}=${quoted(value)}`),
      ...(bash
        ? // Its own words come before the first prompt, not from a file: there is none of sccode's on the server.
          [`export HISTFILE=/dev/null SCCODE_PROMPT=${quoted(`unset PROMPT_COMMAND SCCODE_PROMPT\n${BASH}`)}`, `export PROMPT_COMMAND='eval "$SCCODE_PROMPT"'`, 'exec bash --noprofile --norc -i']
        : ["export ENV= PS1='$ '", 'exec /bin/sh -i']),
    ].join('\n'),
  );
