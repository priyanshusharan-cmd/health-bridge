import { describe, expect, it } from 'vitest';
import type { Site } from '../../lib/site';
import { help } from './content/help';
import { privacy } from './content/privacy';
import { terms } from './content/terms';
import { documentMarkdown, helpMarkdown } from './markdown';

/** An installation with the default settings. Its operator fills in the rest. */
const site: Site = {
  operator: 'HealthBridge',
  contact: { email: '', phone: '', address: '', hours: '', grievance_officer: '', form: false },
  topics: [],
  emergency_number: '112',
  policies_updated: '',
  uses_ai_model: false,
  session_hours: 12,
};
const NOTE =
  'This is the text of the website, with the default settings. Each installation shows its own operator and contact details.';
const docs = (file: string) => `../../../../docs/policies/${file}`;

/** The files in docs/policies are written by this test: `npx vitest run markdown -u`. */
describe('the documents in the repository say what the website says', () => {
  it.each([
    ['privacy-policy.md', () => documentMarkdown(privacy(site), NOTE)],
    ['terms-and-conditions.md', () => documentMarkdown(terms(site), NOTE)],
    ['help.md', () => helpMarkdown(help(site), NOTE)],
  ])('%s', async (file, write) => {
    await expect(write()).toMatchFileSnapshot(docs(file));
  });
});
