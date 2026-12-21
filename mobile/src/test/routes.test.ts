import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(__dirname, '..', 'app');
const OPEN_TO_ALL = ['signin', 'forgot'];

/** Every page file, by its route name, without the tabs, which are protected as one group. */
const pages = (readdirSync(APP, { recursive: true }) as string[])
  .filter((f) => f.endsWith('.tsx') && !f.includes('_layout') && !f.startsWith('(tabs)') && !f.startsWith('+'))
  .map((f) => f.replace(/\.tsx$/, ''));

test('every page is either behind the sign-in or meant for everyone', () => {
  const layout = readFileSync(join(APP, '_layout.tsx'), 'utf8');
  const listed = /const PRIVATE = \[([^\]]*(?:\[[^\]]*\][^\]]*)*)\];/.exec(layout)?.[1] ?? '';
  const behindSignIn = [...listed.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  expect(behindSignIn).toContain('(tabs)');
  expect(pages.filter((p) => !behindSignIn.includes(p) && !OPEN_TO_ALL.includes(p))).toEqual([]);
});
