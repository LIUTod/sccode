import { describe, expect, it } from 'vitest';

import { drawnFaces, seenFrom, solidOf, tilted } from './solids.ts';

describe('the picture of a program', () => {
  it('has one for each that has a picture, and none for another', () => {
    expect(solidOf('blender')!.faces.length).toBeGreaterThan(300);
    expect(solidOf('godot')!.faces.some((face) => face.lit)).toBe(true);
    expect(solidOf('another')).toBeUndefined();
  });

  it('is drawn from the back to the front, inside the picture', () => {
    const solid = solidOf('godot')!;
    const see = seenFrom(solid.from, solid, 720, 216);
    const faces = drawnFaces(solid, see);
    const deep = faces.map((face) => face.at.reduce((sum, point) => sum + point[2], 0) / face.at.length);
    expect(deep).toEqual([...deep].sort((a, b) => b - a));
    for (const [x, y] of faces.flatMap((face) => face.at)) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(720);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(216);
    }
  });

  it('is tilted only so far', () => expect([tilted(-9), tilted(-0.5), tilted(2)]).toEqual([-1.35, -0.5, -0.08]));
});
