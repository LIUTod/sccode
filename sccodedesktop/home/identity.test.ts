import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { AGENT, VERSION } from './identity.ts';

it('says the version the app is packed with', () => {
  const { version } = JSON.parse(readFileSync(new URL('../surfaces/desktop/package.json', import.meta.url), 'utf8')) as { version: string };
  expect(VERSION).toBe(version);
  expect(AGENT).toBe(`sccode/v${version}`);
});
