/** A paragraph, or a list of points. `[label](/path)` inside the text becomes a link. */
export type Block = string | string[];

export interface Section {
  id: string;
  title: string;
  body: Block[];
}

export interface DocumentText {
  title: string;
  intro: string;
  /** The few points most people come for. */
  summary: string[];
  sections: Section[];
}

const words = (text: string) => text.split(/\s+/).length;

export function sectionWords(section: Section): number {
  return section.body.flat().reduce((total, text) => total + words(text), 0);
}
