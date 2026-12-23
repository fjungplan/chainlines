import { describe, it, expect } from 'vitest';
import * as d3 from 'd3';
import { JerseyRenderer } from '../../src/utils/jerseyRenderer';

describe('JerseyRenderer.addNodeLabel narrow nodes', () => {
  it('fits or truncates long team names inside a single-season narrow bar without overflowing', () => {
    document.body.innerHTML = '';
    const svg = d3.select(document.body).append('svg');
    const group = svg.append('g');

    const node = {
      id: 'narrow-1',
      width: 80,
      height: 80,
      founding_year: 2011,
      dissolution_year: 2011,
      eras: [{ year: 2011, name: 'Team Leopard - Trek', sponsors: [] }],
    };

    JerseyRenderer.addNodeLabel(group, node);

    const label = group.select('text.node-label');
    expect(label.empty()).toBe(false);
    const renderedWidth = parseFloat(label.attr('data-label-width'));
    expect(renderedWidth).toBeLessThanOrEqual(node.width);
  });
});
