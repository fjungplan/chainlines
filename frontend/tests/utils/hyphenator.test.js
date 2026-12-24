import { describe, it, expect } from 'vitest';
import { getHyphenLanguageForCountry, getWordBreakCandidates } from '../../src/utils/hyphenator';

describe('hyphenator', () => {
  it('maps team country codes to the matching TeX hyphenation language with en-us fallback', () => {
    expect(getHyphenLanguageForCountry('GER')).toBe('de');
    expect(getHyphenLanguageForCountry('AUT')).toBe('de');
    expect(getHyphenLanguageForCountry('SUI')).toBe('de');
    expect(getHyphenLanguageForCountry('FRA')).toBe('fr');
    expect(getHyphenLanguageForCountry('ITA')).toBe('it');
    expect(getHyphenLanguageForCountry('ESP')).toBe('es');
    expect(getHyphenLanguageForCountry('NED')).toBe('nl');
    expect(getHyphenLanguageForCountry('BEL')).toBe('nl');
    expect(getHyphenLanguageForCountry('DEN')).toBe('da');
    expect(getHyphenLanguageForCountry('NOR')).toBe('nb');
    expect(getHyphenLanguageForCountry('GBR')).toBe('en-us');
    expect(getHyphenLanguageForCountry('USA')).toBe('en-us');
    expect(getHyphenLanguageForCountry(null)).toBe('en-us');
  });

  it('splits CamelCase compound sponsor brands at their exact word boundary before dictionary lookup', () => {
    expect(getWordBreakCandidates('CeramicSpeed', 'DEN')).toContainEqual(['Ceramic-', 'Speed']);
    expect(getWordBreakCandidates('QuickStep', 'BEL')).toContainEqual(['Quick-', 'Step']);
  });

  it('uses real multi-language TeX hyphenation patterns for long single words', () => {
    const de = getWordBreakCandidates('Radgemeinschaft', 'GER');
    expect(de.length).toBeGreaterThan(0);
    // All candidate halves must keep at least 3 chars and rejoin cleanly (minus trailing hyphen)
    for (const [left, right] of de) {
      expect(left.endsWith('-')).toBe(true);
      expect(left.length - 1).toBeGreaterThanOrEqual(3);
      expect(right.length).toBeGreaterThanOrEqual(3);
      expect(`${left.slice(0, -1)}${right}`).toBe('Radgemeinschaft');
    }

    const da = getWordBreakCandidates('Vesthimmerland', 'DEN');
    expect(da.length).toBeGreaterThan(0);

    const es = getWordBreakCandidates('Monumental', 'ESP');
    expect(es.length).toBeGreaterThan(0);

    const fr = getWordBreakCandidates('Decathlon', 'FRA');
    expect(fr.length).toBeGreaterThan(0);

    const it = getWordBreakCandidates('Segafredo', 'ITA');
    expect(it.length).toBeGreaterThan(0);

    const nl = getWordBreakCandidates('Wielersport', 'NED');
    expect(nl.length).toBeGreaterThan(0);

    const nb = getWordBreakCandidates('Syklistforening', 'NOR');
    expect(nb.length).toBeGreaterThan(0);
  });

  it('does not hyphenate short words or words containing spaces/hyphens', () => {
    expect(getWordBreakCandidates('Alpecin', 'BEL')).toEqual([]);
    expect(getWordBreakCandidates('SANOFI-AVENTIS', 'FRA')).toEqual([]);
    expect(getWordBreakCandidates('Team Visma', 'NED')).toEqual([]);
  });
});
