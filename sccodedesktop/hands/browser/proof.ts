/**
 * A page that asks for proof that a person is there (`human.ts`), or a part of one that does, from when an agent meets
 * it until it goes on: the person is told, what was asked of the page waits, and nobody but them answers it.
 */

import type { ShownPage } from '@sccode/home/format';

import type { Page } from './page.ts';

/** `on`: the page goes on; `back`: the person had it and gave it back, and it still asks; `passed`: they passed over it; `alone`: no one is there, or no one waits for it. */
export type ProofEnd = 'on' | 'back' | 'passed' | 'alone' | 'gone';

/** Puts it to the person, until the signal ends it. Null: they passed over it; undefined: no one is there, or it is over. */
export type AsksPerson = (page: ShownPage, signal: AbortSignal) => Promise<null | undefined>;

/** Over by itself this soon, it needs no one: a page that only looks at the browser for a moment. */
const BY_ITSELF_MS = 2000;
/** Given back, a page that was just answered may take so long to go on. */
const GOES_ON_MS = 1500;

export interface ProofSetup {
  readonly page: Page;
  /** The part of the page that is the check, by its number; the whole page when absent. */
  readonly part?: string | undefined;
  readonly person?: AsksPerson | undefined;
  /** Whether the person has the pages in their hands, and when they last gave them back (`performance.now`; 0: never). */
  readonly held: () => boolean;
  readonly returned: () => number;
}

export class Proof {
  readonly part: string | undefined;
  /** Of which of the page's documents it is, and at which address. */
  readonly document: number;
  readonly url: string;
  readonly ended: Promise<ProofEnd>;
  end: ProofEnd | undefined;
  /** How many agents' calls wait for it now. */
  waiting = 0;
  readonly #since = performance.now();
  readonly #asking = new AbortController();
  readonly #setup: ProofSetup;

  constructor(setup: ProofSetup) {
    this.#setup = setup;
    this.part = setup.part;
    this.document = setup.page.document;
    this.url = setup.page.url;
    this.ended = this.#wait().then((end) => (this.end = end));
  }

  get seconds(): number {
    return Math.max(1, Math.round((performance.now() - this.#since) / 1000));
  }

  /** The turn that waited for it is stopped: nothing is asked of the person any more. */
  drop(): void {
    this.#asking.abort();
  }

  /** What was passed over, or given back as it was, is not put to the person again: this document, or its address loaded anew. */
  settledFor(page: Page): boolean {
    return (this.end === 'passed' || this.end === 'back') && (this.document === page.document || this.url === page.url);
  }

  /** Whether the page asks: a part is not seen to be answered (its frame is another site's), only that the page went on. */
  async #asks(): Promise<boolean> {
    const { page, part } = this.#setup;
    return part === undefined ? page.asks() : page.document === this.document;
  }

  async #wait(): Promise<ProofEnd> {
    const { page, person, held, returned } = this.#setup;
    const { signal } = this.#asking;
    let answer: ProofEnd | undefined;
    let told = false;
    /** Between two pages there is nothing that asks, for a moment. */
    let silent = 0;
    try {
      for (;;) {
        await Promise.all([new Promise((done) => setTimeout(done, 250)), Promise.race([page.changes(1000).catch(() => undefined), page.until(() => page.gone, 1000)])]);
        if (page.gone) return 'gone';
        if (signal.aborted) return 'alone';
        if (held()) {
          silent = 0;
          continue;
        }
        silent = page.loading || page.dialog !== undefined || (await this.#asks()) ? 0 : silent + 1;
        if (silent > 1) return 'on';
        if (answer !== undefined) return answer;
        if (returned() > this.#since && silent === 0 && performance.now() - returned() > GOES_ON_MS) return 'back';
        if (told || performance.now() - this.#since < BY_ITSELF_MS) continue;
        told = true;
        if (person === undefined) return 'alone';
        void person({ page: page.number, url: page.url, title: page.title }, signal).then(
          (said) => (answer = said === null ? 'passed' : 'alone'),
          () => (answer = 'alone'),
        );
      }
    } finally {
      this.#asking.abort();
    }
  }
}

/** What an agent is told of it; `waits`: it has not ended, and is told of again when it has. */
export function proofSaid({ page, part, how, seconds }: { readonly page: number; readonly part: string | undefined; readonly how: ProofEnd | 'waits'; readonly seconds: number }): string {
  const n = String(page);
  if (part !== undefined) {
    const what: Readonly<Record<typeof how, string>> = {
      on: 'the page goes on now.',
      back: 'they had the page and gave it back.',
      passed: 'they passed over it.',
      alone: 'no one is there now.',
      gone: 'the page is closed.',
      waits: 'they are told in their window and have not done it yet; you are told when they have.',
    };
    return `${part} on page ${n} is a check that a person is there, and is left to them; ${what[how]}`;
  }
  if (how === 'on') return `Page ${n} asked for proof that a person is there, and goes on now, after ${String(seconds)} s.`;
  if (how === 'gone') return `Page ${n} asked for proof that a person is there, and is closed.`;
  const what = {
    back: '; the person had it and gave it back, and it still asks.',
    passed: '; the person passed over it.',
    alone: '; no one is there to give it now.',
    waits: '. The person is told in their window and has not given it yet; you are told when it goes on.',
  }[how];
  return `Page ${n} asks for proof that a person is there${what} Nothing is done on the page while it asks.`;
}
