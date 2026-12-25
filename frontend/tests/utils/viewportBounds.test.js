import { describe, it, expect } from 'vitest';
import {
  VERTICAL_PADDING_PX,
  getLayoutBounds,
  clampTransformToBounds,
} from '../../src/utils/viewportBounds';

describe('viewportBounds', () => {
  const sampleLayout = {
    xScale: (year) => (year - 2000) * 100,
    yearRange: { min: 2000, max: 2027 },
    nodes: [
      { y: 0, height: 60 },
      { y: 3000, height: 60 },
    ],
  };

  it('extracts world bounds from layout nodes and yearRange', () => {
    const bounds = getLayoutBounds(sampleLayout, 800);
    expect(bounds).toEqual({
      yearMin: 0,
      yearMax: 2700,
      minY: 0,
      maxY: 3060,
    });
  });

  it('keeps bottom padding constant in screen pixels regardless of zoom scale', () => {
    const tallBounds = { yearMin: 0, yearMax: 2700, minY: 0, maxY: 20000 };
    const width = 1200;
    const height = 800;

    // Zoomed out (large dataset ~0.05x -> 1000px tall > 800px viewport)
    const zoomedOut = clampTransformToBounds(
      { x: 0, y: -9999, k: 0.05 },
      tallBounds,
      width,
      height
    );
    const bottomScreenOut = tallBounds.maxY * zoomedOut.k + zoomedOut.y;
    expect(bottomScreenOut).toBeCloseTo(height - VERTICAL_PADDING_PX, 4);

    // Zoomed in (filtered WorldTour dataset ~1.1x) — previously produced ~660px of void!
    const zoomedIn = clampTransformToBounds(
      { x: 0, y: -99999, k: 1.1 },
      tallBounds,
      width,
      height
    );
    const bottomScreenIn = tallBounds.maxY * zoomedIn.k + zoomedIn.y;
    expect(bottomScreenIn).toBeCloseTo(height - VERTICAL_PADDING_PX, 4);
  });

  it('clamps transform pushed past top edge back to top padding', () => {
    const bounds = getLayoutBounds(sampleLayout, 800);
    const clamped = clampTransformToBounds(
      { x: 500, y: 500, k: 1.0 },
      bounds,
      1200,
      800
    );
    expect(clamped.x).toBe(0);
    expect(clamped.y).toBe(VERTICAL_PADDING_PX);
  });

  it('centers vertically when filtered content fits inside viewport height', () => {
    const smallBounds = { yearMin: 0, yearMax: 2000, minY: 100, maxY: 300 };
    const clamped = clampTransformToBounds(
      { x: -100, y: -5000, k: 1.0 },
      smallBounds,
      1200,
      800
    );
    // Content height = 200, viewport height = 800 -> centered at y = 300..500
    expect(smallBounds.minY * clamped.k + clamped.y).toBeCloseTo(300, 4);
    expect(smallBounds.maxY * clamped.k + clamped.y).toBeCloseTo(500, 4);
  });

  it('centers horizontally when content is narrower than viewport width', () => {
    const bounds = { yearMin: 0, yearMax: 500, minY: 0, maxY: 2000 };
    const clamped = clampTransformToBounds(
      { x: -200, y: -200, k: 1.0 },
      bounds,
      1200,
      800
    );
    expect(bounds.yearMin * clamped.k + clamped.x).toBeCloseTo(350, 4);
    expect(bounds.yearMax * clamped.k + clamped.x).toBeCloseTo(850, 4);
  });
});
