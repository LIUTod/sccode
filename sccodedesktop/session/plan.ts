/**
 * Models that come with a person's ChatGPT plan: they sign in on its page in place of giving a key, and the account
 * itself says which models it has. What is left of the plan is not told to a program signed in this way; another
 * program of the person's is asked for that, when there is one (`planquota.ts`).
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { signIn, SignInTrouble, signOut, withGrant, type Auth, type SignInKind, type SignInSetup } from '@sccode/hands';
import { AGENT } from '@sccode/home/identity';
import { readSignIn, writeSignIn, type Home, type ModelSettings, type SignIn } from '@sccode/home/store';

/** Where the plan's models answer, and what its keys are good for. */
export const PLAN_AT = 'https://api.openai.com/v1';
const ACCOUNTS = 'https://auth.openai.com';
/** A person may say no to this alone; without it the keys are good for nothing here. */
const USES_PLAN = 'chatgpt.tokens.use.direct';
/** The name a program without one of its own asks by; the account then gives it one, on the way back. */
const UNNAMED = 'dynamic_agent_client';
const ASK_MS = 20_000;

export interface PlanModel {
  readonly model: string;
  readonly name: string;
  readonly window?: number;
  readonly pictures: boolean;
}

export interface PlanView {
  /** `out`: never signed in, or signed out; `ended`: the account no longer takes what is kept here. */
  readonly state: 'out' | 'waiting' | 'in' | 'ended';
  readonly email?: string;
  /** Why the last sign-in came to nothing; `withheld`: signed in, and the plan was not given for use. */
  readonly why?: { readonly kind: SignInKind | 'withheld'; readonly detail: string };
}

const kept = (home: Home): SignIn | undefined => readSignIn(home, PLAN_AT);
const whole = (one: SignIn | undefined): SignIn | undefined => (one === undefined || one.access === '' ? undefined : one);

/** The keys of the plan. Refused for good, whose they were is kept: the same person signs in again under the same name. */
export const planKeys = (home: Home, ask?: typeof fetch): Auth =>
  withGrant(
    {
      read: () => whole(kept(home)),
      write: (grant) => {
        const had = kept(home);
        if (grant !== undefined) return writeSignIn(home, PLAN_AT, { ...(had?.email === undefined ? {} : { email: had.email }), ...grant });
        if (had === undefined) return;
        const { refresh: _refresh, expires: _expires, ...rest } = had;
        writeSignIn(home, PLAN_AT, { ...rest, access: '' });
      },
    },
    ask,
  );

/** What a model of the plan is asked with, in place of a key; nothing for any other, nor at an address that is not the plan's. */
export const planned = (home: Home, settings: Pick<ModelSettings, 'plan' | 'baseUrl'>, ask?: typeof fetch): { readonly token?: Auth['token'] } => (settings.plan === undefined || settings.baseUrl !== PLAN_AT ? {} : { token: planKeys(home, ask).token });

/** This installation, by a name of no meaning: the account's page lists by it where the person is signed in. */
function hostName(home: Home): string {
  const file = join(home.derived, 'plan-host');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const name = `urn:uuid:${randomUUID()}`;
  mkdirSync(home.derived, { recursive: true });
  writeFileSync(file, name);
  return name;
}

export interface Plan {
  view(): PlanView;
  /** Begins a sign-in and gives the address of the page to open; the rest comes with `changed`. */
  signIn(page: SignInSetup['page']): Promise<string>;
  stop(): void;
  signOut(): void;
  /** What the account has for programs like this one, as it lists them. */
  models(): Promise<readonly PlanModel[]>;
  close(): void;
}

export function openPlan(setup: { readonly home: Home; readonly changed: () => void; readonly fetch?: typeof fetch; readonly accounts?: string }): Plan {
  const { home, changed } = setup;
  const ask = setup.fetch ?? fetch;
  const accounts = setup.accounts ?? ACCOUNTS;
  let waiting: AbortController | undefined;
  let why: PlanView['why'];

  return {
    view() {
      const one = kept(home);
      const state = waiting !== undefined ? 'waiting' : one === undefined ? 'out' : one.access === '' ? 'ended' : 'in';
      return { state, ...(one?.email === undefined ? {} : { email: one.email }), ...(why === undefined ? {} : { why }) };
    },
    signIn(page) {
      waiting?.abort();
      const stop = new AbortController();
      waiting = stop;
      why = undefined;
      let withheld = false;
      const had = kept(home);
      changed();
      return new Promise((done, fail) => {
        const place: NonNullable<SignInSetup['place']> = {
          issuer: accounts,
          authorize: `${accounts}/api/accounts/authorize`,
          token: `${accounts}/api/accounts/oauth/token`,
          revoke: `${accounts}/api/accounts/oauth/revoke`,
          scope: `openid profile email offline_access resource.invoke ${USES_PLAN}`,
          back: '/auth/callback',
          also: { ext_agent_host_id: hostName(home), ...(had === undefined ? { agent_name_hint: 'sccode' } : {}), ...(had?.email === undefined ? {} : { login_hint: had.email }) },
        };
        signIn({ url: PLAN_AT, place, client: { clientId: had?.clientId ?? UNNAMED }, page, signal: stop.signal, open: done, fetch: ask })
          .then((grant) => {
            // Said yes to signing in, and no to the plan being used.
            if (grant.scope !== undefined && !grant.scope.split(' ').includes(USES_PLAN)) {
              void signOut(grant, ask);
              withheld = true;
              throw new SignInTrouble('denied', 'the plan may not be used: this was not allowed on the sign-in page');
            }
            if (waiting !== stop) return void signOut(grant, ask);
            waiting = undefined;
            writeSignIn(home, PLAN_AT, grant);
            changed();
          })
          .catch((error: unknown) => {
            const trouble = error instanceof SignInTrouble ? error : new SignInTrouble('failed', (error as Error).message);
            if (waiting === stop) {
              waiting = undefined;
              if (trouble.kind !== 'stopped') why = { kind: withheld ? 'withheld' : trouble.kind, detail: trouble.message };
              changed();
            }
            // Nobody hears this once the address was given.
            fail(trouble);
          });
      });
    },
    stop() {
      waiting?.abort();
    },
    signOut() {
      waiting?.abort();
      const had = whole(kept(home));
      // From here at once; the account is told in its own time.
      writeSignIn(home, PLAN_AT, undefined);
      why = undefined;
      changed();
      if (had !== undefined) void signOut(had, ask);
    },
    async models() {
      const keys = planKeys(home, ask);
      const get = async (fresh: boolean): Promise<Response | undefined> => {
        const token = await keys.token(fresh);
        return token === undefined ? undefined : ask(`${PLAN_AT}/models`, { headers: { authorization: `Bearer ${token}`, 'user-agent': AGENT }, signal: AbortSignal.timeout(ASK_MS) });
      };
      let answer = await get(false);
      if (answer?.status === 401) answer = await get(true);
      if (answer === undefined || answer.status === 401) {
        changed();
        throw new SignInTrouble('denied', 'the sign-in has ended');
      }
      if (!answer.ok) throw new SignInTrouble('failed', `the account's models could not be read: it answered ${String(answer.status)}`);
      return listed(await answer.json());
    },
    close() {
      waiting?.abort();
    },
  };
}

/** The models in what the account answers: those it shows a person, that a program may ask. */
export function listed(body: unknown): readonly PlanModel[] {
  const raw = body as { readonly models?: unknown; readonly data?: unknown } | null;
  const all = [raw?.models, raw?.data].find((one) => Array.isArray(one)) as readonly Readonly<Record<string, unknown>>[] | undefined;
  return (all ?? []).flatMap((one) => {
    const model = one['slug'] ?? one['id'];
    if (typeof model !== 'string' || (one['visibility'] ?? 'list') !== 'list' || one['supported_in_api'] === false) return [];
    const window = one['context_window'];
    const takes = one['input_modalities'];
    return [{ model, name: typeof one['display_name'] === 'string' ? one['display_name'] : model, ...(typeof window === 'number' && window > 0 ? { window } : {}), pictures: !Array.isArray(takes) || takes.includes('image') }];
  });
}
