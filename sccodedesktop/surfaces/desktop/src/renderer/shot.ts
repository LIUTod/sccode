/**
 * For checking the layout (`SCCODE_SHOT`): the steps a picture is taken after — open a project, say something, open a
 * small window, bring a tab to the front. Loaded only when the window is drawn off screen for a picture.
 */

import { setPrefs, type Prefs } from './prefs.ts';
import { actions, getState, type Pick, type Tool } from './store.ts';

type Step = { open: string } | { project: string } | { send: string; files?: string[] } | { wait: number } | { panel: Tool; full?: boolean } | { bench: true } | { pop: Pick } | { choose: Pick; value: string | null } | { prefs: Partial<Prefs> };

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export async function play(script: string): Promise<void> {
  // The script is UTF-8 under its base64: decoded as such, so Chinese words come through.
  const bytes = Uint8Array.from(atob(script === '' ? 'W10=' : script), (char) => char.charCodeAt(0));
  const steps = JSON.parse(new TextDecoder().decode(bytes)) as Step[];
  while (!getState().connected) await pause(50);
  for (const step of steps) {
    if ('open' in step) await actions.open(step.open);
    else if ('project' in step) await actions.newSession(step.project);
    else if ('send' in step) await actions.send(step.send, (step.files ?? []).map((path) => ({ path })));
    else if ('wait' in step) await pause(step.wait);
    else if ('panel' in step) {
      actions.togglePanel(step.panel);
      if (step.full === true) actions.toggleFull();
    } else if ('bench' in step) actions.activate('bench');
    else if ('choose' in step) await actions.choose(step.choose, step.value);
    // A setting changed while the window is open (the language, say), as the settings window does.
    else if ('prefs' in step) setPrefs(step.prefs);
    else actions.setPop(step.pop);
  }
}
