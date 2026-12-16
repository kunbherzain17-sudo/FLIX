import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRobotsTxt,
  buildSitemapXml,
  buildSchemaOrgJsonLd,
  escapeXml,
  DEFAULT_SEO_CATEGORY_PATHS,
  getDynamicSeoMetadata
} from './seoHelpers';

test('buildRobotsTxt includes Disallow /api/ and valid Sitemap URL', () => {
  const txt = buildRobotsTxt('https://stardusty.net/');
  assert.match(txt, /^User-agent: \*/m);
  assert.match(txt, /^Disallow: \/api\//m);
  assert.match(txt, /^Sitemap: https:\/\/stardusty\.net\/sitemap\.xml$/m);
});

test('buildSitemapXml escapes XML characters, deduplicates entries, and keeps valid format', () => {
  const xml = buildSitemapXml(
    'https://stardusty.net',
    [
      { id: 101, media_type: 'movie', release_date: '2026-05-01' },
      { id: 101, media_type: 'movie', release_date: '2026-05-01' },
      { id: 'live&1', media_type: 'tv', first_air_date: '2026-04-12' }
    ],
    '2026-12-09'
  );
  assert.ok(xml.startsWith('<?xml version="1.0"'));
  assert.ok(xml.includes('https://stardusty.net/?watch=101&amp;type=movie'));
  assert.ok(xml.includes('https://stardusty.net/?watch=live%261&amp;type=tv'));
  // Root + 2 unique items = 3 <url> blocks
  assert.equal(xml.match(/<url>/g)?.length, 3);

  const xmlWithCategories = buildSitemapXml(
    'https://stardusty.net',
    [{ id: 93405, media_type: 'tv' }],
    '2026-12-09',
    DEFAULT_SEO_CATEGORY_PATHS
  );
  assert.ok(xmlWithCategories.includes('https://stardusty.net/?tab=kdrama'));
});

test('buildSchemaOrgJsonLd produces valid Organization, WebSite, and WebApplication JSON-LD for Stardusty', () => {
  const schema = buildSchemaOrgJsonLd('https://stardusty.net/', [{ id: 93405, media_type: 'tv', title: 'Squid Game' }]);
  assert.equal(schema['@context'], 'https://schema.org');
  const graph = schema['@graph'] as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(graph));
  assert.equal(graph[0]['@type'], 'Organization');
  assert.equal(graph[0].name, 'Stardusty');
  assert.equal(graph[1]['@type'], 'WebSite');
  assert.equal(graph[2]['@type'], 'WebApplication');
  assert.equal(graph[3]['@type'], 'ItemList');
});

test('getDynamicSeoMetadata generates Stardusty-focused metadata per tab and title', () => {
  const home = getDynamicSeoMetadata('home');
  assert.equal(home.title, 'Stardusty — Watch Free Movies, TV Shows & Anime Online in 4K');
  assert.match(home.description, /Watch free movies, TV shows, anime/i);

  const kdrama = getDynamicSeoMetadata('kdrama');
  assert.match(kdrama.title, /K-Drama/i);
  assert.match(kdrama.title, /Stardusty/);

  const watched = getDynamicSeoMetadata('home', '', 'Squid Game');
  assert.match(watched.title, /Squid Game/);
  assert.match(watched.title, /Stardusty/);
});

test('escapeXml escapes all unsafe XML entities', () => {
  assert.equal(escapeXml(`a&b<c>"d"'e'`), 'a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;');
});
