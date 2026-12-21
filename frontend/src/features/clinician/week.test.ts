import { describe, expect, it } from 'vitest';
import { isoDate, mergeRanges, mondayOf, weekFrom } from './week';

const at = (clock: string) => `2026-12-21T${clock}:00.000Z`;

describe('open time', () => {
  it('joins slots that follow each other and keeps gaps apart', () => {
    expect(mergeRanges([at('09:40'), at('09:00'), at('09:20'), at('11:00')], 20 * 60_000)).toEqual([
      { start: at('09:00'), end: at('10:00') },
      { start: at('11:00'), end: at('11:20') },
    ]);
  });
});

describe('weeks', () => {
  it('start on a Monday, also when asked on a Sunday', () => {
    expect(isoDate(mondayOf(new Date(2026, 11, 27)))).toBe('2026-12-21');
    expect(isoDate(mondayOf(new Date(2026, 11, 21)))).toBe('2026-12-21');
  });
  it('run across the end of a year', () => {
    expect(
      weekFrom(new Date(2026, 11, 28))
        .map(isoDate)
        .slice(3, 5),
    ).toEqual(['2026-12-31', '2027-01-01']);
  });
});
