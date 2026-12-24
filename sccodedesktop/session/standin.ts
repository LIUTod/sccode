/**
 * A model that stands in when the session's own keeps failing (`models.json`, `fallback`):
 * when a question goes to it, and when it cannot. The session does the turning (`session.ts`, `askModel`).
 */

import type { FailureKind, ModelFact } from '@sccode/home/format';
import type { ModelSettings, Models } from '@sccode/home/store';
import type { Failure, Model, ModelLive } from '@sccode/kernel';

export interface StandIn {
  readonly model: Model;
  readonly window?: number;
  /** As the record writes a model: `small (model-small)`. */
  readonly label: string;
}

/** Failures of the service, the network or the account that asking the same service again does not pass. */
const AT_ONCE: ReadonlySet<FailureKind> = new Set(['key', 'forbidden', 'quota', 'model', 'address', 'certificate', 'proxy']);
/** Failures that may pass: the one it fails with again after waiting twice is the last it is waited for. */
const PATIENCE = 3;
/** A service that asks to be left alone for longer is not waited for. */
const LONGEST_WAIT_MS = 20_000;

/** Whether another model is asked after this failure: not when it is the question that was refused. */
export const turnsTo = ({ kind, transient }: Failure): boolean => transient === true || (kind !== undefined && AT_ONCE.has(kind));

/** Counts the waits of one question; true when it is not waited for again. A next key tried at once is no wait. */
export function patience(): (event: ModelLive) => boolean {
  let failures = 0;
  return (event) => {
    if (event.kind !== 'retry' || event.inMs === 0) return false;
    failures += 1;
    return failures >= PATIENCE || event.inMs > LONGEST_WAIT_MS;
  };
}

/** The connection the person named to stand in, made when it is needed; undefined when there is none. */
export function standInFrom(read: () => Models, make: (name: string, settings: ModelSettings) => { readonly model: Model; readonly window?: number | undefined }): () => StandIn | undefined {
  return () => {
    try {
      const { fallback, models } = read();
      const settings = fallback === undefined ? undefined : models[fallback];
      if (fallback === undefined || settings === undefined) return undefined;
      const { model, window } = make(fallback, settings);
      return { model, ...(window === undefined ? {} : { window }), label: `${fallback} (${settings.model})` };
    } catch {
      // Settings that cannot be read name none.
      return undefined;
    }
  };
}

/** By its name in the settings, the connection a question went to in place of the session's own; undefined: its own. */
export const stoodIn = ({ standIn }: Pick<ModelFact, 'standIn'>): string | undefined => standIn?.by.replace(/ \(.*$/, '');
