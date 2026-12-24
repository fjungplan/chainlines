import { hyphenateSync as hyphenateEnUs } from 'hyphen/en-us';
import { hyphenateSync as hyphenateDe } from 'hyphen/de';
import { hyphenateSync as hyphenateFr } from 'hyphen/fr';
import { hyphenateSync as hyphenateIt } from 'hyphen/it';
import { hyphenateSync as hyphenateEs } from 'hyphen/es';
import { hyphenateSync as hyphenateNl } from 'hyphen/nl';
import { hyphenateSync as hyphenateDa } from 'hyphen/da';
import { hyphenateSync as hyphenateNb } from 'hyphen/nb';

const SOFT_HYPHEN = '\u00AD';
const MIN_WORD_LENGTH = 9;
const MIN_SEGMENT_LENGTH = 3;

const HYPHENATORS = {
  'en-us': hyphenateEnUs,
  de: hyphenateDe,
  fr: hyphenateFr,
  it: hyphenateIt,
  es: hyphenateEs,
  nl: hyphenateNl,
  da: hyphenateDa,
  nb: hyphenateNb,
};

const COUNTRY_TO_LANG = {
  GER: 'de',
  AUT: 'de',
  SUI: 'de',
  FRA: 'fr',
  MON: 'fr',
  LUX: 'fr',
  ITA: 'it',
  SMR: 'it',
  ESP: 'es',
  COL: 'es',
  ARG: 'es',
  MEX: 'es',
  CHI: 'es',
  ECU: 'es',
  NED: 'nl',
  BEL: 'nl', // Flemish uses standard Dutch TeX patterns
  DEN: 'da',
  NOR: 'nb',
  GBR: 'en-us',
  USA: 'en-us',
  AUS: 'en-us',
  IRL: 'en-us',
  CAN: 'en-us',
  NZL: 'en-us',
  RSA: 'en-us',
};

const breakCache = new Map();

/**
 * Resolve the TeX hyphenation pattern key for a team/era IOC country code.
 * Defaults to `'en-us'` for unknown or international sponsors.
 * @param {string|null|undefined} countryCode
 * @returns {'en-us'|'de'|'fr'|'it'|'es'|'nl'|'da'|'nb'}
 */
export function getHyphenLanguageForCountry(countryCode) {
  if (!countryCode || typeof countryCode !== 'string') return 'en-us';
  return COUNTRY_TO_LANG[countryCode.trim().toUpperCase()] || 'en-us';
}

/**
 * Return balanced 2-line hyphenated break candidates for a single word.
 * Priority:
 *  1. CamelCase compound boundaries (e.g. `CeramicSpeed` -> `Ceramic-` / `Speed`)
 *  2. Language-appropriate CTAN TeX dictionary patterns via `hyphen`
 *
 * Results are cached synchronously so zoom/pan interactions remain instant.
 * @param {string} word
 * @param {string|null|undefined} [countryCode=null]
 * @returns {Array<[string, string]>}
 */
export function getWordBreakCandidates(word, countryCode = null) {
  if (!word || typeof word !== 'string') return [];
  const trimmed = word.trim();
  if (trimmed.length < MIN_WORD_LENGTH || /[\s-]/.test(trimmed)) return [];

  const lang = getHyphenLanguageForCountry(countryCode);
  const cacheKey = `${lang}|${trimmed}`;
  if (breakCache.has(cacheKey)) return breakCache.get(cacheKey);

  const candidates = [];
  const mid = trimmed.length / 2;

  // 1. Check original-case CamelCase compound boundaries first (handles brand names like CeramicSpeed / QuickStep)
  for (let i = MIN_SEGMENT_LENGTH; i <= trimmed.length - MIN_SEGMENT_LENGTH; i += 1) {
    if (/[a-zà-öø-ÿ]/.test(trimmed[i - 1]) && /[A-ZÀ-ÖØ-Þ]/.test(trimmed[i])) {
      candidates.push([`${trimmed.slice(0, i)}-`, trimmed.slice(i)]);
    }
  }

  // If a compound boundary exists, return those cleanly without polluting with arbitrary mid-syllable cuts
  if (candidates.length > 0) {
    candidates.sort((a, b) => Math.abs((a[0].length - 1) - mid) - Math.abs((b[0].length - 1) - mid));
    breakCache.set(cacheKey, candidates);
    return candidates;
  }

  // 2. Fall back to CTAN TeX dictionary hyphenation patterns
  const hyphenateFn = HYPHENATORS[lang] || HYPHENATORS['en-us'];
  const hyphenated = hyphenateFn(trimmed, { hyphenChar: SOFT_HYPHEN });
  const parts = hyphenated.split(SOFT_HYPHEN);

  if (parts.length > 1) {
    const scored = [];
    for (let i = 1; i < parts.length; i += 1) {
      const left = parts.slice(0, i).join('');
      const right = parts.slice(i).join('');
      if (left.length < MIN_SEGMENT_LENGTH || right.length < MIN_SEGMENT_LENGTH) continue;
      scored.push([`${left}-`, right]);
    }
    scored.sort((a, b) => Math.abs((a[0].length - 1) - mid) - Math.abs((b[0].length - 1) - mid));
    candidates.push(...scored);
  }

  breakCache.set(cacheKey, candidates);
  return candidates;
}
