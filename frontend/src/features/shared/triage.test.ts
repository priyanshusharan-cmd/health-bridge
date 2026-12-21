import { describe, expect, it } from 'vitest';
import { readingsFrom } from './triage';

describe('readingsFrom', () => {
  it('sends only what was measured, blood pressure first', () => {
    expect(readingsFrom({ temperature: '37.8', weight: ' ', systolic: '128', diastolic: '82' })).toEqual([
      { type: 'blood_pressure', systolic: 128, diastolic: 82 },
      { type: 'temperature', value: 37.8 },
    ]);
  });
  it('sends nothing for an empty form', () => expect(readingsFrom({})).toEqual([]));
});
