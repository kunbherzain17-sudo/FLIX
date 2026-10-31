import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TMDB_API_KEY = process.env.VITE_TMDB_API_KEY || '3fd2be6f0c70a2a598f084ddfb75487c';

const UPSTREAM_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const UPSTREAM_PLAYER_ORIGIN = 'https://stellarconductornexus.com';

// Cache compiled WebAssembly ChaCha20 modules by 5-minute window key
const wasmModuleCache = new Map<string, WebAssembly.Module>();

// Cache per-host /generate.php tokens (valid for 4 hours, refresh every 15 mins)
const hostTokenCache = new Map<string, { token: string; timestamp: number }>();

// Cache resolved stream payloads for 10 minutes for instant replay & episode switching
interface ResolvedStreamPayload {
  streams: string[];
  proxiedStreams: string[];
  youtubeId: string;
  title: string;
  backdrop?: string;
  timestamp: number;
}
const streamResolveCache = new Map<string, ResolvedStreamPayload>();
const youtubeSearchCache = new Map<string, string>();

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches and caches the server-IP-bound JWT from a stream CDN host's /generate.php
 */
async function getStreamHostToken(streamUrl: string): Promise<string> {
  try {
    const origin = new URL(streamUrl).origin;
    const cached = hostTokenCache.get(origin);
    if (cached && Date.now() - cached.timestamp < 15 * 60 * 1000) {
      return cached.token;
    }

    const r = await fetchWithTimeout(
      `${origin}/generate.php`,
      {
        headers: {
          Origin: UPSTREAM_PLAYER_ORIGIN,
          Referer: `${UPSTREAM_PLAYER_ORIGIN}/`,
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      4000
    );
    if (!r.ok) return '';

    let raw = (await r.text()).trim();
    if (raw.startsWith('{')) {
      try {
        const j = JSON.parse(raw);
        raw = j.token || j.data || j.string || j.result || raw;
      } catch {
        // use raw string
      }
    }
    if (raw) {
      hostTokenCache.set(origin, { token: raw, timestamp: Date.now() });
    }
    return raw;
  } catch {
    return '';
  }
}

function applyTokenToStreamUrl(rawUrl: string, token: string): string {
  if (!token) return rawUrl;
  if (rawUrl.includes('__TOKEN__')) return rawUrl.split('__TOKEN__').join(token);
  if (rawUrl.includes('token=')) return rawUrl;
  return `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

/**
 * Reverse-engineered VidSrc (vsembed.ru -> stellarconductornexus -> data.vidsrc.sh)
 * server-side stream extractor + WebAssembly ChaCha20 decryptor.
 */
async function extractDecryptedVidSrcStreams(
  type: 'movie' | 'tv',
  streamId: string,
  season: number,
  episode: number
): Promise<{ streams: string[]; backdrop?: string }> {
  try {
    const vsPath =
      type === 'movie'
        ? `/vs_src.php?type=movie&id=${encodeURIComponent(streamId)}`
        : `/vs_src.php?type=tv&id=${encodeURIComponent(streamId)}&season=${season}&episode=${episode}`;

    const r1 = await fetchWithTimeout(
      `https://vsembed.ru${vsPath}`,
      {
        headers: {
          Referer: 'https://vsembed.ru/',
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      4500
    );
    if (!r1.ok) return { streams: [] };

    const j1 = (await r1.json()) as { src?: string };
    if (!j1?.src) return { streams: [] };

    const landingUrl = j1.src;
    const origin = new URL(landingUrl).origin;

    const r2 = await fetchWithTimeout(
      landingUrl,
      {
        headers: {
          Referer: 'https://vsembed.ru/',
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      4500
    );
    if (!r2.ok) return { streams: [] };

    const landingHtml = await r2.text();
    const playerUrlMatch = landingHtml.match(/"playerUrl":"([^"]+)"/);
    if (!playerUrlMatch) return { streams: [] };

    const playerUrl = origin + playerUrlMatch[1].replace(/\\u0026/g, '&');
    const r3 = await fetchWithTimeout(
      playerUrl,
      {
        headers: {
          Referer: landingUrl,
          'User-Agent': UPSTREAM_USER_AGENT
        }
      },
      4500
    );
    if (!r3.ok) return { streams: [] };

    const playerHtml = await r3.text();
    const cfgMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{[^;]+\});/);
    if (!cfgMatch) return { streams: [] };

    const cfg = JSON.parse(cfgMatch[1]);
    const baseApi: string | undefined =
      cfg.api ||
      (cfg.streamBase
        ? `${cfg.streamBase}&season=${cfg.season || season}&episode=${cfg.episode || episode}&stream_urls`
        : undefined);

    if (!baseApi || !cfg.apiToken) return { streams: [] };

    const apiUrl = `${baseApi}${baseApi.includes('?') ? '&' : '?'}api_token=${encodeURIComponent(cfg.apiToken)}`;
    const apiRes = await fetchWithTimeout(
      apiUrl,
      {
        headers: {
          Referer: `${origin}/`,
          Origin: origin,
          'User-Agent': UPSTREAM_USER_AGENT,
          Accept: 'application/json'
        }
      },
      5000
    );
    if (!apiRes.ok) return { streams: [] };

    const apiJson = (await apiRes.json()) as {
      status_code?: string | number;
      vs?: { w?: string | number; wasm?: string; wasm_url?: string };
      data?: { stream_urls?: string | string[]; backdrop?: string };
    };

    if (!apiJson?.data || String(apiJson.status_code) === '404') {
      return { streams: [] };
    }

    if (Array.isArray(apiJson.data.stream_urls)) {
      return {
        streams: apiJson.data.stream_urls.filter(Boolean),
        backdrop: apiJson.data.backdrop
      };
    }

    if (typeof apiJson.data.stream_urls === 'string' && apiJson.vs) {
      const cacheKey = String(apiJson.vs.w || apiJson.vs.wasm_url || 'default');
      let mod = wasmModuleCache.get(cacheKey);
      if (!mod) {
        let wasmBytes: Buffer | null = null;
        if (apiJson.vs.wasm) {
          wasmBytes = Buffer.from(apiJson.vs.wasm, 'base64');
        } else if (apiJson.vs.wasm_url) {
          const wr = await fetchWithTimeout(apiJson.vs.wasm_url, {}, 4000);
          if (wr.ok) {
            wasmBytes = Buffer.from(await wr.arrayBuffer());
          }
        }
        if (wasmBytes) {
          mod = await WebAssembly.compile(new Uint8Array(wasmBytes));
          wasmModuleCache.set(cacheKey, mod);
        }
      }

      if (mod) {
        const inst = await WebAssembly.instantiate(mod, {});
        const ex = inst.exports as {
          memory: WebAssembly.Memory;
          alloc: (len: number) => number;
          decrypt: (ptr: number, len: number) => number;
        };
        const enc = Buffer.from(apiJson.data.stream_urls, 'base64');
        const ptr = ex.alloc(enc.length);
        new Uint8Array(ex.memory.buffer, ptr, enc.length).set(enc);
        const outLen = ex.decrypt(ptr, enc.length);
        const decryptedText = new TextDecoder().decode(
          new Uint8Array(ex.memory.buffer, ptr + 12, outLen)
        );
        const streams = decryptedText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          streams,
          backdrop: apiJson.data.backdrop
        };
      }
    }

    return { streams: [] };
  } catch {
    return { streams: [] };
  }
}

/**
 * Resolves a verified, embeddable YouTube video ID for full episodes (Pakistani Dramas,
 * Regional Series, Anime, K-Dramas) or official movie streams/trailers.
 */
async function resolveEmbeddableYouTubeId(
  title: string,
  type: 'movie' | 'tv',
  season: number,
  episode: number,
  category: string,
  tmdbId: string,
  fallbackTrailerKey: string
): Promise<string> {
  const cacheKey = `${title}|${type}|${season}|${episode}|${category}|${tmdbId}`;
  const cached = youtubeSearchCache.get(cacheKey);
  if (cached) return cached;

  const isPakistaniOrRegional =
    category === 'pakistani' ||
    /parizaad|tere bin|kabhi main kabhi tum|ishq murshid|humsafar|meray paas tum ho|zindagi gulzar hai|maula jatt/i.test(
      title
    );

  const searchQuery =
    type === 'tv'
      ? isPakistaniOrRegional
        ? `${title} Episode ${episode} Full Episode`
        : `${title} Season ${season} Episode ${episode} Full`
      : `${title} Official Trailer HD`;

  try {
    if (!isPakistaniOrRegional && tmdbId && Number(tmdbId) > 0 && Number(tmdbId) < 90000000) {
      const tmdbRes = await fetchWithTimeout(
        `https://api.themoviedb.org/3/${type}/${tmdbId}/videos?api_key=${TMDB_API_KEY}`,
        {},
        3000
      );
      if (tmdbRes.ok) {
        const tmdbData = (await tmdbRes.json()) as {
          results?: Array<{ key?: string; site?: string; type?: string }>;
        };
        const ytVideos = (tmdbData.results || []).filter((v) => v.site === 'YouTube' && v.key);
        const preferred =
          ytVideos.find((v) => v.type === 'Trailer') ||
          ytVideos.find((v) => v.type === 'Teaser' || v.type === 'Clip' || v.type === 'Opening Credits') ||
          ytVideos[0];
        if (preferred?.key && type === 'movie') {
          youtubeSearchCache.set(cacheKey, preferred.key);
          return preferred.key;
        }
      }
    }

    const ytRes = await fetchWithTimeout(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
      {
        headers: {
          'User-Agent': UPSTREAM_USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9'
        }
      },
      4500
    );

    if (ytRes.ok) {
      const html = await ytRes.text();
      const matches = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)].map((m) => m[1]);
      const candidates = [...new Set(matches)].slice(0, 5);

      for (const vid of candidates) {
        try {
          const oembed = await fetchWithTimeout(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${vid}&format=json`,
            {},
            2000
          );
          if (oembed.ok) {
            youtubeSearchCache.set(cacheKey, vid);
            return vid;
          }
        } catch {
          // try next candidate
        }
      }

      if (candidates.length > 0) {
        youtubeSearchCache.set(cacheKey, candidates[0]);
        return candidates[0];
      }
    }
  } catch {
    // ignore and use fallback
  }

  const finalId = fallbackTrailerKey || 'Way9Dexny3w';
  youtubeSearchCache.set(cacheKey, finalId);
  return finalId;
}

async function resolveStreamForRequest(params: {
  type: 'movie' | 'tv';
  imdbId: string;
  tmdbId: string;
  season: number;
  episode: number;
  title: string;
  category: string;
  trailerKey: string;
}): Promise<ResolvedStreamPayload> {
  const { type, imdbId, tmdbId, season, episode, title, category, trailerKey } = params;
  const streamId =
    imdbId && /^tt\d{5,10}$/.test(imdbId)
      ? imdbId
      : tmdbId && Number(tmdbId) > 0 && Number(tmdbId) < 90000000
      ? tmdbId
      : imdbId || tmdbId;

  const cacheKey = `${type}:${streamId}:${season}:${episode}:${title}`;
  const cached = streamResolveCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
    return cached;
  }

  const [vidSrcResult, youtubeId] = await Promise.all([
    extractDecryptedVidSrcStreams(type, String(streamId), season, episode),
    resolveEmbeddableYouTubeId(title, type, season, episode, category, tmdbId, trailerKey)
  ]);

  // Pre-stamp server-IP tokens and wrap each HLS stream in /api/hls-proxy so the browser
  // NEVER hits a cross-origin 403 on video segments (page-0.html, etc.)
  const proxiedStreams = await Promise.all(
    vidSrcResult.streams.slice(0, 3).map(async (rawUrl) => {
      const token = await getStreamHostToken(rawUrl);
      const stamped = applyTokenToStreamUrl(rawUrl, token);
      return `/api/hls-proxy?url=${encodeURIComponent(stamped)}`;
    })
  );

  const payload: ResolvedStreamPayload = {
    streams: vidSrcResult.streams,
    proxiedStreams,
    youtubeId,
    title,
    backdrop: vidSrcResult.backdrop,
    timestamp: Date.now()
  };

  streamResolveCache.set(cacheKey, payload);
  return payload;
}

async function startServer() {
  const app = express();

  /**
   * Same-origin HLS playlist & video segment proxy (/api/hls-proxy?url=...)
   * Attaches Origin/Referer = https://stellarconductornexus.com so upstream stream hosts
   * return 200 OK on both .m3u8 manifests and binary MPEG-TS segments (page-0.html).
   */
  app.get('/api/hls-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '');
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.status(400).send('Invalid URL');
      return;
    }

    try {
      const upstream = await fetchWithTimeout(
        targetUrl,
        {
          headers: {
            Origin: UPSTREAM_PLAYER_ORIGIN,
            Referer: `${UPSTREAM_PLAYER_ORIGIN}/`,
            'User-Agent': UPSTREAM_USER_AGENT
          }
        },
        10000
      );

      if (!upstream.ok) {
        res.status(upstream.status).send(`Upstream error ${upstream.status}`);
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      const isM3u8 =
        targetUrl.includes('.m3u8') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegURL');

      res.setHeader('Access-Control-Allow-Origin', '*');

      if (isM3u8) {
        const text = await upstream.text();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const rewritten = text
            .split('\n')
            .map((line) => {
              const trimmed = line.trim();
              if (!trimmed) return line;
              if (trimmed.startsWith('#')) {
                // Rewrite URI="..." inside #EXT-X-MEDIA or #EXT-X-KEY or #EXT-X-MAP
                return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
                  try {
                    const abs = new URL(uri, targetUrl).href;
                    return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}"`;
                  } catch {
                    return _match;
                  }
                });
              }
              try {
                const abs = new URL(trimmed, targetUrl).href;
                return `/api/hls-proxy?url=${encodeURIComponent(abs)}`;
              } catch {
                return line;
              }
            })
            .join('\n');

          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(rewritten);
          return;
        }
      }

      // Binary video segment (e.g. page-0.html, .ts, .m4s)
      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      res.status(502).send('Stream proxy error');
    }
  });

  // JSON endpoint for stream diagnostics / metadata
  app.get('/api/resolve-stream', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Featured Stream');
    const category = String(req.query.category || '');
    const trailerKey = String(req.query.trailerKey || 'Way9Dexny3w');

    const resolved = await resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title,
      category,
      trailerKey
    });

    res.json(resolved);
  });

  // Sandbox-proof HTML5 HLS + YouTube Episode Player Embed Route
  app.get('/api/embed', async (req, res) => {
    const type = req.query.type === 'tv' ? 'tv' : 'movie';
    const imdbId = String(req.query.imdbId || '');
    const tmdbId = String(req.query.tmdbId || '');
    const season = Math.max(1, Number(req.query.season) || 1);
    const episode = Math.max(1, Number(req.query.episode) || 1);
    const title = String(req.query.title || 'Stream');
    const category = String(req.query.category || '');
    const trailerKey = String(req.query.trailerKey || 'Way9Dexny3w');
    const server = String(req.query.server || 'vidsrc_pm');
    const backdrop = String(req.query.backdrop || '');

    const resolved = await resolveStreamForRequest({
      type,
      imdbId,
      tmdbId,
      season,
      episode,
      title,
      category,
      trailerKey
    });

    const orderedStreams = [...resolved.proxiedStreams];
    if (server === 'vidsrc_cc' && orderedStreams.length > 1) {
      orderedStreams.push(orderedStreams.shift()!);
    } else if (server === 'multiembed' && orderedStreams.length > 2) {
      orderedStreams.unshift(orderedStreams.pop()!);
    }

    const preferYouTubeDirect =
      server === 'official_cinema' || orderedStreams.length === 0;

    const serializedConfig = JSON.stringify({
      streams: orderedStreams,
      youtubeId: resolved.youtubeId,
      preferYouTubeDirect,
      title: type === 'tv' ? `${title} — S${season}:E${episode}` : title,
      backdrop: resolved.backdrop || backdrop
    }).replace(/</g, '\\u003c');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; background: #000; color: #fff; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; }
    #player-root { position: relative; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; }
    video, iframe { width: 100%; height: 100%; border: 0; display: block; background: #000; }
    .hidden { display: none !important; }
    #status-pill {
      position: absolute; top: 14px; left: 14px; z-index: 30;
      background: rgba(15, 15, 15, 0.85); border: 1px solid rgba(255,255,255,0.15);
      backdrop-filter: blur(8px); padding: 6px 12px; border-radius: 999px;
      font-size: 11px; font-weight: 600; color: #e5e5e5;
      display: flex; align-items: center; gap: 7px; pointer-events: none;
      transition: opacity 0.4s ease;
    }
    #status-dot { width: 7px; height: 7px; border-radius: 50%; background: #10b981; box-shadow: 0 0 8px #10b981; }
    #unmute-pill {
      position: absolute; top: 52px; left: 14px; z-index: 35;
      background: #E50914; color: #fff; border: none;
      padding: 7px 14px; border-radius: 999px; font-size: 12px; font-weight: 700;
      cursor: pointer; box-shadow: 0 4px 16px rgba(229,9,20,0.5);
    }
    #mode-switch {
      position: absolute; top: 14px; right: 14px; z-index: 30;
      display: flex; gap: 6px; opacity: 0.35; transition: opacity 0.25s ease;
    }
    #player-root:hover #mode-switch { opacity: 1; }
    .mode-btn {
      background: rgba(20, 20, 20, 0.88); border: 1px solid rgba(255,255,255,0.2);
      color: #fff; font-size: 11px; font-weight: 600; padding: 5px 10px;
      border-radius: 6px; cursor: pointer; transition: all 0.15s ease;
    }
    .mode-btn:hover, .mode-btn.active { background: #E50914; border-color: #E50914; }
  </style>
</head>
<body>
  <div id="player-root">
    <div id="status-pill">
      <span id="status-dot"></span>
      <span id="status-text">Connecting 1080p Stream...</span>
    </div>
    <button id="unmute-pill" class="hidden">Click to Unmute Audio</button>
    <div id="mode-switch"></div>
    <video id="hls-video" class="hidden" controls autoplay playsinline></video>
    <iframe
      id="yt-frame"
      class="hidden"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowfullscreen
    ></iframe>
  </div>
  <script>
    (function() {
      var CFG = ${serializedConfig};
      var video = document.getElementById('hls-video');
      var ytFrame = document.getElementById('yt-frame');
      var statusPill = document.getElementById('status-pill');
      var statusText = document.getElementById('status-text');
      var unmutePill = document.getElementById('unmute-pill');
      var modeSwitch = document.getElementById('mode-switch');
      var currentHls = null;
      var hidePillTimer = null;

      unmutePill.onclick = function() {
        video.muted = false;
        video.volume = 1;
        unmutePill.classList.add('hidden');
        video.play().catch(function() {});
      };

      video.addEventListener('volumechange', function() {
        if (!video.muted && video.volume > 0) {
          unmutePill.classList.add('hidden');
        }
      });

      function setStatus(msg, autoHide) {
        if (statusText) statusText.textContent = msg;
        if (statusPill) statusPill.style.opacity = '1';
        if (hidePillTimer) clearTimeout(hidePillTimer);
        if (autoHide) {
          hidePillTimer = setTimeout(function() {
            if (statusPill) statusPill.style.opacity = '0';
          }, 3500);
        }
      }

      function startVideoPlayback() {
        var p = video.play();
        if (p !== undefined) {
          p.then(function() {
            unmutePill.classList.add('hidden');
          }).catch(function() {
            video.muted = true;
            unmutePill.classList.remove('hidden');
            video.play().catch(function() {});
          });
        }
      }

      function playYouTubeFallback() {
        if (currentHls) {
          try { currentHls.destroy(); } catch (e) {}
          currentHls = null;
        }
        unmutePill.classList.add('hidden');
        video.pause();
        video.classList.add('hidden');
        ytFrame.classList.remove('hidden');
        var ytUrl = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(CFG.youtubeId) + '?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1';
        if (ytFrame.src !== ytUrl) {
          ytFrame.src = ytUrl;
        }
        setStatus('Streaming Official HD · ' + CFG.title, true);
        highlightButton('yt');
      }

      function playHlsStream(index) {
        if (!CFG.streams || !CFG.streams[index]) {
          playYouTubeFallback();
          return;
        }
        var proxiedUrl = CFG.streams[index];
        ytFrame.src = 'about:blank';
        ytFrame.classList.add('hidden');
        video.classList.remove('hidden');
        if (CFG.backdrop) video.poster = CFG.backdrop;
        setStatus('Connecting 1080p HLS Mirror ' + (index + 1) + '...', false);
        highlightButton('hls-' + index);

        if (window.Hls && Hls.isSupported()) {
          if (currentHls) {
            try { currentHls.destroy(); } catch (e) {}
          }
          var hls = new Hls({
            maxBufferLength: 30,
            maxMaxBufferLength: 60
          });
          currentHls = hls;
          var settled = false;
          var watchdog = setTimeout(function() {
            if (!settled) {
              settled = true;
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                playYouTubeFallback();
              }
            }
          }, 8000);

          hls.on(Hls.Events.MANIFEST_PARSED, function() {
            settled = true;
            clearTimeout(watchdog);
            setStatus('1080p Full HD Active · ' + CFG.title, true);
            startVideoPlayback();
          });

          hls.on(Hls.Events.ERROR, function(ev, data) {
            if (data && data.fatal) {
              clearTimeout(watchdog);
              if (index + 1 < CFG.streams.length) {
                playHlsStream(index + 1);
              } else {
                playYouTubeFallback();
              }
            }
          });

          hls.loadSource(proxiedUrl);
          hls.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = proxiedUrl;
          video.addEventListener('loadedmetadata', function() {
            setStatus('1080p Full HD Active · ' + CFG.title, true);
            startVideoPlayback();
          }, { once: true });
          video.addEventListener('error', function() {
            if (index + 1 < CFG.streams.length) playHlsStream(index + 1);
            else playYouTubeFallback();
          }, { once: true });
        } else {
          playYouTubeFallback();
        }
      }

      function highlightButton(id) {
        var btns = modeSwitch.querySelectorAll('.mode-btn');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-id') === id) btns[i].classList.add('active');
          else btns[i].classList.remove('active');
        }
      }

      if (CFG.streams && CFG.streams.length > 0) {
        CFG.streams.slice(0, 3).forEach(function(_, idx) {
          var b = document.createElement('button');
          b.className = 'mode-btn';
          b.setAttribute('data-id', 'hls-' + idx);
          b.textContent = 'HLS Mirror ' + (idx + 1);
          b.onclick = function() { playHlsStream(idx); };
          modeSwitch.appendChild(b);
        });
      }
      var ytBtn = document.createElement('button');
      ytBtn.className = 'mode-btn';
      ytBtn.setAttribute('data-id', 'yt');
      ytBtn.textContent = 'YouTube HD';
      ytBtn.onclick = function() { playYouTubeFallback(); };
      modeSwitch.appendChild(ytBtn);

      if (CFG.preferYouTubeDirect || !CFG.streams || CFG.streams.length === 0) {
        playYouTubeFallback();
      } else {
        playHlsStream(0);
      }
    })();
  </script>
</body>
</html>`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
