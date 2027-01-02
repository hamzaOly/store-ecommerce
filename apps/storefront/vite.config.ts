import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const api = {
  '/api': {
    target: process.env.STORE_API_TARGET ?? 'http://app:3000',
    changeOrigin: false,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

function preloadFonts(): Plugin {
  let base = '/';
  return {
    name: 'preload-fonts',
    apply: 'build',
    configResolved: (config) => {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_html, ctx) =>
        Object.keys(ctx.bundle ?? {})
          .filter((file) => file.endsWith('.woff2'))
          .sort()
          .map((file) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `${base}${file}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
            },
            injectTo: 'head-prepend' as const,
          })),
    },
  };
}

type Shown = { slug: string; nameEn: string; images: { id: string }[] };

const SITE = process.env.DEMO_SITE ?? 'https://hamzaoly.github.io';
const ABOUT =
  'Online store in Arabic and English, with prices in dinars and dollars.';

function escape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');
}

function demoPages(): Plugin {
  let base = '/';
  let out = '';
  return {
    name: 'demo-pages',
    configResolved: (config) => {
      base = config.base;
      out = config.build.outDir;
    },
    closeBundle: () => {
      const html = readFileSync(join(out, 'index.html'), 'utf8');
      const data = JSON.parse(
        readFileSync(join(out, 'catalog.json'), 'utf8'),
      ) as { products: { JOD: Shown[] } };
      const products = data.products.JOD;
      const cover = products.flatMap((p) => p.images)[0]?.id;
      const save = (
        file: string,
        path: string,
        title: string,
        image: string | undefined,
      ) => {
        const tags: [string, string][] = [
          ['og:type', 'website'],
          ['og:title', title],
          ['og:description', ABOUT],
          ['og:url', `${SITE}${base}${path}`],
        ];
        if (image !== undefined) {
          tags.push(['og:image', `${SITE}${base}images/${image}`]);
        }
        const head = tags
          .map(
            ([name, value]) =>
              `    <meta property="${name}" content="${escape(value)}" />\n`,
          )
          .join('');
        const target = join(out, file);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(
          target,
          html
            .replace(
              /<title>.*<\/title>/,
              () => `<title>${escape(title)}</title>`,
            )
            .replace('  </head>', () => `${head}  </head>`),
        );
      };
      for (const file of ['index', '404', 'cart', 'sign-in']) {
        const path = file === 'index' || file === '404' ? '' : file;
        save(`${file}.html`, path, 'Orcase shop', cover);
      }
      for (const p of products) {
        const title = `${p.nameEn} | Orcase shop`;
        save(`p/${p.slug}.html`, `p/${p.slug}`, title, p.images[0]?.id);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    base: demo ? (process.env.DEMO_BASE ?? '/store-ecommerce/') : '/',
    publicDir: demo ? 'demo' : 'public',
    plugins: [
      react(),
      tailwindcss(),
      preloadFonts(),
      ...(demo ? [demoPages()] : []),
    ],
    build: { sourcemap: false, outDir: demo ? 'dist-demo' : 'dist' },
    server: { proxy: api },
    preview: { proxy: api },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
