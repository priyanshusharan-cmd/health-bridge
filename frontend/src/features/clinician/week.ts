/** Days, weeks and open time in a doctor's schedule. */

/** Consecutive free slots become one stretch of open time. */
export function mergeRanges(starts: string[], step: number): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const s of [...starts].sort()) {
    const t = Date.parse(s);
    const last = out.at(-1);
    if (last && Date.parse(last.end) === t) last.end = new Date(t + step).toISOString();
    else out.push({ start: s, end: new Date(t + step).toISOString() });
  }
  return out;
}

export function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/** The seven days that start with `monday`. */
export const weekFrom = (monday: Date): Date[] =>
  Array.from({ length: 7 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));

/** The calendar day where the reader is, not in UTC, as `YYYY-MM-DD`. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
