import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_ROOT = path.resolve(__dirname, '..');
const INDEX_HTML_PATH = path.join(FRONTEND_ROOT, 'index.html');
const PUBLIC_DIR = path.join(FRONTEND_ROOT, 'public');
const SRC_DIR = path.join(FRONTEND_ROOT, 'src');

function collectSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(js|jsx|ts|tsx|css)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('GDPR & static asset hygiene', () => {
  it('loads no external CDN stylesheets in index.html', () => {
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
    // Ignore metadata-only <link rel="canonical">; reject any external resource link
    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    const externalResourceLinks = linkTags.filter(
      (tag) => /href=["']https?:\/\//i.test(tag) && !/\brel=["']canonical["']/i.test(tag)
    );
    expect(externalResourceLinks).toEqual([]);
  });

  it('references an existing local favicon file in frontend/public', () => {
    const html = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
    const iconMatch = html.match(/<link[^>]+rel=["']icon["'][^>]+href=["']\/([^"']+)["']/i);
    expect(iconMatch).not.toBeNull();
    const faviconFile = iconMatch[1].split(/[?#]/)[0];
    const faviconPath = path.join(PUBLIC_DIR, faviconFile);
    expect(fs.existsSync(faviconPath)).toBe(true);
  });

  it('contains no remaining Bootstrap Icon (bi-*) class usages in frontend/src', () => {
    const files = collectSourceFiles(SRC_DIR);
    const offending = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      if (/\bbi-[a-z0-9-]+\b/.test(content)) {
        offending.push(path.relative(FRONTEND_ROOT, file));
      }
    }
    expect(offending).toEqual([]);
  });
});
