/// <reference types="node" />
import { copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Pages people may open from a link. A static host answers them with a file of that name. */
const PAGES = ['signin', 'register', 'forgot', 'about', 'help', 'contact', 'terms', 'privacy'];

/**
 * Prepares the website for a host that only serves files, with the API at another address. Such a host sends no
 * security headers and knows no routes, so the policy goes into the page and every other address opens the app.
 */
export function staticHost(api: string): Plugin {
  if (new URL(api).origin !== api) throw new Error(`VITE_API_URL must be an address without a path, not "${api}"`);
  let folder = '';
  return {
    name: 'static-host',
    apply: 'build',
    configResolved(config) {
      folder = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: () => [
      {
        tag: 'meta',
        injectTo: 'head-prepend',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: [
            "default-src 'self'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            `connect-src ${api}`,
            "frame-src 'self' blob:",
            "base-uri 'none'",
            "form-action 'self'",
          ].join('; '),
        },
      },
      {
        tag: 'meta',
        injectTo: 'head-prepend',
        attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' },
      },
    ],
    async closeBundle() {
      const index = join(folder, 'index.html');
      await Promise.all(['404', ...PAGES].map((page) => copyFile(index, join(folder, `${page}.html`))));
    },
  };
}
