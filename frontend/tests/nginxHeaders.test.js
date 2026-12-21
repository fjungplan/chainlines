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
});
