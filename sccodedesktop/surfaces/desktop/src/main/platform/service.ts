/**
 * The two things this process itself has to ask the home's service, both for replacing the program it runs from:
 * whether anything is under way, and to leave. Everything else goes through the relay.
 */

import { existsSync } from 'node:fs';

import { connectService, servicePlace, type ServiceLink } from '@sccode/service/client';

/** Sessions at work in the home's service; 0 when none runs. */
export async function atWork(home: string, waitMs = 3000): Promise<number> {
  let link: ServiceLink | undefined;
  try {
    const { socket } = servicePlace(home);
    return await new Promise<number>((done, failed) => {
      // One that does not say is taken as busy: nothing is cut off on a guess.
      const timer = setTimeout(() => done(1), waitMs);
      const answered = (running: number): void => {
        clearTimeout(timer);
        done(running);
      };
      connectService(
        socket,
        (message) => {
          const said = message as { service?: unknown; running?: unknown };
          if (said.service === 'hello') answered(typeof said.running === 'number' ? said.running : 1);
        },
        () => answered(0),
      ).then((reached) => {
        link = reached;
        reached.send({ service: 'hello' });
      }, (error: unknown) => {
        clearTimeout(timer);
        failed(error instanceof Error ? error : new Error(String(error)));
      });
    });
  } catch {
    // Nothing listens there.
    return 0;
  } finally {
    link?.close();
  }
}

/** Asks it to leave, and waits until it has: its lock is the last thing it removes. Whether it is gone. */
export async function gone(home: string, waitMs = 15_000): Promise<boolean> {
  const { socket, lock } = servicePlace(home);
  const link = await connectService(socket, () => undefined, () => undefined).catch(() => undefined);
  if (link === undefined) return !existsSync(lock) || (await atWork(home)) === 0;
  link.send({ service: 'leave' });
  for (const until = Date.now() + waitMs; existsSync(lock) && Date.now() < until; ) await new Promise((done) => setTimeout(done, 100));
  link.close();
  return !existsSync(lock);
}
