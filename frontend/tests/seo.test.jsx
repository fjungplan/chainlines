import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { useDocumentMeta } from '../src/hooks/useDocumentMeta';

const FRONTEND_ROOT = path.resolve(__dirname, '..');

function MetaProbe(props) {
  useDocumentMeta(props);
  return <div>probe</div>;
}

describe('SEO static files and metadata', () => {
  it('ships robots.txt allowing crawlers and disallowing private routes', () => {
    const robotsPath = path.join(FRONTEND_ROOT, 'public', 'robots.txt');
    const content = fs.readFileSync(robotsPath, 'utf-8');
    expect(content).toContain('Allow: /');
    expect(content).toContain('Disallow: /admin');
    expect(content).toContain('Disallow: /audit-log');
    expect(content).toContain('Disallow: /maintenance');
    expect(content).toContain('Disallow: /me');
    expect(content).toContain('Disallow: /login');
    expect(content).toContain('Sitemap: https://chainlines.cc/sitemap.xml');
  });

  it('ships llms.txt summarizing ChainLines, CC-BY-SA 4.0 license, and public APIs', () => {
    const llmsPath = path.join(FRONTEND_ROOT, 'public', 'llms.txt');
    const content = fs.readFileSync(llmsPath, 'utf-8');
    expect(content).toContain('# ChainLines');
    expect(content).toContain('CC-BY-SA 4.0');
    expect(content).toContain('/api/v1/timeline');
    expect(content).toContain('/api/v1/teams/{node_id}/history');
    expect(content).toContain('/api/v1/sponsors/masters/{master_id}/history');
    expect(content).toContain('https://chainlines.cc/sitemap.xml');
  });

  it('includes baseline meta, Open Graph, canonical, and Dataset JSON-LD in index.html', () => {
    const html = fs.readFileSync(path.join(FRONTEND_ROOT, 'index.html'), 'utf-8');
    expect(html).toContain('name="description"');
    expect(html).toContain('rel="canonical"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('application/ld+json');
    expect(html).toContain('"Dataset"');
    expect(html).toContain('CC-BY-SA-4.0');
  });

  describe('useDocumentMeta', () => {
    beforeEach(() => {
      document.head.innerHTML = '';
      document.title = 'ChainLines';
    });

    it('updates title, description, canonical, og tags, and cleans up route JSON-LD', () => {
      const { unmount } = render(
        <MetaProbe
          title="Team Visma — ChainLines"
          description="Historical eras for Team Visma."
          canonicalPath="/team/abc-123"
          jsonLd={{ '@context': 'https://schema.org', '@type': 'SportsOrganization', name: 'Team Visma' }}
        />
      );

      expect(document.title).toBe('Team Visma — ChainLines');
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
        'Historical eras for Team Visma.'
      );
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
        'https://chainlines.cc/team/abc-123'
      );
      expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
        'Team Visma — ChainLines'
      );
      const ld = document.querySelector('script#route-json-ld');
      expect(ld).not.toBeNull();
      expect(JSON.parse(ld.textContent)['@type']).toBe('SportsOrganization');

      unmount();
      cleanup();
      expect(document.querySelector('script#route-json-ld')).toBeNull();
    });
  });
});
