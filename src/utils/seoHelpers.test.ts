import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRobotsTxt, buildSchemaOrgJsonLd, buildSitemapXml, escapeXml } from './seoHelpers';

test('buildRobotsTxt includes Sitemap directive and disallows /api/', () => {
  const txt = buildRobotsTxt('https://stardusty.example/');
  assert.match(txt, /User-agent: \*/);
  assert.match(txt, /Disallow: \/api\//);
  assert.match(txt, /Sitemap: https:\/\/stardusty\.example\/sitemap\.xml/);
});

test('buildSitemapXml escapes URLs, deduplicates entries, and includes valid XML schema', () => {
  const xml = buildSitemapXml(
    'https://stardusty.example',
    [
      { id: 101, media_type: 'movie', release_date: '2025-05-01' },
      { id: 101, media_type: 'movie', release_date: '2025-05-01' },
      { id: 202, media_type: 'tv', first_air_date: '2024-11-10' }
    ],
    '2026-12-09'
  );

  assert.match(xml, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /https:\/\/stardusty\.example\/\?watch=movie%3A101/);
  assert.match(xml, /https:\/\/stardusty\.example\/\?watch=tv%3A202/);
  // Deduplicated: only 3 <url> elements (home + movie:101 + tv:202)
  assert.equal((xml.match(/<url>/g) || []).length, 3);
  assert.equal(escapeXml('<tag & "quote">'), '&lt;tag &amp; &quot;quote&quot;&gt;');
});

test('buildSchemaOrgJsonLd includes Stardusty and Star Dusty brand variations', () => {
  const ld = JSON.stringify(buildSchemaOrgJsonLd('https://stardusty.example'));
  assert.ok(ld.includes('Stardusty'));
  assert.ok(ld.includes('Star Dusty'));
  assert.ok(ld.includes('schema.org'));
});
