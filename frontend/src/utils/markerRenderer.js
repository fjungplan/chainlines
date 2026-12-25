import * as d3 from 'd3';
import { VISUALIZATION } from '../constants/visualization';
import { TooltipBuilder } from './tooltipBuilder';

const SEAM_COLOR = '#E8E5DD';
const CASING_COLOR = '#0E131B';

/**
 * Renders Option B same-swimlane transition markers: a crisp full-height vertical
 * Bone seam line (solid for Legal Transfer, dashed for Spiritual Succession) with
 * a Deep Navy casing and a generous invisible hitbox for effortless tooltip hovering.
 */
export class MarkerRenderer {
  static getMarkerDimensions(layout) {
    const nodeHeight = layout?.nodeHeight || VISUALIZATION.NODE_HEIGHT;
    const strokeWidth = Math.max(2, nodeHeight * 0.06);
    const casingWidth = strokeWidth + Math.max(2, nodeHeight * 0.04);
    const dashLen = Number((strokeWidth * 2.2).toFixed(2));
    const gapLen = Number((strokeWidth * 1.5).toFixed(2));

    return {
      lineHeight: nodeHeight,
      halfHeight: nodeHeight / 2,
      strokeWidth,
      hoverStrokeWidth: Math.max(3, nodeHeight * 0.09),
      casingWidth,
      hitboxWidth: Math.max(14, nodeHeight * 0.35),
      dashArray: `${dashLen},${gapLen}`,
    };
  }

  static render(g, links, layout, setTooltip, callbacks = {}) {
    const { onHover = null, onHoverEnd = null } = callbacks;
    const markerData = links.filter((d) => d.sameSwimlane && d.path === null);

    let markerGroup = g.select('.transition-markers');
    if (markerGroup.empty()) {
      markerGroup = g.append('g').attr('class', 'transition-markers');
    }

    const { halfHeight, strokeWidth, hoverStrokeWidth, casingWidth, hitboxWidth, dashArray } = this.getMarkerDimensions(layout);

    const markers = markerGroup
      .selectAll('g.transition-marker')
      .data(markerData, (d) => `marker-${d.source}-${d.target}-${d.year || ''}-${d.type || ''}`)
      .join('g')
      .attr('class', 'transition-marker')
      .attr('data-source', (d) => d.source)
      .attr('data-target', (d) => d.target)
      .style('cursor', 'pointer')
      .on('mouseenter', function (event, d) {
        d3.select(this).select('line.transition-marker-line').attr('stroke-width', hoverStrokeWidth);
        if (onHover) onHover(event, d, this);
        const content = TooltipBuilder.buildLinkTooltip(d, layout?.nodes || []);
        if (content) {
          setTooltip({ visible: true, content, position: { x: event.clientX, y: event.clientY } });
        }
      })
      .on('mousemove', (event) => {
        setTooltip((prev) => ({ ...prev, position: { x: event.clientX, y: event.clientY } }));
      })
      .on('mouseleave', function (event, d) {
        d3.select(this).select('line.transition-marker-line').attr('stroke-width', strokeWidth);
        if (onHoverEnd) onHoverEnd(event, d, this);
        setTooltip({ visible: false, content: null, position: null });
      });

    // Deep Navy casing keeps Bone seam legible over bright yellow/white bars
    markers
      .selectAll('line.transition-marker-casing')
      .data((d) => [d])
      .join('line')
      .attr('class', 'transition-marker-casing')
      .attr('x1', (d) => d.targetX)
      .attr('y1', (d) => d.targetY - halfHeight)
      .attr('x2', (d) => d.targetX)
      .attr('y2', (d) => d.targetY + halfHeight)
      .attr('stroke', CASING_COLOR)
      .attr('stroke-width', casingWidth)
      .style('pointer-events', 'none');

    // Pure vertical Bone seam line (solid = Legal Transfer, dashed = Spiritual Succession)
    markers
      .selectAll('line.transition-marker-line')
      .data((d) => [d])
      .join('line')
      .attr('class', 'transition-marker-line')
      .attr('x1', (d) => d.targetX)
      .attr('y1', (d) => d.targetY - halfHeight)
      .attr('x2', (d) => d.targetX)
      .attr('y2', (d) => d.targetY + halfHeight)
      .attr('stroke', SEAM_COLOR)
      .attr('stroke-width', strokeWidth)
      .attr('stroke-dasharray', (d) => (d.type === 'SPIRITUAL_SUCCESSION' ? dashArray : 'none'))
      .style('pointer-events', 'none');

    // Generous invisible hover hitbox so hovering thin seam lines is effortless
    markers
      .selectAll('line.transition-marker-hitbox')
      .data((d) => [d])
      .join('line')
      .attr('class', 'transition-marker-hitbox')
      .attr('x1', (d) => d.targetX)
      .attr('y1', (d) => d.targetY - halfHeight)
      .attr('x2', (d) => d.targetX)
      .attr('y2', (d) => d.targetY + halfHeight)
      .attr('stroke', 'transparent')
      .attr('stroke-width', hitboxWidth)
      .style('pointer-events', 'stroke');
  }
}
