export interface SitemapCatalogEntry {
  id: number | string;
  media_type: 'movie' | 'tv';
  title?: string;
  release_date?: string;
  first_air_date?: string;
}

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function normalizeOrigin(origin: string): string {
  const trimmed = (origin || 'https://stardusty.app').trim();
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

export function buildRobotsTxt(origin: string): string {
  const base = normalizeOrigin(origin);
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    ''
  ].join('\n');
}

export function buildSitemapXml(
  origin: string,
  entries: ReadonlyArray<SitemapCatalogEntry>,
  nowIso: string = new Date().toISOString().slice(0, 10)
): string {
  const base = normalizeOrigin(origin);
  const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
    { loc: `${base}/`, lastmod: nowIso, changefreq: 'daily', priority: '1.0' }
  ];

  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || (entry.id !== 0 && !entry.id)) continue;
    const key = `${entry.media_type}:${entry.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const lastmodRaw = entry.release_date || entry.first_air_date || '';
    const lastmod = /^\d{4}-\d{2}-\d{2}$/.test(lastmodRaw) ? lastmodRaw : nowIso;
    urls.push({
      loc: `${base}/?watch=${encodeURIComponent(`${entry.media_type}:${entry.id}`)}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.8'
    });
  }

  const body = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    body,
    '</urlset>',
    ''
  ].join('\n');
}

export function buildSchemaOrgJsonLd(origin: string): Record<string, unknown> {
  const base = normalizeOrigin(origin);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Stardusty',
        alternateName: ['Star Dusty', 'Stardusty 4K', 'Star Dusty Streaming'],
        url: `${base}/`,
        description:
          'Stream 4K movies, TV series, anime, and regional dramas on Stardusty (Star Dusty).',
        potentialAction: {
          '@type': 'SearchAction',
          target: `${base}/?q={search_term_string}`,
          'query-input': 'required name=search_term_string'
        }
      },
      {
        '@type': 'WebApplication',
        name: 'Stardusty 4K',
        alternateName: 'Star Dusty Movies',
        applicationCategory: 'EntertainmentApplication',
        operatingSystem: 'All',
        url: `${base}/`,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD'
        }
      }
    ]
  };
}
