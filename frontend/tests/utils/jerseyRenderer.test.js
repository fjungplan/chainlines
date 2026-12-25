
import { describe, it, expect, beforeEach } from 'vitest';
import * as d3 from 'd3';
import { JerseyRenderer, resolveAdaptiveLabelInk, buildSplitLabelGradientStops } from '../../src/utils/jerseyRenderer';

describe('JerseyRenderer', () => {
  let svg;
  beforeEach(() => {
    document.body.innerHTML = '';
    svg = d3.select(document.body).append('svg');
  });

  it('creates gradient for single sponsor', () => {
    const node = { id: 'n1', eras: [{ sponsors: [{ color: '#FF0000', prominence: 100 }] }] };
    const gradId = JerseyRenderer.createGradientDefinition(svg, node);
    expect(gradId).toBe('gradient-n1-gradient');
    const stops = svg.select(`#${gradId}`).selectAll('stop').nodes();
    expect(stops.length).toBe(2);
    expect(stops[0].getAttribute('stop-color')).toBe('#FF0000');
  });

  it('creates gradient for multiple sponsors', () => {
    const node = {
      id: 'n2', eras: [{
        sponsors: [
          { color: '#FF0000', prominence: 60 },
          { color: '#00FF00', prominence: 40 }
        ]
      }]
    };
    const gradId = JerseyRenderer.createGradientDefinition(svg, node);
    expect(gradId).toBe('gradient-n2-gradient');
    const stops = svg.select(`#${gradId}`).selectAll('stop').nodes();
    expect(stops.length).toBe(4);
    expect(stops[2].getAttribute('stop-color')).toBe('#00FF00');
  });

  it('returns null for no sponsors', () => {
    const node = { id: 'n3', eras: [{ sponsors: [] }] };
    expect(JerseyRenderer.createGradientDefinition(svg, node)).toBeNull();
  });

  it('does not create legacy drop-shadow or neon underglow filters', () => {
    JerseyRenderer.createShadowFilter(svg);
    expect(svg.select('filter#drop-shadow').empty()).toBe(true);
    expect(svg.select('filter#underglow').empty()).toBe(true);
  });

  it('renders sharp 0px corners on node bars', () => {
    const group = svg.append('g');
    const node = { id: 'n-sharp', width: 120, height: 40, eras: [{ sponsors: [{ color: '#1E3A8A', prominence: 100 }] }] };
    const rect = JerseyRenderer.renderNode(group, node, svg);
    expect(rect.attr('rx')).toBe('0');
    expect(rect.attr('ry')).toBe('0');
  });

  it('truncates long node label and renders uppercase tracked text without text-shadow', () => {
    const group = svg.append('g');
    const node = { width: 100, height: 30, eras: [{ name: 'A very very very long team name that should be truncated' }] };
    JerseyRenderer.addNodeLabel(group, node);
    const label = group.select('text.node-label');
    expect(label.text().endsWith('...')).toBe(true);
    expect(label.text()).toBe(label.text().toUpperCase());
    expect(label.attr('letter-spacing')).toBe('0.06em');
    expect(label.style('text-shadow')).toBe('none');
  });

  it('formats year range in IBM Plex Mono and uses contrast-aware ink', () => {
    const lightGroup = svg.append('g');
    const lightNode = {
      width: 160,
      height: 60,
      founding_year: 2000,
      dissolution_year: 2010,
      eras: [{ name: 'Visma', sponsors: [{ color: '#FACC15', prominence: 100 }] }]
    };
    JerseyRenderer.addNodeLabel(lightGroup, lightNode);
    const lightTexts = lightGroup.selectAll('text').nodes();
    expect(lightTexts[0].textContent).toBe('VISMA');
    expect(lightTexts[0].getAttribute('fill')).toBe('#0E131B');
    expect(lightTexts[1].textContent).toBe('2000-2010');
    expect(lightTexts[1].getAttribute('font-family')).toContain('IBM Plex Mono');
    expect(lightTexts[0].classList.contains('node-label')).toBe(true);
    expect(lightTexts[1].classList.contains('node-year-label')).toBe(true);
    expect(Number(lightTexts[0].getAttribute('data-label-width'))).toBeGreaterThan(0);

    const darkGroup = svg.append('g');
    const darkNode = {
      width: 160,
      height: 60,
      founding_year: 2020,
      dissolution_year: 2024,
      eras: [{ name: 'Dark Squad', sponsors: [{ color: '#111827', prominence: 100 }] }]
    };
    JerseyRenderer.addNodeLabel(darkGroup, darkNode);
    expect(darkGroup.select('text.node-label').attr('fill')).toBe('#F4F2EC');
  });

  it('shows a single year when founding_year equals dissolution_year and keeps year font smaller than team name', () => {
    const group = svg.append('g');
    const node = { width: 80, height: 80, founding_year: 2011, dissolution_year: 2011, eras: [{ name: 'Team Leopard - Trek' }] };
    JerseyRenderer.addNodeLabel(group, node);
    const nameEl = group.select('text.node-label');
    const yearEl = group.select('text.node-year-label');
    expect(yearEl.text()).toBe('2011');
    const nameSize = parseFloat(nameEl.attr('font-size'));
    const yearSize = parseFloat(yearEl.attr('font-size'));
    expect(yearSize).toBeLessThanOrEqual(nameSize);
  });

  it('adapts label ink dynamically to the era color directly behind the label and flags straddling seams', () => {
    const picnicNode = {
      width: 400,
      height: 60,
      eras: [
        { year: 2005, sponsors: [{ color: '#00A9E0', prominence: 100 }] },
        { year: 2015, sponsors: [{ color: '#000000', prominence: 100 }] },
        { year: 2024, sponsors: [{ color: '#00A9E0', prominence: 100 }] },
      ],
    };
    // Centered over the black middle era even though latest era is bright blue
    const overBlack = resolveAdaptiveLabelInk({
      node: picnicNode,
      labelCenterX: 200,
      labelWidth: 120,
      isDetailVisible: true,
    });
    expect(overBlack.primary).toBe('#F4F2EC');
    expect(overBlack.halo).toBeNull();

    // Straddling dark navy and bright yellow (like RIWAL CYCLING TEAM)
    const riwalNode = {
      width: 300,
      height: 60,
      dissolution_year: 2019,
      eras: [
        { year: 2010, sponsors: [{ color: '#003388', prominence: 100 }] },
        { year: 2015, sponsors: [{ color: '#FFD100', prominence: 100 }] },
      ],
    };
    const straddling = resolveAdaptiveLabelInk({
      node: riwalNode,
      labelCenterX: 170,
      labelWidth: 130,
      isDetailVisible: true,
    });
    expect(straddling.primary).toBe('#0E131B');
    expect(straddling.halo).toBe('#F4F2EC');
  });

  it('builds exact hard-edge gradient stops flipping ink precisely at era boundaries', () => {
    const riwalNode = {
      width: 300,
      height: 60,
      dissolution_year: 2019,
      eras: [
        { year: 2010, sponsors: [{ color: '#003388', prominence: 100 }] },
        { year: 2015, sponsors: [{ color: '#FFD100', prominence: 100 }] },
      ],
    };

    const result = buildSplitLabelGradientStops(riwalNode);
    expect(result.isSplit).toBe(true);
    expect(result.primaryStops).toEqual([
      { offset: '0%', color: '#F4F2EC' },
      { offset: '50%', color: '#F4F2EC' },
      { offset: '50%', color: '#0E131B' },
      { offset: '100%', color: '#0E131B' },
    ]);

    const uniformNode = {
      width: 200,
      height: 60,
      dissolution_year: 2022,
      eras: [
        { year: 2020, sponsors: [{ color: '#111827', prominence: 100 }] },
        { year: 2021, sponsors: [{ color: '#1E293B', prominence: 100 }] },
      ],
    };
    const uniform = buildSplitLabelGradientStops(uniformNode);
    expect(uniform.isSplit).toBe(false);
    expect(uniform.primaryStops).toEqual([
      { offset: '0%', color: '#F4F2EC' },
      { offset: '100%', color: '#F4F2EC' },
    ]);
  });
});
