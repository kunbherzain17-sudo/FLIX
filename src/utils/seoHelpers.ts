export interface SitemapCatalogEntry {
  id: number | string;
  media_type: 'movie' | 'tv';
  release_date?: string;
  first_air_date?: string;
  title?: string;
}

export const DEFAULT_SEO_CATEGORY_PATHS: readonly string[] = [
  '/?tab=movies',
  '/?tab=tv',
  '/?tab=4k',
  '/?tab=kdrama',
  '/?tab=bollywood',
  '/?tab=anime',
  '/?tab=pakistani',
  '/?tab=popular'
];

export interface DynamicSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
}

export function getDynamicSeoMetadata(
  tab: string,
  searchQuery?: string,
  selectedTitle?: string | null
): DynamicSeoMeta {
  if (selectedTitle) {
    return {
      title: `${selectedTitle} | Watch Free on Stardusty (Star Dusty)`,
      description: `Watch and download ${selectedTitle} in 4K Ultra HD, 1080p Full HD, Hindi, Korean & English dubs on Stardusty — Star Dusty Streaming.`,
      canonicalPath: '/'
    };
  }
  const cleanSearch = (searchQuery || '').trim();
  if (cleanSearch) {
    return {
      title: `${cleanSearch} - Search Results | Stardusty`,
      description: `Search results for "${cleanSearch}" on Stardusty (Star Dusty). Stream Movies, TV Series, K-Drama, Anime & Bollywood in 4K HD.`,
      canonicalPath: `/?q=${encodeURIComponent(cleanSearch)}`
    };
  }

  switch (tab) {
    case 'movies':
      return {
        title: 'Watch 4K Movies Online Free | Stardusty (Star Dusty)',
        description: 'Stream Hollywood, Bollywood & International 4K Ultra HD movies with offline downloads on Stardusty.',
        canonicalPath: '/?tab=movies'
      };
    case 'tv':
      return {
        title: 'TV Series & Web Shows in 4K HD | Stardusty',
        description: 'Binge full seasons and latest episodes of trending TV series and originals on Stardusty (Star Dusty).',
        canonicalPath: '/?tab=tv'
      };
    case '4k':
      return {
        title: '4K Ultra HD Movies & Series | Stardusty',
        description: 'Stream 4K Ultra HD movies and series with instant playback and offline downloads on Stardusty.',
        canonicalPath: '/?tab=4k'
      };
    case 'kdrama':
      return {
        title: 'Watch K-Drama Online Free in HD & Subtitles | Stardusty',
        description: 'Stream top Korean Dramas (K-Drama), Squid Game, Queen of Tears & Korean movies with Hindi & English dubs on Stardusty.',
        canonicalPath: '/?tab=kdrama'
      };
    case 'bollywood':
      return {
        title: 'Bollywood Movies & Hindi Web Series | Stardusty',
        description: 'Watch blockbuster Bollywood movies and Hindi series in 4K HD with offline downloads on Stardusty.',
        canonicalPath: '/?tab=bollywood'
      };
    case 'anime':
      return {
        title: 'Watch Anime Sub & Dub in 1080p & 4K | Stardusty',
        description: 'Stream trending Anime series and anime movies in Japanese sub and English/Hindi dub on Stardusty.',
        canonicalPath: '/?tab=anime'
      };
    case 'downloads':
      return {
        title: 'Offline Downloads Library | Stardusty',
        description: 'Watch your downloaded 4K, 1080p, and 720p movies and episodes offline anytime inside Stardusty.',
        canonicalPath: '/?tab=downloads'
      };
    default:
      return {
        title: 'Stardusty — Watch 4K Movies, Series, K-Drama, Anime & Bollywood Free',
        description: 'Stardusty (Star Dusty) — Your free ad-free 4K streaming app for Movies, TV Series, K-Dramas, Bollywood, Anime & Offline Downloads.',
        canonicalPath: '/'
      };
  }
}

export function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`
  ].join('\n');
}

export function buildSitemapXml(
  origin: string,
  entries: SitemapCatalogEntry[],
  nowIso: string = new Date().toISOString().split('T')[0],
  extraCategoryPaths: readonly string[] = []
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const seen = new Set<string>();
  const urlTags: string[] = [];

  urlTags.push(
    `  <url>\n    <loc>${escapeXml(`${cleanOrigin}/`)}</loc>\n    <lastmod>${escapeXml(nowIso)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`
  );

  for (const catPath of extraCategoryPaths) {
    const cleanPath = catPath.startsWith('/') ? catPath : `/${catPath}`;
    const fullUrl = `${cleanOrigin}${cleanPath}`;
    if (seen.has(fullUrl)) continue;
    seen.add(fullUrl);
    urlTags.push(
      `  <url>\n    <loc>${escapeXml(fullUrl)}</loc>\n    <lastmod>${escapeXml(nowIso)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>`
    );
  }

  for (const item of entries) {
    const key = `${item.media_type}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const loc = `${cleanOrigin}/?watch=${encodeURIComponent(String(item.id))}&type=${item.media_type}`;
    const rawDate = item.release_date || item.first_air_date;
    const lastmod = rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : nowIso;
    urlTags.push(
      `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urlTags,
    '</urlset>'
  ].join('\n');
}

export function buildSchemaOrgJsonLd(origin: string, topItems: SitemapCatalogEntry[] = []): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Organization',
      '@id': `${cleanOrigin}/#organization`,
      name: 'Stardusty',
      alternateName: ['Star Dusty', 'Stardusty Streaming'],
      url: cleanOrigin,
      logo: `${cleanOrigin}/pwa-512x512.png`
    },
    {
      '@type': 'WebSite',
      '@id': `${cleanOrigin}/#website`,
      name: 'Stardusty',
      alternateName: ['Star Dusty', 'Stardusty Movies & K-Drama'],
      url: cleanOrigin,
      publisher: { '@id': `${cleanOrigin}/#organization` },
      potentialAction: {
        '@type': 'SearchAction',
        target: `${cleanOrigin}/?q={search_term_string}`,
        'query-input': 'required name=search_term_string'
      }
    },
    {
      '@type': 'WebApplication',
      '@id': `${cleanOrigin}/#app`,
      name: 'Stardusty — Star Dusty Streaming',
      url: cleanOrigin,
      applicationCategory: 'EntertainmentApplication',
      operatingSystem: 'All',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD'
      },
      description:
        'Stardusty (Star Dusty) free ad-free 4K streaming web app for Movies, TV Series, K-Drama, Anime, Bollywood & Offline Downloads.'
    }
  ];

  if (topItems.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: 'Trending on Stardusty',
      itemListElement: topItems.slice(0, 12).map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${cleanOrigin}/?watch=${encodeURIComponent(String(item.id))}&type=${item.media_type}`,
        name: item.title || `Title ${item.id}`
      }))
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph
  };
}
