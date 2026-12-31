/**
 * Starting a session from settings: the home opened (made the first time), the model settings read, the model
 * connected. What every face (`surfaces/`) does first; they depend on the session alone.
 */

import { BadSettings, defaultHome, homeModels, localZone, openHome, readModels, type Home, type ModelSettings } from '@sccode/home/store';
import { connect, LEVELS, waysIn, type Connection } from '@sccode/model';

import { openLevels } from './levels.ts';
import { dayIn } from './digest.ts';
import { hostedSearch } from './hosted.ts';
import { looksByItself, meant } from './meant.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { standInFrom } from './standin.ts';
import { noteSpent } from './usage.ts';
import { planned } from './plan.ts';

export interface Start extends Omit<SessionSetup, 'home' | 'model' | 'window'> {
  /** The home; `~/.sccode` (or `SCCODE_HOME`) by default. */
  readonly home?: string;
  /** Model settings from this file (and keys from `keys`) instead of the home's. */
  readonly models?: string;
  readonly keys?: string;
  /** Which of the settings' models; their default when absent. */
  readonly modelName?: string;
}

const PROTOCOLS: readonly Connection['protocol'][] = ['anthropic', 'openai', 'openai_responses', 'google-genai'];

/** A model's settings as the model side's connection. */
export function connectionOf(name: string, settings: ModelSettings): Connection {
  const protocol = PROTOCOLS.find((known) => known === settings.protocol);
  if (protocol === undefined) throw new BadSettings(`"${name}": protocol "${settings.protocol}" is not one of ${PROTOCOLS.join(', ')}`);
  const thinking = LEVELS.find((level) => level === settings.thinking);
  const ways = waysIn(settings.ways);
  if (settings.thinking !== undefined && thinking === undefined) throw new BadSettings(`"${name}": thinking "${String(settings.thinking)}" is not one of ${LEVELS.join(', ')}`);
  return {
    protocol,
    model: settings.model,
    ...(settings.baseUrl === undefined ? {} : { baseUrl: settings.baseUrl }),
    ...(settings.key === undefined ? {} : { key: settings.key }),
    ...(settings.window === undefined ? {} : { window: settings.window }),
    ...(settings.output === undefined ? {} : { output: settings.output }),
    ...(thinking === undefined ? {} : { thinking }),
    ...(ways === undefined ? {} : { ways }),
    ...(settings.thinks === false ? { thinks: false } : {}),
    ...(settings.pictures === undefined ? {} : { pictures: settings.pictures }),
  };
}

export function startSession(start: Start): { session: Session; home: Home; model: string } {
  const home = openHome(start.home ?? defaultHome(), APP_SEED);
  const settings = start.models === undefined ? homeModels(home) : readModels(start.models, start.keys);
  const name = start.modelName ?? settings.default;
  const chosen = settings.models[name];
  if (chosen === undefined) throw new BadSettings(`${name === '' ? 'no model is chosen as the default' : `there is no model "${name}"`}; there are: ${Object.keys(settings.models).join(', ')}`);
  const levels = openLevels(home);
  const connected = connect({ ...connectionOf(name, levels.filled(chosen)), ...planned(home, chosen) });
  const standIn = standInFrom(() => settings, (one, set) => connect({ ...connectionOf(one, levels.filled(set)), ...planned(home, set) }));
  const { home: _home, models: _models, keys: _keys, modelName: _name, ...rest } = start;
  const look: NonNullable<SessionSetup['meant']> = async (search, text, where, signal) => {
    if (!looksByItself(home)) return [];
    const { found, cost } = await meant(connected.model, search, text, where, signal, connected.window);
    if (cost !== undefined) noteSpent(home, { day: dayIn(rest.timeZone ?? localZone(), new Date()), what: 'look', model: name, project: where.project[0]!, cost });
    return found;
  };
  // By the home's settings: those of another file are not looked at here.
  const hosted = start.models === undefined ? { hostedSearch: hostedSearch({ home, model: () => name, project: rest.project, day: () => dayIn(rest.timeZone ?? localZone(), new Date()), session: () => session.id }) } : {};
  const session: Session = openSession({ ...rest, ...hosted, home, meant: look, standIn, modelName: `${name} (${chosen.model})`, model: connected.model, ...(connected.window === undefined ? {} : { window: connected.window }) });
  return { session, home, model: `${name} (${chosen.model})` };
}
