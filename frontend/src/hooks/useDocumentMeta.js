import { useEffect } from 'react';

const SITE_BASE_URL = 'https://chainlines.cc';
const DEFAULT_TITLE = 'ChainLines — Professional Cycling Team Lineage Timeline';
const DEFAULT_DESCRIPTION =
  'Explore the history and evolution of professional cycling teams from 1900 to today — rebrands, mergers, splits, and title sponsors in an interactive lineage timeline.';

function setMetaTag(attrName, attrValue, content) {
  let tag = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attrName, attrValue);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function setCanonicalLink(href) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

/**
 * Synchronize document title, meta description, canonical URL, Open Graph tags,
 * and optional route-specific JSON-LD structured data.
 *
 * @param {Object} params
 * @param {string} [params.title]
 * @param {string} [params.description]
 * @param {string} [params.canonicalPath]
 * @param {Object|null} [params.jsonLd]
 */
export function useDocumentMeta({ title, description, canonicalPath, jsonLd = null } = {}) {
  const jsonLdSerialized = jsonLd ? JSON.stringify(jsonLd) : null;

  useEffect(() => {
    const resolvedTitle = title || DEFAULT_TITLE;
    const resolvedDescription = description || DEFAULT_DESCRIPTION;
    const resolvedCanonical = canonicalPath
      ? `${SITE_BASE_URL}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`
      : `${SITE_BASE_URL}/`;

    document.title = resolvedTitle;
    setMetaTag('name', 'description', resolvedDescription);
    setMetaTag('property', 'og:title', resolvedTitle);
    setMetaTag('property', 'og:description', resolvedDescription);
    setMetaTag('property', 'og:url', resolvedCanonical);
    setCanonicalLink(resolvedCanonical);

    const existingScript = document.head.querySelector('script#route-json-ld');
    if (jsonLdSerialized) {
      const script = existingScript || document.createElement('script');
      script.id = 'route-json-ld';
      script.type = 'application/ld+json';
      script.textContent = jsonLdSerialized;
      if (!existingScript) {
        document.head.appendChild(script);
      }
    } else if (existingScript) {
      existingScript.remove();
    }

    return () => {
      const script = document.head.querySelector('script#route-json-ld');
      if (script) script.remove();
    };
  }, [title, description, canonicalPath, jsonLdSerialized]);
}
