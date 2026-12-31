/** The person's servers (`servers.ts`): how each stands, adding, changing and removing one, a terminal on it, and the sessions joined to them. */

import { existsSync } from 'node:fs';

import { real, type TerminalView } from '@sccode/hands';
import type { ServerPatch } from '@sccode/home/store';

import type { KnownHost, NotTaken, ServerComing, ServerNews, ServerView } from '../servers.ts';
import type { HostArea, HostParts } from './kit.ts';
import { openedOn } from './terminal.ts';

export type { DialWhy, HostKey, KnownHost, NotTaken, ReadingView, ServerAsks, ServerComing, ServerNews, ServerNote, ServerReading, ServerStep, ServerTrouble, ServerView, ServiceNow } from '../servers.ts';

export type Requests =
  /** All of them. `near`: someone looks at them, and they are read often for a while: asked again while that goes on. */
  | { readonly kind: 'servers'; readonly near?: true }
  /** The hosts of the person's own ssh settings that can be added: read only when asked for. `out`: this one is taken out of the list before; `back`: put back in it. */
  | { readonly kind: 'server-known'; readonly out?: string; readonly back?: string }
  /** Begins to add one: as typed (`deploy@web-1.example -p 2222 -i web.pem`), or by its name among those. `key`: the file of its key, as it was chosen. */
  | { readonly kind: 'server-add'; readonly to: string; readonly known?: true; readonly key?: string }
  /** What ssh asks of one (of the one on its way in, without a name); no value: they would rather not. */
  | { readonly kind: 'server-answer'; readonly server?: string; readonly value?: string }
  | { readonly kind: 'server-change'; readonly server: string; readonly patch: ServerPatch }
  /** `leave`: the one on its way in is given up; `retry`: connected again now; `hush`: no more of what is wrong until it is over; `listens`: the ports its programs take connections at are read. */
  | { readonly kind: 'server-do'; readonly server?: string; readonly what: 'leave' | 'retry' | 'hush' | 'listens' | 'remove' }
  /** The person had it looked into, in this session. */
  | { readonly kind: 'server-checked'; readonly server: string; readonly session: string }
  /** A terminal of the person's on it, among those of the project. */
  | { readonly kind: 'server-terminal'; readonly server: string; readonly project: string }
  /** A project of the person's works with it from now on; `off`: no more. */
  | { readonly kind: 'server-project'; readonly server: string; readonly project: string; readonly off?: true }
  /** A web address on it, as this computer reaches it: its port is opened here for that. */
  | { readonly kind: 'server-address'; readonly server: string; readonly address: string }
  /** A port of it is opened on this computer; `off`: closed, by the number it has here. */
  | { readonly kind: 'server-port'; readonly server: string; readonly port: number; readonly off?: true }
  /** Those a session is joined to, after one was joined or left. `only`: this session alone, its project is not one that works with it. */
  | { readonly kind: 'session-servers'; readonly session: string; readonly join?: string; readonly leave?: string; readonly only?: true };

interface Now {
  readonly servers: readonly ServerView[];
  readonly coming?: ServerComing;
}
export type Answers =
  | Now
  | { readonly known: readonly KnownHost[] }
  /** Why it is not added, or its address not changed. */
  | { readonly serverNot?: NotTaken }
  | { readonly terminal: TerminalView }
  | { readonly address: string }
  | { readonly here: number }
  | { readonly joined: readonly string[] }
  | Record<never, never>;

export type Notices =
  /** `changed`: those that stand otherwise now; `names`: all there are, in their order; and the one on its way in. */
  | { readonly notice: 'servers'; readonly changed: readonly ServerView[]; readonly names: readonly string[]; readonly coming?: ServerComing }
  /** Something the person is told of, once. */
  | { readonly notice: 'server-news'; readonly server: string; readonly news: ServerNews }
  | { readonly notice: 'session-servers'; readonly session: string; readonly joined: readonly string[] };

export const servers = (parts: HostParts): HostArea<Requests, Answers> => ({
  kinds: ['servers', 'server-known', 'server-add', 'server-answer', 'server-change', 'server-do', 'server-checked', 'server-terminal', 'server-project', 'server-address', 'server-port', 'session-servers'],
  async handle(request) {
    const { servers: all } = parts;
    switch (request.kind) {
      case 'servers': {
        if (request.near === true) all.near();
        const coming = all.coming();
        return { servers: all.list(), ...(coming === undefined ? {} : { coming }) };
      }
      case 'server-known':
        if (request.out !== undefined) all.unlist(request.out, true);
        if (request.back !== undefined) all.unlist(request.back, false);
        return { known: all.known() };
      case 'server-add': {
        const serverNot = all.add(request.to, request.known, request.key);
        return serverNot === undefined ? {} : { serverNot };
      }
      case 'server-answer':
        all.answer(request.server, request.value);
        return {};
      case 'server-change': {
        const serverNot = all.change(request.server, request.patch);
        return serverNot === undefined ? {} : { serverNot };
      }
      case 'server-do': {
        const { what, server } = request;
        if (what === 'leave') all.leave();
        else if (server === undefined) throw new Error('say which server');
        else if (what === 'retry') all.retry(server);
        else if (what === 'hush') all.hush(server);
        else if (what === 'listens') all.listens(server);
        else {
          all.remove(server);
          for (const session of parts.sessions()) if (session.servers().includes(server)) session.leaveServer(server);
        }
        return {};
      }
      case 'server-checked':
        all.checked(request.server, request.session);
        return {};
      case 'server-terminal': {
        const project = real(request.project);
        if (!existsSync(project)) throw new Error(`the project folder is not there: ${request.project}`);
        const one = openedOn(parts, project, request.server);
        return { terminal: one.view() };
      }
      case 'server-project': {
        const project = real(request.project);
        if (request.off !== true && !existsSync(project)) throw new Error(`the project folder is not there: ${request.project}`);
        all.works(request.server, project, request.off !== true);
        return {};
      }
      case 'server-address':
        return { address: await all.openHere(request.server, request.address) };
      case 'server-port': {
        const { server, port } = request;
        if (request.off === true) return all.closePort(server, port), {};
        if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('not a port');
        return { here: await all.openPort(server, port) };
      }
      case 'session-servers': {
        const session = parts.known(request.session);
        if (request.leave !== undefined) session.leaveServer(request.leave);
        if (request.join !== undefined && !session.joinServer(request.join, request.only)) throw new Error(`there is no server ${request.join}`);
        return { joined: session.servers() };
      }
    }
  },
  heard(session, event) {
    if (event.kind !== 'servers') return;
    for (const name of event.came ?? []) parts.servers.works(name, session.belongs);
    parts.tell({ notice: 'session-servers', session: session.id, joined: event.servers });
  },
  beat: (now) => parts.servers.beat(now),
  close: () => parts.servers.close(),
});
