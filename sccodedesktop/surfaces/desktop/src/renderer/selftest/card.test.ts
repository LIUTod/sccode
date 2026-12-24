import { describe, expect, it } from 'vitest';

import { drawsWithCard, limitWith } from './card.ts';

describe('what draws the window', () => {
  it('a program in place of a card, by each name one goes by; none at all', () => {
    for (const name of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)',
      'Apple Software Renderer',
      undefined,
    ])
      expect(drawsWithCard(name), name).toBe(false);
  });
  it('a virtual computer’s card, which is another computer’s, at a distance', () => {
    for (const name of [
      'ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)',
      'ANGLE (VMware, VMware SVGA 3D (0x00000405) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Mesa, virgl (Apple M2), OpenGL 4.3)',
    ])
      expect(drawsWithCard(name), name).toBe(false);
  });
  it('a card, and one inside the processor', () => {
    for (const name of [
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)',
      'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5.0)',
    ])
      expect(drawsWithCard(name), name).toBe(true);
  });
});

describe('a limit for a person’s computer', () => {
  it('holds where a card draws', () => {
    const [what, ok] = limitWith('ANGLE (Apple, Apple M3)', 'fast', 'median 21 ms', () => false);
    expect([what, ok()]).toEqual(['fast', false]);
  });
  it('without one what was measured stands in its place, and nothing fails', () => {
    const [what, ok] = limitWith(undefined, 'fast', 'median 21 ms', () => false);
    expect(what).toContain('median 21 ms');
    expect(ok()).toBe(true);
  });
});
