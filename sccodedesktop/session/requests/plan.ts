/** The ChatGPT plan, for the window: signing in and out, the account's models, and what is left of it. */

import { SignInTrouble, type SignInKind } from '@sccode/hands';

import { openPlan, type PlanModel, type PlanView } from '../plan.ts';
import { readQuota, type QuotaRead } from '../planquota.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  | { readonly kind: 'plan' }
  /** Begins a sign-in; `page`: what the browser shows when the person comes back. */
  | { readonly kind: 'plan-sign-in'; readonly page: { readonly title: string; readonly done: string; readonly failed: string } }
  | { readonly kind: 'plan-stop' }
  | { readonly kind: 'plan-sign-out' }
  | { readonly kind: 'plan-models' }
  /** What is left of it, as read a few minutes ago at most; `fresh`: read now. */
  | { readonly kind: 'plan-quota'; readonly fresh?: true };

export type Answers =
  | { readonly planNow: PlanView }
  | { readonly planPage: string }
  | { readonly planModels: readonly PlanModel[] }
  | { readonly planQuota: QuotaRead }
  | { readonly planRefused: { readonly kind: SignInKind; readonly detail: string } };

/** The sign-in changed: begun, over, or ended. */
export type Notices = { readonly notice: 'plan'; readonly plan: PlanView };

const FRESH_MS = 5 * 60_000;

export type PlanParts = Pick<HostParts, 'home' | 'now' | 'tell' | 'environment'> & { readonly setup: Pick<HostParts['setup'], 'planQuota'>; readonly fetch?: typeof fetch };

export function plan(parts: PlanParts): HostArea<Requests, Answers> {
  const its = openPlan({ home: parts.home, changed: () => parts.tell({ notice: 'plan', plan: its.view() }), ...(parts.fetch === undefined ? {} : { fetch: parts.fetch }) });
  let last: { readonly at: number; readonly read: QuotaRead } | undefined;
  let reading: Promise<QuotaRead> | undefined;
  const quota = async (fresh: boolean): Promise<QuotaRead> => {
    if (!fresh && last !== undefined && parts.now().getTime() - last.at < FRESH_MS) return last.read;
    reading ??= (parts.setup.planQuota?.() ?? parts.environment().then((env) => readQuota(env, parts.now))).finally(() => (reading = undefined));
    const read = await reading;
    last = { at: parts.now().getTime(), read };
    return read;
  };
  const refusing = async (work: () => Promise<Answers>): Promise<Answers> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof SignInTrouble) return { planRefused: { kind: error.kind, detail: error.message } };
      throw error;
    }
  };
  return {
    kinds: ['plan', 'plan-sign-in', 'plan-stop', 'plan-sign-out', 'plan-models', 'plan-quota'],
    async handle(request) {
      switch (request.kind) {
        case 'plan':
          return { planNow: its.view() };
        case 'plan-sign-in':
          return refusing(async () => ({ planPage: await its.signIn(request.page) }));
        case 'plan-stop':
          its.stop();
          return { planNow: its.view() };
        case 'plan-sign-out':
          its.signOut();
          return { planNow: its.view() };
        case 'plan-models':
          return refusing(async () => ({ planModels: await its.models() }));
        case 'plan-quota':
          return { planQuota: await quota(request.fresh === true) };
      }
    },
    close: () => its.close(),
  };
}
