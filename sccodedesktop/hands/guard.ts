/**
 * How the commands sccode runs stand to the rest of the computer: behind what the person does, and never without sccode.
 *
 * Each runs at a lower priority: a build or a test run may use every core that is free, and gives way at once to a
 * program that is typed in or looked at.
 *
 * Sccode may be ended from outside (killed, or out of memory) with no chance to end its commands itself.
 * On macOS and Linux each runs in a process group of its own, which outlives the program that started it: a server, a
 * loop, a busy Python would go on for ever, with nobody who knows of it. One small shell stands by, told each group as
 * it begins and as it is over, through a pipe that closes with sccode however that ends; it ends the groups left then.
 * Not on Windows: there the shells and Pythons themselves end with sccode, as they are in a job of its own, but what
 * those had started is not in that job and goes on.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { constants, getPriority, setPriority } from 'node:os';

/** Lines of `+ <group>` and `- <group>`; at their end, what is left is asked to end, and 2 s later ended. */
const SCRIPT = `left=" "
while read -r what group; do
  case "$what" in
    +) left="$left$group " ;;
    -) case "$left" in *" $group "*) left="\${left%% $group *} \${left#* $group }" ;; esac ;;
  esac
done
trap '' HUP INT TERM
signal() { for group in $left; do kill "-$1" "-$group" 2>/dev/null && found=1; done; }
found=
signal TERM
if [ -n "$found" ]; then sleep 2; signal KILL; fi`;

/** A group whose shell has ended may have others in it: looked at again this often, until it is empty and its number free for another. */
const AGAIN_MS = 30_000;

/** The groups there are now, for a guard that has to be started anew. */
const groups = new Set<number>();
let guard: ChildProcess | undefined;

function tell(line: string): void {
  if (guard === undefined) {
    const started = spawn('/bin/sh', ['-c', SCRIPT], { stdio: ['pipe', 'ignore', 'ignore'], detached: true, env: { PATH: '/usr/bin:/bin' } });
    guard = started;
    const over = (): void => void (guard === started && (guard = undefined));
    started.on('error', over);
    started.on('exit', over);
    started.stdin.on('error', over);
    // Neither keeps this program from ending: that is what they stand by for.
    started.unref();
    (started.stdin as unknown as { unref(): void }).unref();
    for (const group of groups) started.stdin.write(`+ ${String(group)}\n`);
    return;
  }
  guard.stdin!.write(`${line}\n`);
}

const alive = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return true;
  } catch (error) {
    // There, and not this user's to signal: a program that changed whose it is.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** For a command just started, the leader of its group: what it starts goes by the same priority, and ends with sccode; no longer once what is given back is called. */
export function guarded(child: ChildProcess): () => void {
  const group = child.pid;
  if (group === undefined) return () => {};
  try {
    // Not above sccode's own, should that be low already.
    setPriority(group, Math.max(constants.priority.PRIORITY_BELOW_NORMAL, getPriority()));
  } catch {
    // Over already, or the system keeps priorities to itself: it runs as it was started.
  }
  if (process.platform === 'win32') return () => {};
  groups.add(group);
  tell(`+ ${String(group)}`);
  let over = false;
  const letGo = (): void => {
    if (over) return;
    over = true;
    groups.delete(group);
    if (guard !== undefined) tell(`- ${String(group)}`);
  };
  const look = (): void => {
    if (over) return;
    if (alive(group)) return void setTimeout(look, AGAIN_MS).unref();
    letGo();
  };
  child.once('exit', look);
  return letGo;
}
