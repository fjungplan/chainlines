import { describe, it, expect } from 'vitest';
import { computeSponsorBands, getSponsorBandLabelMetrics } from '../../src/utils/sponsorBands';

describe('sponsorBands', () => {
  it('merges consecutive eras when sponsor keeps same color, vertical position, and prominence', () => {
    const eras = [
      { year: 2020, sponsors: [{ brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#FACC15', prominence: 60 }, { brand: 'Cervélo', brand_id: 'b-c', master_id: 'm-p', color: '#DC2626', prominence: 40 }] },
      { year: 2021, sponsors: [{ brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#FACC15', prominence: 60 }, { brand: 'Cervélo', brand_id: 'b-c', master_id: 'm-p', color: '#DC2626', prominence: 40 }] },
      { year: 2022, sponsors: [{ brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#FACC15', prominence: 60 }, { brand: 'Cervélo', brand_id: 'b-c', master_id: 'm-p', color: '#DC2626', prominence: 40 }] },
    ];

    const bands = computeSponsorBands({ eras, nodeWidth: 300, nodeHeight: 100, effectiveEndYear: 2023 });
    expect(bands).toHaveLength(2);

    const jumbo = bands.find((b) => b.brand === 'Jumbo');
    expect(jumbo.startYear).toBe(2020);
    expect(jumbo.endYear).toBe(2022);
    expect(jumbo.x).toBeCloseTo(0);
    expect(jumbo.width).toBeCloseTo(300);
    expect(jumbo.y).toBeCloseTo(0);
    expect(jumbo.height).toBeCloseTo(60);
    expect(jumbo.masterId).toBe('m-j');
    expect(jumbo.textColor).toBe('#000000'); // readable dark text on yellow

    const cervelo = bands.find((b) => b.brand === 'Cervélo');
    expect(cervelo.y).toBeCloseTo(60);
    expect(cervelo.height).toBeCloseTo(40);
    expect(cervelo.textColor).toBe('#FFFFFF'); // readable white text on red
  });

  it('starts a new band when prominence percentage or vertical position changes', () => {
    const eras = [
      { year: 2020, sponsors: [{ brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#EAB308', prominence: 60 }, { brand: 'Visma', brand_id: 'b-v', master_id: 'm-v', color: '#1D4ED8', prominence: 40 }] },
      { year: 2021, sponsors: [{ brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#EAB308', prominence: 50 }, { brand: 'Visma', brand_id: 'b-v', master_id: 'm-v', color: '#1D4ED8', prominence: 50 }] },
      { year: 2022, sponsors: [{ brand: 'Visma', brand_id: 'b-v', master_id: 'm-v', color: '#1D4ED8', prominence: 50 }, { brand: 'Jumbo', brand_id: 'b-j', master_id: 'm-j', color: '#EAB308', prominence: 50 }] },
    ];

    const bands = computeSponsorBands({ eras, nodeWidth: 300, nodeHeight: 100, effectiveEndYear: 2023 });
    const jumboBands = bands.filter((b) => b.brand === 'Jumbo');
    expect(jumboBands).toHaveLength(3);
    expect(jumboBands.map((b) => [b.startYear, b.endYear, b.y, b.height])).toEqual([
      [2020, 2020, 0, 60],
      [2021, 2021, 0, 50],
      [2022, 2022, 50, 50],
    ]);
  });

  it('starts a new band when sponsor color override changes', () => {
    const eras = [
      { year: 2020, sponsors: [{ brand: 'Movistar', brand_id: 'b-m', master_id: 'm-m', color: '#1E40AF', prominence: 100 }] },
      { year: 2021, sponsors: [{ brand: 'Movistar', brand_id: 'b-m', master_id: 'm-m', color: '#00A9E0', prominence: 100 }] },
    ];

    const bands = computeSponsorBands({ eras, nodeWidth: 200, nodeHeight: 60, effectiveEndYear: 2022 });
    expect(bands).toHaveLength(2);
    expect(bands[0].color).toBe('#1E40AF');
    expect(bands[1].color).toBe('#00A9E0');
  });

  it('splits into separate bands when an intervening era has a different or empty sponsor list', () => {
    const eras = [
      { year: 2020, sponsors: [{ brand: 'Alpha', brand_id: 'b-a', master_id: 'm-a', color: '#111111', prominence: 100 }] },
      { year: 2021, sponsors: [] },
      { year: 2022, sponsors: [{ brand: 'Alpha', brand_id: 'b-a', master_id: 'm-a', color: '#111111', prominence: 100 }] },
    ];

    const bands = computeSponsorBands({ eras, nodeWidth: 300, nodeHeight: 60, effectiveEndYear: 2023 });
    expect(bands).toHaveLength(2);
    expect(bands[0].startYear).toBe(2020);
    expect(bands[0].endYear).toBe(2020);
    expect(bands[1].startYear).toBe(2022);
    expect(bands[1].endYear).toBe(2022);
  });

  it('merges visually contiguous eras stretched by DetailRenderer when sponsor stays unchanged', () => {
    const eras = [
      { year: 2020, sponsors: [{ brand: 'Alpha', brand_id: 'b-a', master_id: 'm-a', color: '#111111', prominence: 100 }] },
      { year: 2022, sponsors: [{ brand: 'Alpha', brand_id: 'b-a', master_id: 'm-a', color: '#111111', prominence: 100 }] },
    ];

    const bands = computeSponsorBands({ eras, nodeWidth: 300, nodeHeight: 60, effectiveEndYear: 2023 });
    expect(bands).toHaveLength(1);
    expect(bands[0].startYear).toBe(2020);
    expect(bands[0].endYear).toBe(2022);
    expect(bands[0].width).toBeCloseTo(300);
  });

  it('returns name-only label metrics and hides label when band is too small', () => {
    const large = getSponsorBandLabelMetrics({ brand: 'Rabobank', width: 200, height: 30 });
    expect(large.visible).toBe(true);
    expect(large.text).toBe('Rabobank');
    expect(large.text).not.toContain('%');
    expect(large.text).not.toMatch(/\d{4}/);

    const tiny = getSponsorBandLabelMetrics({ brand: 'TinyCo', width: 8, height: 4 });
    expect(tiny.visible).toBe(false);
  });

  it('merges 7+ identical consecutive eras even when per-year widths are repeating decimals', () => {
    // Reproduces live Leopard Pro Cycling (2014-2022) & Riwal (2015-2020) drift split
    // nodeWidth=2000 over 11 years = 181.8181818... (accumulates >0.001 drift if rounded per step)
    const allEras = [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022].map((year) => ({
      year,
      sponsors: year < 2014
        ? [
          { brand: 'Leopard', brand_id: 'b-l', master_id: 'm-l', color: '#76CED3', prominence: 60 },
          { brand: 'Trek', brand_id: 'b-t', master_id: 'm-t', color: '#FF0000', prominence: 40 },
        ]
        : [
          { brand: 'Leopard', brand_id: 'b-l', master_id: 'm-l', color: '#76CED3', prominence: 100 },
          { brand: 'Trek', brand_id: 'b-t', master_id: 'm-t', color: '#FF0000', prominence: 0 },
        ],
    }));

    const bands = computeSponsorBands({ eras: allEras, nodeWidth: 2000, nodeHeight: 120, effectiveEndYear: 2023 });
    const leopardFullBands = bands.filter((b) => b.brand === 'Leopard' && b.height === 120);
    expect(leopardFullBands).toHaveLength(1);
    expect(leopardFullBands[0].startYear).toBe(2014);
    expect(leopardFullBands[0].endYear).toBe(2022);
  });

  it('scales font size proportionally to slice height without a hardcoded 12px world-unit cap', () => {
    const metrics = getSponsorBandLabelMetrics({
      brand: 'Leopard',
      width: 700,
      height: 120,
      nodeHeight: 120,
    });
    expect(metrics.visible).toBe(true);
    expect(metrics.fontSize).toBeGreaterThan(24);
    expect(metrics.fontSize).toBeLessThanOrEqual(42);
  });

  it('hides individual slice labels when rendered screen pixels are too small to read', () => {
    const band = { brand: 'Segafredo', width: 60, height: 18, nodeHeight: 60 };
    // At scale 0.4 -> 24px wide, 7.2px tall on screen (unreadable speck -> hide)
    expect(getSponsorBandLabelMetrics(band, 0.4).visible).toBe(false);
    // At scale 1.0 -> 60px wide, 18px tall on screen (readable -> show)
    expect(getSponsorBandLabelMetrics(band, 1.0).visible).toBe(true);
  });

  it('wraps or hyphenates multi-word and long sponsor names to maximize font size without overflowing width', () => {
    const wrapped = getSponsorBandLabelMetrics({
      brand: 'Burgos Monumental',
      width: 110,
      height: 50,
      nodeHeight: 70,
    });
    expect(wrapped.visible).toBe(true);
    expect(wrapped.lines.length).toBe(2);
    expect(wrapped.estimatedWidth).toBeLessThanOrEqual(110 * 0.92);

    const hyphenated = getSponsorBandLabelMetrics({
      brand: 'CeramicSpeed',
      countryCode: 'DEN',
      width: 68,
      height: 44,
      nodeHeight: 80,
    });
    expect(hyphenated.visible).toBe(true);
    expect(hyphenated.lines).toEqual(['Ceramic-', 'Speed']);
    expect(hyphenated.estimatedWidth).toBeLessThanOrEqual(68 * 0.92);
  });

  it('keeps single-line uppercase sponsor labels strictly inside band bounds', () => {
    const metrics = getSponsorBandLabelMetrics({
      brand: 'SANOFI-AVENTIS',
      width: 90,
      height: 22,
      nodeHeight: 60,
    });
    expect(metrics.visible).toBe(true);
    expect(metrics.estimatedWidth).toBeLessThanOrEqual(90 * 0.92);
  });
});
