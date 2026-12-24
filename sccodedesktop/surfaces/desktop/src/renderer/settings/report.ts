/** The system's facts for a report (设置 → 关于): what helps to find a fault, and nothing that says who or where the person is. */

import type { ComputerView } from '@sccode/session/protocol';

export interface SystemFacts {
  readonly app: string;
  readonly system: string;
  readonly runtime: string;
  readonly locale: string;
  readonly screen: string;
}

/** Plain English lines, the same whatever the window's language: they are read by whoever gets the report. */
export function reportOf(system: SystemFacts | undefined, computer: ComputerView | undefined): string {
  // A program's name without where it is: the folder can hold the person's name.
  const nameOf = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;
  const lines = [
    `sccode ${system === undefined || system.app === '' ? '(development)' : system.app}`,
    ...(system === undefined ? [] : [system.system, system.runtime, `Locale ${system.locale}, screen ${system.screen}`]),
    ...(computer === undefined
      ? []
      : [
          `Sandbox ${computer.sandbox.working ? `on (${computer.sandbox.kind})` : 'off'}`,
          `git ${computer.git ? 'yes' : 'no'}, Python ${computer.python === undefined ? 'no' : 'yes'}, shell ${nameOf(computer.shell)}`,
          `Proxy ${computer.proxy === undefined ? 'no' : 'yes'}, model ${computer.models.ready ? 'set up' : 'not set up'}`,
        ]),
  ];
  return lines.join('\n');
}
