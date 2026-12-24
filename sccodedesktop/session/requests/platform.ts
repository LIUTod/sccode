/** The host's part of one area: the system it runs on, and what is let go on in the background. */

import { changeSettings, readSettings, type HomeSettings } from '@sccode/home/store';
import { onPath } from '@sccode/hands';

import type { HostArea, HostParts } from './kit.ts';

type Background = NonNullable<HomeSettings['background']>;

/** What the person set for the work that goes on without them (`settings.json`, `background`), each as it holds now. */
export interface BackgroundSettings {
  /** When the computer is kept from falling asleep by itself while there is work: on mains power, on battery too, or never. */
  readonly awake: NonNullable<Background['awake']>;
  /** This system has no way to be asked (Linux without systemd): it sleeps when it would. */
  readonly cannotWake?: true;
  /** The settings cannot be read: what holds without them. */
  readonly problem?: string;
}

export type Requests =
  /** What goes on in the background, and how; what is given is changed first. */
  { readonly kind: 'background-settings'; readonly awake?: BackgroundSettings['awake'] };
export type Answers = { readonly background: BackgroundSettings };
export type Notices =
  /** The settings for the background changed. */
  { readonly notice: 'background'; readonly background: BackgroundSettings };

export function platform(parts: HostParts): HostArea<Requests, Answers> {
  const { home } = parts;
  const cannot = process.platform === 'linux' && onPath(['systemd-inhibit'], parts.setup.env ?? process.env) === undefined;
  const viewOf = (background: Background | undefined): BackgroundSettings => ({ awake: background?.awake ?? 'mains', ...(cannot ? { cannotWake: true } : {}) });
  return {
    kinds: ['background-settings'],
    handle(request) {
      const change: Background = { ...(request.awake === undefined ? {} : { awake: request.awake }) };
      if (Object.keys(change).length > 0) {
        const background = viewOf(changeSettings(home, { background: change }).background);
        parts.tell({ notice: 'background', background });
        return { background };
      }
      try {
        return { background: viewOf(readSettings(home).background) };
      } catch (error) {
        return { background: { ...viewOf(undefined), problem: error instanceof Error ? error.message : String(error) } };
      }
    },
  };
}
