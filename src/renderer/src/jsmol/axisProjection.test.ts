import { describe, expect, it } from 'vitest';
import { projectCrystalAxes } from './axisProjection';

describe('crystal axis projection', () => {
  const cell = { oabc: [[0, 0, 0], [5, 0, 0], [-3, 3 * Math.sqrt(3), 0], [0, 0, 9]] };
  it('preserves nonorthogonal cell directions and normalizes lengths', () => {
    const axes = projectCrystalAxes({ rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, cell)!;
    expect(axes[0].x).toBeCloseTo(1);
    expect(axes[1].x).toBeCloseTo(-0.5);
    expect(axes[1].y).toBeCloseTo(-Math.sqrt(3) / 2);
    expect(axes[2].z).toBeCloseTo(1);
  });
  it('rotates with the viewer and inverts screen y', () => {
    const axes = projectCrystalAxes({ rotationMatrix: [[0, -1, 0], [1, 0, 0], [0, 0, 1]] }, cell)!;
    expect(axes[0].x).toBeCloseTo(0);
    expect(axes[0].y).toBeCloseTo(-1);
  });
  it('does not invent axes when cell or orientation is unavailable', () => {
    expect(projectCrystalAxes(null, cell)).toBeNull();
    expect(projectCrystalAxes({ rotationMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, null)).toBeNull();
  });
});
