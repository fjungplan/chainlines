import { describe, it, expect } from 'vitest';
import { LayoutCalculator, getConnectorDimensions } from '../../src/utils/layoutCalculator';

describe('LayoutCalculator S-curve connectors', () => {
  it('computes dynamic connector dimensions proportional to nodeHeight (7% rest, 10% hover)', () => {
    const small = getConnectorDimensions(30);
    const large = getConnectorDimensions(120);

    expect(small.strokeWidth).toBeCloseTo(2.1, 2);
    expect(large.strokeWidth).toBeCloseTo(8.4, 2);
    expect(large.hoverStrokeWidth).toBeCloseTo(12, 2);
    expect(large.casingWidth).toBeGreaterThan(large.strokeWidth);
    expect(large.hitboxWidth).toBeGreaterThanOrEqual(large.strokeWidth * 3);
    expect(large.dashArray).not.toBe(small.dashArray);
  });

  it('generates a clean open cubic S-curve crossing spineX from right to left (no filled blob loop)', () => {
    const calc = new LayoutCalculator({ nodes: [], links: [] });
    calc.xScale = (year) => (year - 2010) * 100;

    const source = { id: 'A', x: 0, y: 50, width: 200, height: 40 };
    const target = { id: 'B', x: 200, y: 170, width: 200, height: 40 };
    const link = { source: 'A', target: 'B', year: 2012, type: 'LEGAL_TRANSFER' };

    const result = calc.generateLinkPath(source, target, link, false);
    expect(result.d).toMatch(/^M 200,70 C /);
    expect(result.d).not.toContain('Z');
    expect(result.spineX).toBe(200);
    expect(result.y1).toBe(70);
    expect(result.y2).toBe(190);
    expect(result.swing).toBeGreaterThanOrEqual(14);
    expect(result.swing).toBeLessThanOrEqual(36);
  });

  it('returns null path for same-swimlane transitions (handled by MarkerRenderer)', () => {
    const calc = new LayoutCalculator({ nodes: [], links: [] });
    const source = { id: 'A', x: 0, y: 50, width: 100, height: 40 };
    const target = { id: 'B', x: 100, y: 50, width: 100, height: 40 };
    const result = calc.generateLinkPath(source, target, { year: 2011, type: 'LEGAL_TRANSFER' }, true);
    expect(result.d).toBeNull();
  });

  it('scales S-curve swing proportionally to node height and vertical gap', () => {
    const calc = new LayoutCalculator({ nodes: [], links: [] });
    calc.xScale = () => 100;

    const source = { id: 'A', x: 0, y: 0, width: 100, height: 100 };
    const nearTarget = { id: 'B', x: 100, y: 150, width: 100, height: 100 };
    const farTarget = { id: 'C', x: 100, y: 900, width: 100, height: 100 };

    const near = calc.generateLinkPath(source, nearTarget, { year: 2011 }, false);
    const far = calc.generateLinkPath(source, farTarget, { year: 2011 }, false);

    expect(far.swing).toBeGreaterThan(near.swing);
    expect(near.swing).toBeGreaterThanOrEqual(35);
    expect(far.swing).toBeLessThanOrEqual(90);
  });
});
