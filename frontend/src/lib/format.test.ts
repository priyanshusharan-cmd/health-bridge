import { describe, expect, it } from 'vitest';
import { age, ago, bytes, day, dayDistance, dose, firstName, rupees, toPaise, when, whenInText } from './format';

describe('format', () => {
  it('keeps date-only values on their calendar day', () => {
    expect(dayDistance('2026-12-22', new Date(2026, 11, 22, 23, 30))).toBe(0);
    expect(day('2026-03-14', { year: true })).toMatch(/2026/);
  });

  it('labels nearby times relative to today', () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 30);
    expect(when(tomorrow)).toMatch(/^Tomorrow 10:30$/);
    expect(whenInText(tomorrow)).toMatch(/^tomorrow 10:30$/);
  });

  it('describes elapsed time briefly', () => {
    const now = Date.parse('2026-12-22T10:00:00Z');
    expect(ago('2026-12-22T09:59:40Z', now)).toBe('just now');
    expect(ago('2026-12-22T09:48:00Z', now)).toBe('12 min ago');
    expect(ago('2026-12-22T07:00:00Z', now)).toBe('3 h ago');
    expect(ago('2026-12-20T10:00:00Z', now)).toBe('2 days ago');
  });

  it('computes age from a date of birth', () => {
    const today = new Date();
    const dob = `${today.getFullYear() - 34}-01-01`;
    expect(age(dob)).toBe(34);
    expect(age(null)).toBeNull();
  });

  it('formats sizes, doses and names', () => {
    expect(bytes(512)).toBe('512 B');
    expect(bytes(2048)).toBe('2 KB');
    expect(dose([1, 0, 1])).toBe('1-0-1');
    expect(firstName('Dr. Meera Shah')).toBe('Meera');
  });

  it('reads and writes money without drifting', () => {
    expect(toPaise('1,250.50')).toBe(125050);
    expect(toPaise('₹ 500')).toBe(50000);
    expect(toPaise('19.9')).toBe(1990);
    for (const bad of ['', 'abc', '-5', '1.234', '1e3']) expect(toPaise(bad)).toBeNull();
    expect(rupees(125050)).toMatch(/1,250\.50/);
    expect(rupees(50000)).toMatch(/500$/);
  });
});
