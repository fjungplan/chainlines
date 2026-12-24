import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as d3 from 'd3';
import { JSDOM } from 'jsdom';
import { DetailRenderer } from '../../src/utils/detailRenderer';
import { ZOOM_LEVELS } from '../../src/utils/zoomLevelManager';

describe('DetailRenderer', () => {
  let svg, g;

  beforeEach(() => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
      url: 'http://localhost'
    });
    global.document = dom.window.document;
    global.window = dom.window;

    const container = d3.select(document.body)
      .append('svg')
      .attr('width', 800)
      .attr('height', 600);

    svg = container;
    g = container.append('g');
  });

  describe('renderDetailedLinks', () => {
    it('should apply thicker stroke for MERGE links', () => {
      const links = [
        { type: 'MERGE', path: 'M0,0L100,100' },
        { type: 'LEGAL_TRANSFER', path: 'M100,0L200,100' }
      ];

      g.append('g')
        .attr('class', 'links')
        .selectAll('path')
        .data(links)
        .join('path')
        .attr('class', 'link-outline-top')
        .attr('d', d => d.path);

      DetailRenderer.renderDetailedLinks(g, links, 2.0);

      const paths = g.selectAll('.links path').nodes();
      expect(paths).toHaveLength(2);

      // MERGE should have thicker line
      const mergeWidth = parseFloat(d3.select(paths[0]).attr('stroke-width'));
      const legalWidth = parseFloat(d3.select(paths[1]).attr('stroke-width'));
      expect(mergeWidth).toBeGreaterThan(legalWidth);
    });




  });



  describe('renderEraTimeline', () => {
    it('should not render if scale below detail threshold', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [
          { year: 2020, sponsors: [{ color: '#FF0000' }] },
          { year: 2022, sponsors: [{ color: '#00FF00' }] }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 0.5);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      expect(segments).toHaveLength(0);
    });

    it('should render single segment if only one era', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [{ year: 2020, sponsors: [{ color: '#FF0000' }] }]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      expect(segments).toHaveLength(1);
    });

    it('should not render if no eras', () => {
      const node = {
        width: 100,
        height: 60,
        eras: null
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      expect(segments).toHaveLength(0);
    });

    it('should render era segments at detail level', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [
          { year: 2020, sponsors: [{ color: '#FF0000' }] },
          { year: 2022, sponsors: [{ color: '#00FF00' }] },
          { year: 2024, sponsors: [{ color: '#0000FF' }] }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      // Should have n segments for n eras
      expect(segments).toHaveLength(3);
    });

    it('should use sponsor color for segments', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [
          { year: 2020, sponsors: [{ color: '#FF0000' }] },
          { year: 2022, sponsors: [{ color: '#00FF00' }] }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segment = nodeGroup.select('.era-segment');
      expect(segment.attr('fill')).toBe('#FF0000');
    });

    it('should use default color if no sponsors', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [
          { year: 2020, sponsors: [] },
          { year: 2022, sponsors: [] }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segment = nodeGroup.select('.era-segment');
      expect(segment.attr('fill')).toBe('#ccc');
    });

    it('should calculate segment widths proportional to duration', () => {
      const node = {
        width: 100,
        height: 60,
        eras: [
          { year: 2020, sponsors: [{ color: '#FF0000' }] },
          { year: 2022, sponsors: [{ color: '#00FF00' }] },
          { year: 2023, sponsors: [{ color: '#0000FF' }] }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      const width1 = parseFloat(d3.select(segments[0]).attr('width'));
      const width2 = parseFloat(d3.select(segments[1]).attr('width'));

      // First segment (2020-2022) should be twice as wide as second (2022-2023)
      expect(width1).toBeCloseTo(width2 * 2, 1);
    });

    it('should correctly truncate timeline for "zombie" (inactive, open-ended) teams', () => {
      // A team that has no dissolution date but stopped having eras long ago (e.g., 2002)
      // Should NOT extend to current year (2026+), but stop at last era + 1
      const currentYear = new Date().getFullYear();
      const startYear = 2000;

      // Mock node: 2 eras, 2000 and 2001.
      // If truncated correctly: Ends 2002. Total 2 years. Each era 1 year = 50% width.
      // If buggy: Ends CurrentYear+1. Era 1 is 1 year (small fraction). Era 2 is huge.
      const node = {
        width: 100,
        height: 60,
        founding_year: startYear,
        eras: [
          { year: 2000, sponsors: [] }, // 2000-2001
          { year: 2001, sponsors: [] }  // 2001-2002 (truncated) vs 2001-2026 (buggy)
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 2.0);

      const segments = nodeGroup.selectAll('.era-segment').nodes();
      expect(segments).toHaveLength(2);

      const width1 = parseFloat(d3.select(segments[0]).attr('width'));
      const width2 = parseFloat(d3.select(segments[1]).attr('width'));

      // Expect roughly equal widths (allow small float diff)
      expect(width1).toBeCloseTo(width2, 1);
      expect(width1).toBeCloseTo(50, 0); // 50% of 100
    });

    it('renders sharp 0px corners on era segments and uppercase tracked sponsor band labels without text-shadow', () => {
      const node = {
        id: 'node-high',
        width: 300,
        height: 80,
        eras: [
          {
            id: 'e1',
            year: 2023,
            sponsors: [{ brand: 'Leopard', brand_id: 'b-l', master_id: 'm-l', color: '#78C8C8', prominence: 100 }]
          }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 4.0, svg);

      const eraRect = nodeGroup.select('.era-segment');
      expect(eraRect.attr('rx')).toBe('0');
      expect(eraRect.attr('ry')).toBe('0');
      expect(eraRect.attr('stroke')).toBe('none');

      const bandLabel = nodeGroup.select('text.sponsor-band-label');
      expect(bandLabel.empty()).toBe(false);
      expect(bandLabel.text()).toBe('LEOPARD');
      expect(bandLabel.attr('letter-spacing')).toBe('0.07em');
      expect(bandLabel.style('text-shadow')).toBe('none');
    });

    it('renders multi-line tspan elements when a sponsor band label wraps or hyphenates', () => {
      const node = {
        id: 'node-wrap',
        width: 90,
        height: 80,
        eras: [
          {
            id: 'e1',
            year: 2023,
            sponsors: [{ brand: 'Burgos Monumental', brand_id: 'b-b', master_id: 'm-b', color: '#7D2263', prominence: 100 }]
          }
        ]
      };

      const nodeGroup = g.append('g');
      DetailRenderer.renderEraTimeline(nodeGroup, node, 4.0, svg);

      const tspans = nodeGroup.selectAll('text.sponsor-band-label tspan').nodes();
      expect(tspans.length).toBe(2);
    });
  });
});
