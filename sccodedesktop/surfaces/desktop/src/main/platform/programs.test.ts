import { sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import { programs as asked, type Programs, type Started } from './programs.ts';

/** With `/` between the parts of a path, whichever system the check runs on. */
const slashes = (path: string): string => path.split(sep).join('/');
const programs = (started: Started): Programs => {
  const { relay, service } = asked(started);
  return { relay: slashes(relay), service: service.map(slashes) };
};

const sources = '/work/sccode/surfaces/desktop/out';
const at = { packed: true, resources: '/Applications/sccode.app/Contents/Resources', here: sources, exe: '/Applications/sccode.app/Contents/MacOS/sccode' };

describe('where the relay and the service are', () => {
  it('while developing they run from their sources', () => {
    expect(programs({ ...at, packed: false })).toEqual({ relay: '/work/sccode/surfaces/desktop/src/host/index.ts', service: ['/Applications/sccode.app/Contents/MacOS/sccode', '/work/sccode/surfaces/service/main.ts'] });
  });

  it('packed they are bundles beside the archive, run by the app itself as Node', () => {
    expect(programs(at)).toEqual({ relay: '/Applications/sccode.app/Contents/Resources/service/relay.mjs', service: ['/Applications/sccode.app/Contents/MacOS/sccode', '/Applications/sccode.app/Contents/Resources/service/service.mjs'] });
  });

  it('from an AppImage the service is started by the file itself, so it holds the mounted files for as long as it runs', () => {
    const { relay, service } = programs({ ...at, resources: '/tmp/.mount_sccodeX/resources', exe: '/tmp/.mount_sccodeX/sccode', appImage: '/home/人/Applications/sccode.AppImage' });
    expect(relay).toBe('/tmp/.mount_sccodeX/resources/service/relay.mjs');
    expect(service[0]).toBe('/home/人/Applications/sccode.AppImage');
    // This start's folder is gone with it: the next one's is asked for when it runs.
    expect(service.join(' ')).not.toContain('.mount_');
    expect(service.join(' ')).toContain('APPDIR');
    // The image's own script puts --no-sandbox in front where it finds none, and Node does not know that word there.
    expect(service.slice(service.indexOf('--') + 1)).toEqual(['--no-sandbox']);
  });
});
