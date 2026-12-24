/**
 * Bringing a conversation from elsewhere: an earlier sccode, another agent. Its words were
 * said under another program and another prompt, so they never become lines of this record: the conversation is kept
 * whole, as a document a person can read, and the program hands it to the agent at the start of the first turn
 * (`said app`, with where it came from). Memory's evidence check therefore never takes it for the person's words here.
 */

import { keep } from '@sccode/hands';
import { openWriter, sessionFolder, sessionId, type Home } from '@sccode/home/store';
import { existsSync } from 'node:fs';

export interface Brought {
  /** Where from: `scream-code`, or another agent's name. */
  readonly from: string;
  readonly title: string;
  readonly project: string;
  /** When something last happened in it there. */
  readonly at?: string;
  /** Which conversation of theirs it is, so that the same one is known when it is met again. */
  readonly source?: string;
  /** The conversation, as a person would read it. */
  readonly markdown: string;
}

/** Makes a session that begins with the conversation brought in; the id to open it by. */
export function importConversation(home: Home, brought: Brought, now: Date = new Date()): string {
  let id = sessionId(now);
  while (existsSync(sessionFolder(home, id).records)) id = sessionId(now);
  const kept = keep(sessionFolder(home, id).files, brought.markdown, '.md');
  const writer = openWriter(home, id, {
    kind: 'session',
    at: now.toISOString(),
    format: 1,
    id,
    project: brought.project,
    app: 'sccode import',
    parent: null,
    from: { imported: brought.from, title: brought.title, file: kept.path, ...(brought.at === undefined ? {} : { at: brought.at }), ...(brought.source === undefined ? {} : { source: brought.source }) },
  });
  writer.close();
  return id;
}
