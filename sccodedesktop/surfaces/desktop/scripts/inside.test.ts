import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

const { missingFrom, wrongInside } = (await import(new URL('./inside.mjs', import.meta.url).href)) as { missingFrom: (host: string, folder: string) => string[]; wrongInside: (folder: string, how?: { names?: readonly string[]; checks?: boolean; home?: string; repository?: string }) => string[] };

const root = mkdtempSync(join(tmpdir(), 'sccode-inside-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
const folderOf = (files: Readonly<Record<string, string>>): string => {
  const folder = join(root, String((made += 1)));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
};
const app = (files: Readonly<Record<string, string>>): string => folderOf({ 'Contents/Resources/app.asar': 'the window', 'Contents/Resources/service/service.mjs': 'the service', ...files });
const how = { home: '/Users/林', repository: 'D:\\工作\\sccode' };
const wrong = (files: Readonly<Record<string, string>>, more = {}): string[] => wrongInside(app(files), { ...how, ...more });

describe('what must not be in a package', () => {
  it('an app of only its own is let through', () => {
    expect(wrong({ 'Contents/Frameworks/lib.dylib': '/Users/builder/lib.cc', 'Contents/Resources/service/node_modules/pty/pty.node': '/home/builder/pty.cc' })).toEqual([]);
  });

  it('the folders of who packed it, in any file, as each language writes them', () => {
    expect(wrong({ 'Contents/Frameworks/lib.dylib': 'x/Users/林/lib.cc' })).toEqual([expect.stringContaining('the folder /Users/林')]);
    expect(wrong({ 'Contents/Resources/service/a.mjs': 'load("D:\\\\工作\\\\sccode\\\\x")' })).toHaveLength(1);
    expect(wrong({ 'Contents/Resources/app.asar': 'at /home/someone/project/x.ts' })).toEqual([expect.stringContaining('/home/someone/')]);
  });

  it('keys', () => {
    expect(wrong({ 'Contents/Resources/a.txt': `-----BEGIN PRIVATE KEY-----\n${'A'.repeat(64)}` })).toHaveLength(1);
    expect(wrong({ 'Contents/Resources/app.asar': `key: "sk-${'a1'.repeat(24)}"` })).toHaveLength(1);
    expect(wrong({ 'Contents/Resources/app.asar': `ghp_${'a1'.repeat(18)}` })).toHaveLength(1);
    // Written of, not written: what recognises a key in someone's words is not one.
    expect(wrong({ 'Contents/Resources/app.asar': '/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /sk-[A-Za-z0-9]{20,}/' })).toEqual([]);
    // Said without giving it away.
    expect(wrong({ 'Contents/Resources/app.asar': `sk-${'a1'.repeat(24)}` })[0]).not.toContain('a1'.repeat(8));
  });

  it('the home of a hosted runner is nobody’s: programs of the libraries were built in one too', () => {
    const built = { 'Contents/Resources/service/node_modules/x/x.node': '/Users/runner/work/x/x.c' };
    expect(wrong(built, { home: '/Users/runner' })).toEqual([]);
    expect(wrong({ 'Contents/Resources/service/node_modules/x/x.node': '/Users/林/x.c' })).toHaveLength(1);
  });

  it('source maps, a home’s own files, the package manager’s folders', () => {
    expect(wrong({ 'Contents/Resources/service/a.mjs.map': '{}' })).toHaveLength(1);
    expect(wrong({ 'Contents/Resources/service/a.mjs': 'x\n//# sourceMappingURL=a.mjs.map' })).toHaveLength(1);
    expect(wrong({ 'Contents/Resources/service/models.json': '{}', 'Contents/Resources/service/2026.jsonl': '{}', 'Contents/Resources/.env': 'A=1' })).toHaveLength(3);
    expect(wrong({ 'Contents/Resources/app.asar': '// ../../node_modules/.pnpm/react@19/x.js' })).toHaveLength(1);
  });

  it('the self-test and its fake model, unless it is made to be tested', () => {
    const files = { 'Contents/Resources/service/service.mjs': 'process.env.SCCODE_FAKE_MODEL', 'Contents/Resources/app.asar': 'process.env["SCCODE_SELFTEST"]' };
    expect(wrong(files)).toHaveLength(2);
    expect(wrong(files, { checks: true })).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('a link to what is not in it: there is nothing there on another computer', () => {
    const folder = app({ 'Contents/Frameworks/A/lib': 'x' });
    symlinkSync('A', join(folder, 'Contents/Frameworks/Current'));
    expect(wrongInside(folder, how)).toEqual([]);
    symlinkSync(root, join(folder, 'Contents/Resources/service/agents'));
    expect(wrongInside(folder, how)).toEqual([expect.stringContaining('a link to ')]);
  });

  it('names the person gives, in our own files, whatever their case', () => {
    const files = { 'Contents/Resources/app.asar': 'like Somebody’s App', 'Contents/Frameworks/lib': 'somebody’s app' };
    expect(wrong(files, { names: ['SOMEBODY’S app'] })).toEqual([expect.stringMatching(/app\.asar: the name SOMEBODY’S app/)]);
    expect(wrong(files)).toEqual([]);
  });
});

describe('what must be in a package', () => {
  it('everything made for the service, modules loaded only later among it', () => {
    const host = folderOf({ 'service.mjs': 'the service', 'node_modules/pty/pty.node': 'native' });
    const module = 'Contents/Resources/service/node_modules/pty/pty.node';
    expect(missingFrom(host, app({ [module]: 'native' }))).toEqual([]);
    expect(missingFrom(host, app({}))).toEqual([`${join('service', 'node_modules', 'pty', 'pty.node')}: made for it, and not in it as it was made`]);
    expect(missingFrom(host, app({ [module]: 'nat' }))).toHaveLength(1);
  });
});
