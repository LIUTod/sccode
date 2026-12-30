/**
 * How hard each of the person's models can be told to think (`model/wire/thinking.ts`), whether it takes pictures
 * (`model/pictures.ts`), and how long an answer it writes (`model/answer-length.ts`): what its connection says, else what
 * the public catalogue (`catalogue.ts`) says of it, else, of thinking, what its name says. Services that pass models on
 * give them names of their own (`[a]name`, `name-high`, `name-1214-tuned`): of thinking and of length, such a one is taken
 * for the model whose name is in it. A model none of them knows is left to its service until the person chooses. What its
 * service refused (`model/depth.ts`) is not offered while the program runs.
 */

import type { Home, ModelSettings } from '@sccode/home/store';
import { keepsReading, levelsOf, refusedBy, standardOf, waysByName, waysIn, type CatalogModel, type ThinkingEffort } from '@sccode/model';

import { keptCatalogue, ownCatalogue } from './catalogue.ts';

/** `levels`: from the least to the most, empty for a model that does not think; `usual`: the one it goes by when none was chosen. */
export interface LevelsView {
  readonly levels?: readonly ThinkingEffort[];
  readonly usual?: ThinkingEffort;
  /** The model of the catalogue it is taken for, by its name. */
  readonly like?: string;
  /** Its service takes nothing said of thinking: it decides by itself. */
  readonly refused?: true;
  /** What its service has read holds when the level is changed. */
  readonly keeps?: true;
}

export interface Levels {
  /** The settings with what the catalogue or its name says of thinking, and the catalogue of pictures and of its longest answer, put in, where they do not say it themselves. */
  filled(settings: ModelSettings): ModelSettings;
  /** Only what is said of pictures, for a face that lists the models: nothing is read for one that says it itself. */
  pictured(settings: ModelSettings): ModelSettings;
  view(settings: ModelSettings): LevelsView;
}

const bare = (address: string | undefined): string => (address ?? '').toLowerCase().replace(/\/+$/, '').replace(/\/v1$/, '');
/** `maker/model` at one service is `model` at another. */
const last = (model: string): string => model.toLowerCase().slice(model.lastIndexOf('/') + 1);

/**
 * The names a model's own name may have grown from, the longest first: without what stands in brackets or after a colon,
 * then without its last word, one after another, as long as a version is left (`name-4.1-flash-1214-tuned`, …,
 * `name-4.1`). A version said with dashes is the one said with points.
 */
export function namesIn(model: string): readonly string[] {
  const bare = last(model).replace(/^(?:[[(【（][^\])】）]*[\])】）]\s*)+|\s*(?:[[(【（][^\])】）]*[\])】）]|:[^:]*)$/g, '').trim();
  const names: string[] = [];
  for (let name = bare; /\d/.test(name); name = name.slice(0, Math.max(0, name.search(/[-_@ ][^-_@ ]*$/)))) names.push(name);
  return names;
}
const plain = (name: string): string => name.replaceAll('.', '-');

/** Every model of a catalogue by its plain name, made once for each catalogue read: it lists thousands. */
const byName = new WeakMap<object, ReadonlyMap<string, readonly CatalogModel[]>>();
function namedIn(catalogue: { readonly providers: readonly { readonly models: readonly CatalogModel[] }[] }): ReadonlyMap<string, readonly CatalogModel[]> {
  const had = byName.get(catalogue);
  if (had !== undefined) return had;
  const names = new Map<string, CatalogModel[]>();
  for (const { models } of catalogue.providers) {
    for (const model of models) {
      const name = plain(last(model.id));
      const same = names.get(name);
      if (same === undefined) names.set(name, [model]);
      else same.push(model);
    }
  }
  byName.set(catalogue, names);
  return names;
}

export function openLevels(home: Home): Levels {
  /** The model at this service. */
  const here = (settings: ModelSettings): readonly CatalogModel[] =>
    ((keptCatalogue(home) ?? ownCatalogue())?.providers ?? []).filter((one) => one.protocol === settings.protocol && bare(one.baseUrl) === bare(settings.baseUrl)).flatMap((one) => one.models.filter((model) => model.id === settings.model)).slice(0, 1);
  /** The model at this service; else, those with its name at any. */
  const listed = (settings: ModelSettings): readonly CatalogModel[] => {
    const catalogue = keptCatalogue(home) ?? ownCatalogue();
    if (catalogue === undefined) return [];
    const its = here(settings);
    return its.length > 0 ? its : (namedIn(catalogue).get(plain(last(settings.model))) ?? []).filter((model) => last(model.id) === last(settings.model));
  };
  /** Those of the longest name its own has grown from that anyone lists. */
  const near = (settings: ModelSettings): { readonly name: string; readonly models: readonly CatalogModel[] } | undefined => {
    const catalogue = keptCatalogue(home) ?? ownCatalogue();
    if (catalogue === undefined) return undefined;
    for (const name of namesIn(settings.model)) {
      const models = namedIn(catalogue).get(plain(name));
      if (models !== undefined) return { name: last(models[0]!.id), models };
    }
    return undefined;
  };
  /** What most of them say of thinking. */
  const most = (same: readonly CatalogModel[]): CatalogModel | undefined => {
    const said = new Map<string, { readonly model: CatalogModel; times: number }>();
    for (const model of same) {
      const key = JSON.stringify([model.thinking, model.ways]);
      const had = said.get(key);
      if (had === undefined) said.set(key, { model, times: 1 });
      else had.times += 1;
    }
    return [...said.values()].toSorted((a, b) => b.times - a.times)[0]?.model;
  };
  /** Known only when all say the same: told wrongly that it takes none, it would never be sent one. */
  const withPictures = (settings: ModelSettings): ModelSettings => {
    if (settings.pictures !== undefined) return settings;
    const said = new Set(listed(settings).map((model) => model.pictures));
    return said.size === 1 ? { ...settings, pictures: said.has(true) } : settings;
  };
  const waysOf = (settings: ModelSettings): { readonly settings: ModelSettings; readonly like?: string } => {
    if (settings.thinks === false || waysIn(settings.ways) !== undefined) return { settings };
    const named = waysByName(settings.model);
    if (named !== undefined) return { settings: { ...settings, ways: named } };
    const same = listed(settings);
    const alike = same.length > 0 ? undefined : near(settings);
    const model = most(alike?.models ?? same);
    if (model === undefined || (model.thinking && model.ways === undefined)) return { settings };
    // That a similar one does not think says little: many were made to from one that does not.
    if (!model.thinking && alike !== undefined) return { settings };
    return { settings: model.thinking ? { ...settings, ways: model.ways } : { ...settings, thinks: false }, ...(alike === undefined ? {} : { like: alike.name }) };
  };
  const withWays = (settings: ModelSettings): ModelSettings => waysOf(settings).settings;
  /**
   * The least that any of them says: asked for more than it writes, some services refuse the question. Not of Claude over
   * its own protocol, whose length is known by its name (`model/connect.ts`): there only what is said of this service counts.
   */
  const withOutput = (settings: ModelSettings): ModelSettings => {
    if (settings.output !== undefined) return settings;
    if (settings.protocol === 'anthropic' && /claude/i.test(settings.model) && here(settings).length === 0) return settings;
    const same = listed(settings);
    const said = (same.length > 0 ? same : (near(settings)?.models ?? [])).flatMap((model) => (model.output === undefined ? [] : [model.output]));
    return said.length === 0 ? settings : { ...settings, output: Math.min(...said) };
  };
  return {
    filled: (settings) => withOutput(withPictures(withWays(settings))),
    pictured: withPictures,
    view: (settings) => {
      const { settings: known, like } = waysOf(settings);
      if (known.thinks === false) return { levels: [] };
      const refused = refusedBy(known);
      if (refused.all) return { refused: true };
      const keeps = keepsReading(known, known.plan !== undefined) ? { keeps: true as const } : {};
      const ways = waysIn(known.ways);
      if (ways === undefined) return keeps;
      const levels = levelsOf(ways, known.protocol).filter((level) => !refused.levels.has(level));
      const usual = standardOf(levels);
      return { levels, ...(usual === undefined ? {} : { usual }), ...(like === undefined ? {} : { like }), ...keeps };
    },
  };
}
