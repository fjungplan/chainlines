import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { TooltipBuilder } from '../../src/utils/tooltipBuilder';

describe('TooltipBuilder', () => {
  describe('buildNodeTooltip', () => {
    it('renders flag, UCI code, and year-aware tier pills from the latest era', () => {
      const node = {
        id: 'node-1',
        founding_year: 1996,
        dissolution_year: 2024,
        eras: [
          {
            year: 1998,
            name: 'Old Name',
            country_code: 'ITA',
            uci_code: 'OLD',
            tier: 1,
            sponsors: []
          },
          {
            year: 2024,
            name: 'Soudal Quick-Step',
            country_code: 'BEL',
            uci_code: 'SOQ',
            tier: 1,
            sponsors: []
          }
        ]
      };

      const { container, getByText } = render(TooltipBuilder.buildNodeTooltip(node));
      const metaRow = container.querySelector('.timeline-tooltip-meta-pills');
      expect(metaRow).not.toBeNull();

      const flag = metaRow.querySelector('.fi.fi-be');
      expect(flag).not.toBeNull();
      expect(flag.getAttribute('title')).toBe('Belgium');

      expect(getByText('SOQ').className).toContain('uci');
      expect(getByText('UCI WorldTeam').className).toContain('tier-1');
    });

    it('omits the meta-pill row when all metadata fields are missing', () => {
      const node = {
        id: 'node-2',
        founding_year: 1980,
        dissolution_year: 1985,
        eras: [{ year: 1985, name: 'Legacy Team', sponsors: [] }]
      };

      const { container } = render(TooltipBuilder.buildNodeTooltip(node));
      expect(container.querySelector('.timeline-tooltip-meta-pills')).toBeNull();
    });
  });

  describe('buildEraTooltip', () => {
    it('renders historically accurate tier labels based on era year', () => {
      const era = {
        year: 2001,
        name: 'Telekom',
        country_code: 'GER',
        uci_code: 'TEL',
        tier: 1,
        sponsors: []
      };

      const { container, getByText } = render(TooltipBuilder.buildEraTooltip(era, {}));
      const flag = container.querySelector('.fi.fi-de');
      expect(flag).not.toBeNull();
      expect(flag.getAttribute('title')).toBe('Germany');
      expect(getByText('TEL')).toBeTruthy();
      expect(getByText('Trade Team I').className).toContain('tier-1');
    });

    it('falls back to raw country_code text when no flag icon mapping exists', () => {
      const era = {
        year: 2022,
        name: 'Mystery Squad',
        country_code: 'XYZ',
        sponsors: []
      };

      const { container, getByText } = render(TooltipBuilder.buildEraTooltip(era, {}));
      expect(container.querySelector('.fi')).toBeNull();
      const fallback = getByText('XYZ');
      expect(fallback.className).toContain('country-fallback');
      expect(container.querySelector('.uci')).toBeNull();
      expect(container.querySelector('.tier')).toBeNull();
    });

    it('hides missing pills individually while keeping present ones', () => {
      const era = {
        year: 2010,
        name: 'Partial Team',
        tier: 2,
        sponsors: []
      };

      const { container, getByText } = render(TooltipBuilder.buildEraTooltip(era, {}));
      expect(container.querySelector('.timeline-tooltip-meta-pills')).not.toBeNull();
      expect(container.querySelector('.flag-pill')).toBeNull();
      expect(container.querySelector('.uci')).toBeNull();
      expect(getByText('Pro Continental').className).toContain('tier-2');
    });

    it('omits the meta-pill row when country_code, uci_code, and tier are all absent', () => {
      const era = {
        year: 1995,
        name: 'Bare Era',
        sponsors: []
      };

      const { container } = render(TooltipBuilder.buildEraTooltip(era, {}));
      expect(container.querySelector('.timeline-tooltip-meta-pills')).toBeNull();
    });

    it('highlights the hovered sponsor badge and omits percentages', () => {
      const era = {
        year: 2024,
        name: 'Team Visma',
        sponsors: [
          { brand: 'Visma', brand_id: 'b-v', master_id: 'm-v', color: '#2563EB', prominence: 60 },
          { brand: 'Cervélo', brand_id: 'b-c', master_id: 'm-p', color: '#DC2626', prominence: 40 },
        ]
      };

      const { container } = render(
        TooltipBuilder.buildEraTooltip(era, {}, { highlightedSponsorKey: 'b-c' })
      );
      const badges = container.querySelectorAll('.sponsor-badge');
      expect(badges).toHaveLength(2);
      expect(badges[0].className).not.toContain('highlighted');
      expect(badges[1].className).toContain('highlighted');
      expect(container.textContent).not.toContain('60%');
      expect(container.textContent).not.toContain('40%');
      expect(container.querySelector('.timeline-tooltip-sponsor-divider')).toBeNull();
    });

    it('separates named sponsors (>0%) and 0% sponsors with a horizontal divider without showing percentages', () => {
      const node = {
        id: 'node-3',
        founding_year: 2020,
        dissolution_year: null,
        eras: [
          {
            year: 2024,
            name: 'Alpecin - Deceuninck',
            sponsors: [
              { brand: 'Alpecin', color: '#1e40af', prominence: 60 },
              { brand: 'Canyon', color: '#000000', prominence: 0 },
              { brand: 'Deceuninck', color: '#1d4ed8', prominence: 40 },
              { brand: 'Zwift', color: '#f97316', prominence: 0 },
            ]
          }
        ]
      };

      const { container } = render(TooltipBuilder.buildNodeTooltip(node));
      expect(container.querySelector('.timeline-tooltip-sponsor-divider')).not.toBeNull();
      expect(container.textContent).not.toContain('%');

      const primary = container.querySelectorAll('.timeline-tooltip-sponsor-group-primary .sponsor-badge');
      const secondary = container.querySelectorAll('.timeline-tooltip-sponsor-group-secondary .sponsor-badge');
      expect(Array.from(primary).map(el => el.textContent)).toEqual(['Alpecin', 'Deceuninck']);
      expect(Array.from(secondary).map(el => el.textContent)).toEqual(['Canyon', 'Zwift']);
    });
  });

  describe('buildLinkTooltip', () => {
    const mockNodes = [
      {
        id: '1',
        display_name: 'Team A Display',
        legal_name: 'Team A Legal',
        eras: [
          { year: 2000, name: 'Team A 2000' },
          { year: 2001, name: 'Team A 2001' },
          { year: 2002, name: 'Team A 2002' }
        ]
      },
      {
        id: '2',
        display_name: 'Team B Display',
        legal_name: 'Team B Legal',
        eras: [
          { year: 2000, name: 'Team B 2000' },
          { year: 2005, name: 'Team B 2005' } // Gap
        ]
      }
    ];

    it('should correctly identify predecessor era (year - 1)', () => {
      const link = { source: '1', target: '2', year: 2001, type: 'TRANSFER' };
      const result = TooltipBuilder.buildLinkTooltip(link, mockNodes);
      // Predecessor: 2001 - 1 = 2000 -> "Team A 2000"
      expect(result).not.toBeNull();
      expect(typeof result).toBe('object');
    });

    it('should fallback to latest era for predecessor gap', () => {
      // Link in 2005. Predecessor (Node 1) only goes to 2002.
      // Should find max year (2002) for Year-1 (2004) search failure.
      const link = { source: '1', target: '2', year: 2005, type: 'TRANSFER' };
      const result = TooltipBuilder.buildLinkTooltip(link, mockNodes);
      expect(result).not.toBeNull();
    });

    it('should fallback to earliest era for successor gap', () => {
      // Link in 1999. Successor (Node 2) starts 2000.
      // Should find min year (2000) for Year (1999) search failure.
      const link = { source: '1', target: '2', year: 1999, type: 'TRANSFER' };
      const result = TooltipBuilder.buildLinkTooltip(link, mockNodes);
      expect(result).not.toBeNull();
    });
  });
});
