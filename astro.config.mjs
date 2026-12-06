// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

// SITE_URL is set at build time (e.g. https://supratik.<account>.workers.dev).
const site = process.env.SITE_URL ?? 'https://example.workers.dev';

export default defineConfig({
  site,
  // Pages are prerendered unless they export `prerender = false`
  // (API routes and the dashboard opt out).
  output: 'static',
  adapter: cloudflare({
    imageService: 'passthrough', // no Cloudflare Images binding; we ship pre-optimised static images
  }),
  session: false, // no KV session binding; dashboard auth uses a signed cookie instead
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/dashboard') && !page.includes('/api/') && !page.includes('/optout'),
    }),
  ],
});
