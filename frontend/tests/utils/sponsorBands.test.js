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
});
