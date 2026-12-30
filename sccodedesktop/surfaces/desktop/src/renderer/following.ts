/**
 * Links that a session shows, in its answers, its steps and its terminals. One that means the server its project lies
 * on, `localhost:3000` there, leads into the session's browser, whose `localhost` is that server; every other opens
 * where the person's links do.
 */

import { standIn } from '@sccode/session/standinpath';

import { servers } from './onserver.ts';
import { visit } from './pages.ts';
import { openPage } from './saved.ts';
import { serverActions } from './servers.ts';
import { openBrowser } from './shownpages.tsx';
import { getState } from './store.ts';
import { leadOf } from './work.ts';

const ITSELF = /^(?:localhost|.+\.localhost|0\.0\.0\.0|127(?:\.\d+){3}|\[::1?\])$/i;
/** Whether an address means that server where it is read there: the server itself, its name, its address in its own network. */
export function isOn(server: string, address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname } = new URL(address);
  if (!/^https?:$/.test(protocol)) return false;
  const host = hostname.toLowerCase();
  return ITSELF.test(host) || host === server.toLowerCase() || host === servers.get().list.find(({ name }) => name === server)?.inner?.toLowerCase();
}

/** `on`: the server of the terminal it stands in. */
export function followLink(address: string, on?: string): void {
  const { active, sessions } = getState();
  const its = sessions[active];
  const there = its === undefined ? undefined : standIn(its.project)?.server;
  if (there !== undefined && (on === undefined || on === there) && isOn(there, address)) {
    void visit(leadOf(active), address);
    openBrowser();
  } else openOutside(address, on);
}
/** In the system's browser; what is on that server by its port, opened on this computer. */
export function openOutside(address: string, server: string | undefined): void {
  if (server !== undefined && isOn(server, address)) void serverActions.page(server, address);
  else void openPage(address);
}
