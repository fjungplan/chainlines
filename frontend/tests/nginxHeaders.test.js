import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const NGINX_CONF_PATH = path.resolve(__dirname, '..', 'nginx.conf');

const REQUIRED_HEADERS = [
  'X-Content-Type-Options',
  'Referrer-Policy',
  'X-Frame-Options',
  'Permissions-Policy',
];

function extractLocationBlocks(conf) {
  const blocks = [];
  const regex = /location\s+[^{]+\{([^}]*)\}/g;
  let match;
  while ((match = regex.exec(conf)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

describe('frontend nginx security headers', () => {
  it('sets all baseline security headers in every location block defining add_header', () => {
    const conf = fs.readFileSync(NGINX_CONF_PATH, 'utf-8');
    const blocks = extractLocationBlocks(conf);
    expect(blocks.length).toBeGreaterThanOrEqual(2);

    // Because Nginx drops server-level add_header whenever a location sets add_header,
    // each block must include the baseline security headers directly.
    for (const block of blocks) {
      for (const header of REQUIRED_HEADERS) {
        expect(block).toContain(`add_header ${header}`);
        expect(block).toMatch(new RegExp(`add_header\\s+${header}\\s+[^;]+always;`));
      }
    }
  });

  it('prevents 1-year caching on un-hashed /favicon.svg and cache-busts references', () => {
    const conf = fs.readFileSync(NGINX_CONF_PATH, 'utf-8');
    const faviconBlockMatch = conf.match(/location\s+=\s+\/favicon\.svg\s*\{([^}]*)\}/);
    expect(faviconBlockMatch).not.toBeNull();
    expect(faviconBlockMatch[1]).toContain('no-cache');
    expect(faviconBlockMatch[1]).toContain('must-revalidate');

    const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf-8');
    const mainLayout = fs.readFileSync(
      path.resolve(__dirname, '..', 'src', 'components', 'layout', 'MainLayout.jsx'),
      'utf-8'
    );
    expect(indexHtml).toMatch(/href="\/favicon\.svg\?v=\d+"/);
    expect(mainLayout).toMatch(/src="\/favicon\.svg\?v=\d+"/);
  });
});
