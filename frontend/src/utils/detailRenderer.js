import * as d3 from 'd3';
import { ZOOM_THRESHOLDS } from './zoomLevelManager';
import { JerseyRenderer } from './jerseyRenderer';
import { computeSponsorBands, getSponsorBandLabelMetrics } from './sponsorBands';

/**
 * Resolve which era inside a merged sponsor band sits under a local X offset.
 * @param {Object} band
 * @param {number} localX
 * @param {number} startYear
 * @param {number} totalYears
 * @param {number} nodeWidth
 * @returns {Object}
 */
function findEraAtLocalX(band, localX, startYear, totalYears, nodeWidth) {
  if (!band?.eras || band.eras.length <= 1 || !nodeWidth || totalYears <= 0) {
    return band?.eras?.[0];
  }
  const hoveredYear = Math.floor(startYear + (localX / nodeWidth) * totalYears);
  let matched = band.eras[0];
  for (const era of band.eras) {
    if (era.year <= hoveredYear) {
      matched = era;
    } else {
      break;
    }
  }
  return matched;
}

export class DetailRenderer {
  /**
   * Render detailed link types when zoomed in
   */
  static renderDetailedLinks(g, links, scale) {
    // IMPORTANT: Viscous connectors have filled blobs + dotted outline paths.
    // Keep fills fully opaque and avoid changing overall opacity here.
    g.selectAll('.links path.link-outline-top, .links path.link-outline-bottom')
      .attr('stroke-width', d => {
        const baseWidth = 2;
        // Thicker lines for merges/splits
        const multiplier = (d.type === 'MERGE' || d.type === 'SPLIT') ? 1.5 : 1;
        return baseWidth * multiplier;
      });

    g.selectAll('.links path.link-fill')
      .attr('opacity', 1);

    // Arrowheads removed for Viscous Connectors
    // this.addArrowheads(g, links);
  }

  static addArrowheads(g, links) {
    // Deprecated for Viscous Connectors
  }

  /**
   * Add era timeline within node at detail level
   */

  static renderEraTimeline(
    nodeGroup,
    node,
    scale,
    svg,
    onEraHover,
    onEraHoverEnd,
    thresholds = null,
    onSponsorClick = null
  ) {
    // Use provided thresholds or fall back to static import
    const THRESHOLDS = thresholds || ZOOM_THRESHOLDS;

    const eras = node.eras;
    if (!eras || eras.length === 0) {
      nodeGroup.selectAll('.era-segment').remove();
      nodeGroup.selectAll('.sponsor-band').remove();
      return false;
    }

    if (scale < THRESHOLDS.DETAIL_VISIBLE) {
      nodeGroup.selectAll('.era-segment').remove();
      nodeGroup.selectAll('.sponsor-band').remove();
      return false;
    }

    // Use full height for eras
    const timelineHeight = node.height;
    const y = 0;
    const startYear = eras[0].year;

    // Calculate effective end year
    // Calculate effective end year matching LayoutCalculator logic
    const currentYear = new Date().getFullYear();
    const lastEra = eras[eras.length - 1]; // Eras are sorted by year from GraphBuilder

    // Check if team is "Active" (last era is recent)
    // Must match LayoutCalculator logic to ensure internal proportion matches external node width
    const isActive = lastEra && lastEra.year >= (currentYear - 1);

    let effectiveEndYear;
    if (node.dissolution_year) {
      effectiveEndYear = node.dissolution_year + 1;
    } else if (isActive) {
      effectiveEndYear = currentYear + 1;
    } else {
      // Zombie/Inactive: Cap at last era end to match node width
      effectiveEndYear = lastEra ? lastEra.year + 1 : startYear + 1;
    }

    const totalYears = effectiveEndYear - startYear;

    if (totalYears <= 0) return false;

    // Prepare data with pre-calculated positions to keep join clean
    const eraData = eras.map((era, index) => {
      const nextEra = eras[index + 1];
      const eraEndYear = nextEra ? nextEra.year : effectiveEndYear;
      const eraDuration = eraEndYear - era.year;

      if (eraDuration <= 0) return null;

      const width = (eraDuration / totalYears) * node.width;
      const x = ((era.year - startYear) / totalYears) * node.width;

      // Determine fill style based on zoom level
      let fillStyle = '#ccc';
      if (scale >= THRESHOLDS.HIGH_DETAIL && svg) {
        // High zoom: Use jersey gradient
        // Ensure ID is safe for CSS selectors (cannot start with number)
        const uniqueId = `nid-${era.id || node.id}-${index}`;
        const gradientId = JerseyRenderer.createEraGradient(svg, era, uniqueId);
        if (gradientId) {
          fillStyle = `url(#${gradientId})`;
        } else {
          fillStyle = era.sponsors?.[0]?.color || '#ccc';
        }
      } else {
        // Medium zoom (0.8 - 1.2): Use solid color
        fillStyle = era.sponsors?.[0]?.color || '#ccc';
      }

      return {
        id: era.id || `${node.id}-era-${index}`, // Ensure unique key if possible
        x,
        y: 0, // Top of node
        width: Math.max(0, width),
        height: timelineHeight,
        fill: fillStyle,
        originalEra: era // Pass original era object for tooltip
      };
    }).filter(d => d !== null);

    nodeGroup.selectAll('.era-segment')
      .data(eraData, d => d.id)
      .join(
        enter => enter.insert('rect', 'text') // Insert before text labels
          .attr('class', 'era-segment')
          .attr('rx', 0)
          .attr('ry', 0)
          .attr('shape-rendering', 'crispEdges')
          .attr('stroke', 'none')
          .attr('opacity', 1)
          .attr('x', d => d.x)
          .attr('y', d => d.y)
          .attr('width', d => d.width)
          .attr('height', d => d.height)
          .attr('fill', d => d.fill)
          .style('cursor', 'pointer') // Indicate interactability
          .on('mouseenter', (event, d) => {
            if (onEraHover) onEraHover(event, d.originalEra, node);
          })
          .on('mousemove', (event, d) => {
            if (onEraHover) onEraHover(event, d.originalEra, node);
          })
          .on('mouseleave', (event) => {
            if (onEraHoverEnd) onEraHoverEnd(event);
          }),
        update => update
          .attr('x', d => d.x)
          .attr('y', d => d.y)
          .attr('width', d => d.width)
          .attr('height', d => d.height)
          .attr('fill', d => d.fill),
        exit => exit.remove()
      );

    // At HIGH_DETAIL zoom, overlay merged clickable sponsor bands with name-only labels.
    if (scale >= THRESHOLDS.HIGH_DETAIL) {
      const bands = computeSponsorBands({
        eras,
        nodeWidth: node.width,
        nodeHeight: timelineHeight,
        effectiveEndYear,
      });

      const handleBandHover = (event, band) => {
        if (!onEraHover) return;
        const [localX] = d3.pointer(event, nodeGroup.node());
        const hoveredEra = findEraAtLocalX(band, localX, startYear, totalYears, node.width);
        if (hoveredEra) {
          onEraHover(event, hoveredEra, node, band.sponsorKey, band);
        }
      };

      nodeGroup.selectAll('.sponsor-band')
        .data(bands, (b) => b.key)
        .join(
          enter => {
            const bandGroup = enter.append('g')
              .attr('class', 'sponsor-band')
              .style('cursor', (b) => (b.masterId ? 'pointer' : 'default'));

            bandGroup.append('rect')
              .attr('class', 'sponsor-band-rect')
              .attr('shape-rendering', 'crispEdges');

            bandGroup.append('text')
              .attr('class', 'sponsor-band-label')
              .attr('text-anchor', 'middle')
              .attr('dominant-baseline', 'middle')
              .attr('font-family', 'Inter, sans-serif')
              .attr('font-weight', '600')
              .style('pointer-events', 'none');

            return bandGroup;
          },
          update => update,
          exit => exit.remove()
        )
        .each(function (band) {
          const bandGroup = d3.select(this);
          bandGroup
            .style('cursor', band.masterId ? 'pointer' : 'default')
            .on('mouseenter', (event) => handleBandHover(event, band))
            .on('mousemove', (event) => handleBandHover(event, band))
            .on('mouseleave', (event) => {
              if (onEraHoverEnd) onEraHoverEnd(event);
            })
            .on('click', (event) => {
              if (band.masterId && onSponsorClick) {
                event.stopPropagation();
                onSponsorClick(band);
              }
            });

          bandGroup.select('rect.sponsor-band-rect')
            .attr('x', band.x)
            .attr('y', band.y)
            .attr('width', band.width)
            .attr('height', band.height)
            .attr('fill', band.color);

          const labelMetrics = getSponsorBandLabelMetrics(
            {
              ...band,
              nodeHeight: timelineHeight,
            },
            scale
          );
          const labelEl = bandGroup.select('text.sponsor-band-label');
          if (labelMetrics.visible) {
            const bandInk = band.textColor === '#000000' ? '#0E131B' : '#F4F2EC';
            const centerX = band.x + band.width / 2;
            const centerY = band.y + band.height / 2;
            const lines = labelMetrics.lines && labelMetrics.lines.length > 0
              ? labelMetrics.lines
              : [labelMetrics.text];

            labelEl
              .style('display', null)
              .attr('x', centerX)
              .attr('y', centerY)
              .attr('fill', bandInk)
              .attr('font-size', `${labelMetrics.fontSize}px`)
              .attr('letter-spacing', '0.07em')
              .attr('data-band-x', band.x)
              .attr('data-band-width', band.width)
              .attr('data-label-width', labelMetrics.estimatedWidth.toFixed(2))
              .style('text-shadow', 'none')
              .text('');

            if (lines.length === 1) {
              labelEl.text(lines[0].toUpperCase());
            } else {
              const stepEm = labelMetrics.lineHeight || 1.12;
              const startDy = -((lines.length - 1) * stepEm) / 2;
              lines.forEach((line, idx) => {
                labelEl.append('tspan')
                  .attr('x', centerX)
                  .attr('dy', idx === 0 ? `${startDy}em` : `${stepEm}em`)
                  .attr('dominant-baseline', 'middle')
                  .text(line.toUpperCase());
              });
            }
          } else {
            labelEl.style('display', 'none').text('');
          }
        });

      return bands.length > 0;
    }

    nodeGroup.selectAll('.sponsor-band').remove();
    return false;
  }
}
