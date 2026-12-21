/** Finds the quoted passage in a record's text; a long quote also matches by its first 60 characters. */
export function highlight(text: string, q: string | null): { before: string; match: string; after: string } | null {
  if (!q) return null;
  const at = text.indexOf(q);
  if (at < 0) {
    const short = q.slice(0, 60);
    const at2 = text.indexOf(short);
    if (at2 < 0) return null;
    return {
      before: text.slice(0, at2),
      match: text.slice(at2, at2 + short.length),
      after: text.slice(at2 + short.length),
    };
  }
  return { before: text.slice(0, at), match: text.slice(at, at + q.length), after: text.slice(at + q.length) };
}
