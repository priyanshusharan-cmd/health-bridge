/** Dates, times and small text helpers. Everything renders in the viewer's own time zone. */

// One order everywhere, on every computer: the app is in English and its clinics are in India.
const locale = 'en-IN';

function toDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  // Date-only strings are calendar dates, not instants: keep them on their own day in every zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

export function time(value: string | Date): string {
  return toDate(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function day(value: string | Date, opts: { year?: boolean; weekday?: boolean } = {}): string {
  const d = toDate(value);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: opts.year || !sameYear ? 'numeric' : undefined,
    weekday: opts.weekday ? 'short' : undefined,
  });
}

export function weekday(value: string | Date): string {
  return toDate(value).toLocaleDateString(locale, { weekday: 'short' });
}

export function month(value: string | Date): string {
  return toDate(value).toLocaleDateString(locale, { month: 'short' });
}

export function longDay(value: string | Date): string {
  return toDate(value).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function dayDistance(value: string | Date, from = new Date()): number {
  return Math.round((startOfDay(toDate(value)) - startOfDay(from)) / 86_400_000);
}

/** "Today 10:30", "Tomorrow 11:10", "Thu 10:10", "4 Jan 09:30" */
export function when(value: string | Date): string {
  const d = toDate(value);
  const diff = dayDistance(d);
  const t = time(d);
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Tomorrow ${t}`;
  if (diff === -1) return `Yesterday ${t}`;
  if (diff > 1 && diff < 7) return `${d.toLocaleDateString(locale, { weekday: 'short' })} ${t}`;
  return `${day(d)} ${t}`;
}

/** The same inside a sentence: "Your next visit is today 10:30". */
export const whenInText = (value: string | Date): string =>
  when(value).replace(/^(?:Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

/** Short relative time for activity: "just now", "12 min ago", "3 h ago", "2 days ago", then a date. */
export function ago(value: string | Date, now = Date.now()): string {
  const seconds = Math.round((now - toDate(value).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return day(value);
}

export function age(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const b = toDate(dob);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a -= 1;
  return a;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function firstName(name: string): string {
  const parts = name.replace(/^Dr\.?\s+/i, '').split(/\s+/);
  return parts[0] || name;
}

export function dose(schedule: [number, number, number]): string {
  return schedule.join('-');
}

export const TIMING: Record<string, string> = {
  before_food: 'before food',
  after_food: 'after food',
  with_food: 'with food',
  any: '',
};

export const SEX: Record<string, string> = { female: 'Female', male: 'Male', other: 'Other', unspecified: '' };

export function localInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Money is whole paise everywhere; only this turns it into text. */
export function rupees(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
  });
}

/** "1,250.50" typed at a counter to 125050 paise, or null when it is not an amount. */
export function toPaise(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, part = ''] = clean.split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}

export function minutesSince(value: string, now = Date.now()): number {
  return Math.max(0, Math.round((now - toDate(value).getTime()) / 60_000));
}

export function person(p: { age: number | null; sex: string | null }): string {
  return [p.age !== null ? `${p.age}` : '', p.sex ? SEX[p.sex] : ''].filter(Boolean).join(' · ');
}
