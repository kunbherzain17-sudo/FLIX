import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function disableViteClientWebSocketPlugin() {
  return {
    name: 'disable-vite-client-websocket',
    apply: 'serve' as const,
    enforce: 'post' as const,
    transform(code: string, id: string) {
      const normalizedId = id.replace(/\\/g, '/');
      if (!normalizedId.includes('vite/dist/client/client.mjs') && !normalizedId.includes('/@vite/client')) {
        return null;
      }
      if (!code.includes('createWebSocketModuleRunnerTransport')) {
        return null;
      }
      const patched = code.replace(
        /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
        'let wsTransport = { async connect() {}, async disconnect() {}, send() {} };'
      );
      if (patched === code) return null;
      return { code: patched, map: null };
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      disableViteClientWebSocketPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'Stardusty — Stream Movies & Series',
          short_name: 'Stardusty',
          description: 'Stream 4K movies, top-rated series, anime, Bollywood, and Pakistani dramas in crisp HD.',
          theme_color: '#080205',
          background_color: '#000000',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        devOptions: {
          enabled: true,
          type: 'module'
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/sitemap\.xml$/, /^\/robots\.txt$/],
          runtimeCaching: [
            {
              urlPattern: /^\/api\//,
              handler: 'NetworkOnly'
            }
          ]
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'hls.js', 'lucide-react'],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR and WS are disabled in AI Studio dev environment to prevent WebSocket closed errors behind proxy
      hmr: false as const,
      ws: false as const,
      watch: null,
    },
  };
});
