import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { renderLabAsset } from './tooling/render-lab-asset.ts';
import { catalogAssets } from './tooling/catalog-assets.mjs';
import { browserBaseline } from './tooling/browser-baseline.mjs';

// Self-hosting under a path of another site (docs/embedding-v1.md): OPENPLAN3D_BASE_PATH=/plan at build time.
// One build serves one path. Unset, the editor is served from the root as always.
const basePath = (process.env.OPENPLAN3D_BASE_PATH ?? '').trim();
if (basePath && !/^(\/[A-Za-z0-9._~-]+)+$/.test(basePath)) {
  throw new Error(`OPENPLAN3D_BASE_PATH must look like /plan (leading slash, no trailing slash); got "${basePath}".`);
}

// The copy for a public page (docs/en-ligne.md): plain files, and a rule in the page that lets the browser talk to
// nobody but the page itself. A plan, a photo or a click has nowhere to go.
const online = process.env.VITE_ONLINE_COPY === 'true';
// Loaded for that copy alone, so an installed editor that is updated by copying files over needs nothing new.
const files = online ? (await import('@sveltejs/adapter-static')).default : null;
const locked = {
  mode: 'hash' as const,
  directives: {
    'default-src': ['self' as const], 'script-src': ['self' as const, 'wasm-unsafe-eval' as const], 'style-src': ['self' as const, 'unsafe-inline' as const],
    'img-src': ['self' as const, 'data:' as const, 'blob:' as const], 'connect-src': ['self' as const, 'data:' as const, 'blob:' as const],
    'worker-src': ['self' as const, 'blob:' as const], 'frame-src': ['self' as const, 'blob:' as const], 'object-src': ['none' as const], 'base-uri': ['none' as const], 'form-action': ['none' as const],
  },
};

export default defineConfig({
	build: { target: browserBaseline },
	plugins: [
    {
      name: 'require-production-build',
      apply: 'build',
      // `svelte-kit sync` resolves this config as a build without building, so check when a build starts.
      buildStart() {
        if (!this.environment.config.isProduction) {
          throw new Error('Production builds require NODE_ENV=production. Use NPM_CONFIG_INCLUDE=dev to install build tools.');
        }
      },
    },
    renderLabAsset(), catalogAssets(), tailwindcss(),
    sveltekit({ adapter: files ? files({ fallback: '404.html' }) : adapter(), ...(online ? { csp: locked } : {}), alias: { $lib: 'src/lib' }, ...(basePath ? { paths: { base: basePath as `/${string}` } } : {}) }),
  ]
});
