/** The public documents as Markdown, for people who read the project's repository rather than the website. */
import type { Topic } from './content/help';
import type { Block, DocumentText } from './content/types';

const FILES: Record<string, string> = {
  '/privacy': 'privacy-policy.md',
  '/terms': 'terms-and-conditions.md',
  '/help': 'help.md',
};

const LINK = /\[([^\]]+)\]\((\/[^)#\s]*)(#[^)\s]*)?\)/g;

/** Links between the documents keep working. Links to pages of the app become plain words. */
const inline = (text: string) =>
  text.replace(LINK, (_, label: string, page: string, anchor = '') =>
    FILES[page] ? `[${label}](${FILES[page]}${anchor})` : label,
  );

const block = (b: Block) => (Array.isArray(b) ? b.map((point) => `- ${inline(point)}`).join('\n') : inline(b));

const joined = (parts: string[]) => `${parts.join('\n\n')}\n`;

export function documentMarkdown(text: DocumentText, note: string): string {
  return joined([
    `# ${text.title}`,
    `_${note}_`,
    text.intro,
    '## In short',
    block(text.summary),
    ...text.sections.flatMap((s, i) => [`<a id="${s.id}"></a>`, `## ${i + 1}. ${s.title}`, ...s.body.map(block)]),
  ]);
}

export function helpMarkdown(topics: Topic[], note: string): string {
  return joined([
    '# Help',
    `_${note}_`,
    ...topics.flatMap((t) => [
      `<a id="${t.id}"></a>`,
      `## ${t.title}`,
      ...t.questions.flatMap((q) => [`### ${q.q}`, ...q.a.map(inline)]),
    ]),
  ]);
}
