/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA, type VitePWAOptions } from 'vite-plugin-pwa';
import { MAP_CACHE } from './src/map/offline';
import type { Network } from './src/types';
import { withHome } from './scripts/pages/home';
import { buildPages, PAGE_DIRS } from './scripts/pages/pages';
import { appVersion } from './scripts/app-version';

const base = process.env.BASE ?? '/';
const siteUrl = new URL(base, process.env.ORIGIN ?? 'https://mangalorebus.in').href;
const MAP_CHUNKS = ['map', 'maplibre-gl-worker'].map((name) => `assets/${name}-`);
const MAP_PUBLIC = 'public/map';
const ICON_192 = { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' };

const rev = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex').slice(0, 12);
const entry = (path: string, content: string | Uint8Array) => ({ path, bytes: Buffer.byteLength(content), rev: rev(content) });

function offlineMapList(): Plugin {
  return {
    name: 'offline-map-list',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle)
        .filter((f) => MAP_CHUNKS.some((c) => f.fileName.startsWith(c)))
        .map((f) => entry(f.fileName, f.type === 'chunk' ? f.code : f.source));
      const files = readdirSync(MAP_PUBLIC, { recursive: true, encoding: 'utf8' })
        .filter((p) => p !== 'README.md' && statSync(join(MAP_PUBLIC, p)).isFile())
        .map((p) => entry(`map/${p}`, readFileSync(join(MAP_PUBLIC, p))));
      this.emitFile({ type: 'asset', fileName: 'offline-map.json', source: JSON.stringify([...chunks, ...files]) });
    },
  };
}

// Precache everything Nearby, Plan and Routes need: shell, worker chunk, network.json, places.json (search), icons.
// The map (public/map/**, the lazy MapLibre chunk and its worker) downloads separately, on Wi-Fi or from Settings.
export const workbox: VitePWAOptions['workbox'] = {
  globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest}'],
  globIgnores: ['map/**', 'og.png', 'splash/**', ...MAP_CHUNKS.map((c) => `${c}*`), ...PAGE_DIRS.map((d) => `${d}/**`)],
  navigateFallbackDenylist: [new RegExp(`^${base}(${PAGE_DIRS.join('|')})/`), /\/(?!index\.html(?:\?|$))[^/?]+\.[a-z0-9]+(?:\?.*)?$/i],
  runtimeCaching: [
    {
      urlPattern: new RegExp(`${base}(map/|${MAP_CHUNKS.join('|')})`),
      handler: 'CacheFirst',
      // MapLibre reads mangalore.pmtiles in byte ranges: only the whole file (200) is stored, and ranges are cut from it.
      // Servers may answer with `Vary: Origin`, and module imports send Origin while the download's fetch() does not.
      options: {
        cacheName: MAP_CACHE,
        rangeRequests: true,
        cacheableResponse: { statuses: [200] },
        matchOptions: { ignoreVary: true, ignoreSearch: true },
      },
    },
  ],
};

const phoneShot = (name: string, label: string) => ({ src: `screenshots/${name}.webp`, sizes: '1081x1999', type: 'image/webp', form_factor: 'narrow' as const, label });

export const manifest: VitePWAOptions['manifest'] = {
  name: 'Mangalore Bus',
  short_name: 'MangaloreBus',
  description: 'Ride Mangalore like a local. Find your bus, the stop to catch it and when to get off. Works offline and is free.',
  theme_color: '#ffc928',
  background_color: '#ffc928',
  display: 'standalone',
  id: base,
  start_url: base,
  scope: base,
  categories: ['travel', 'navigation'],
  shortcuts: [
    { name: 'Plan a trip', url: `${base}#/plan`, icons: [ICON_192] },
    { name: 'Nearby stops', url: `${base}#/nearby`, icons: [ICON_192] },
  ],
  icons: [
    ICON_192,
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  screenshots: [
    phoneShot('nearby', 'Nearby: the closest stops and their buses'),
    phoneShot('plan', 'Plan: a direct 45C from State Bank to Katipalla Kaikamba, with the fare'),
    phoneShot('route', 'Route 45C with its stops in order'),
    phoneShot('trip', 'Trip on the map: get off at Katipalla Kaikamba'),
    { src: 'screenshots/desktop.webp', sizes: '1440x900', type: 'image/webp', form_factor: 'wide', label: 'On a computer: the nearest stops beside the map' },
  ],
};

function searchPages(): Plugin {
  const network = (): Network => JSON.parse(readFileSync('public/data/network.json', 'utf8'));
  return {
    name: 'search-pages',
    apply: 'build',
    transformIndexHtml: (html) => withHome(html, network(), siteUrl),
    generateBundle() {
      for (const [fileName, source] of buildPages(network(), siteUrl)) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}

export function beacon(token: string | undefined): Plugin {
  return {
    name: 'cf-beacon',
    apply: 'build',
    transformIndexHtml: () =>
      token
        ? [
            {
              tag: 'script',
              attrs: { defer: true, src: 'https://static.cloudflareinsights.com/beacon.min.js', 'data-cf-beacon': JSON.stringify({ token }) },
              injectTo: 'body',
            },
          ]
        : [],
  };
}

export default defineConfig({
  base,
  define: {
    'import.meta.env.SITE_URL': JSON.stringify(siteUrl),
    'import.meta.env.APP_VERSION': JSON.stringify(appVersion()),
  },
  build: { target: 'es2019' },
  worker: { format: 'es' },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      manifest,
      workbox,
    }),
    offlineMapList(),
    searchPages(),
    beacon(process.env.CF_BEACON_TOKEN),
  ],
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
