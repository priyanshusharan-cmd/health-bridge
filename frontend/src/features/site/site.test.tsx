import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Site } from '../../lib/site';
import { help } from './content/help';
import { privacy } from './content/privacy';
import { terms } from './content/terms';
import { sectionWords } from './content/types';
import { SITE_LINKS } from './links';
import { RichText } from './RichText';

const site: Site = {
  operator: 'Riverside Health',
  contact: { email: '', phone: '', address: '', hours: '', grievance_officer: 'Asha Pillai', form: false },
  topics: [],
  emergency_number: '112',
  policies_updated: '2026-12-22',
  uses_ai_model: false,
  session_hours: 12,
};

const documents = { '/terms': terms(site), '/privacy': privacy(site) };
const everything = [
  ...Object.values(documents).flatMap((d) => d.sections.flatMap((s) => s.body.flat())),
  ...help(site).flatMap((t) => t.questions.flatMap((q) => q.a)),
];

describe('public pages', () => {
  it('only links to pages and sections that exist', () => {
    const pages = new Set([...SITE_LINKS.map((l) => l.to), '/signin']);
    const links = everything.flatMap((text) => [...text.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]));
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) {
      const [path, section] = link.split('#');
      expect(pages, link).toContain(path);
      if (section) {
        const ids = documents[path as keyof typeof documents].sections.map((s) => s.id);
        expect(ids, link).toContain(section);
      }
    }
  });

  it('gives every section its own address', () => {
    for (const d of Object.values(documents)) {
      const ids = d.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(d.sections.every((s) => sectionWords(s) > 10)).toBe(true);
    }
  });

  it('states what this installation does with record text', () => {
    const says = (uses: boolean) => JSON.stringify(privacy({ ...site, uses_ai_model: uses }));
    expect(says(false)).toContain('not sent to any outside artificial intelligence service');
    expect(says(true)).toContain('sends text from the patient’s records to a language model');
  });

  it('turns marked text into links and leaves the rest alone', () => {
    render(
      <MemoryRouter>
        <p>
          <RichText text="See the [Privacy Policy](/privacy#access) or ask [someone](https://evil.example)." />
        </p>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href')).toBe('/privacy#access');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
