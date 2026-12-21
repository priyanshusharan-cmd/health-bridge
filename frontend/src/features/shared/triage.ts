/** What a nurse measures before the doctor. Used by the website and the phone app. */
export const MEASURED = [
  { type: 'temperature', label: 'Temperature', unit: '°C', step: '0.1' },
  { type: 'heart_rate', label: 'Pulse', unit: 'bpm', step: '1' },
  { type: 'spo2', label: 'Oxygen', unit: '%', step: '1' },
  { type: 'weight', label: 'Weight', unit: 'kg', step: '0.1' },
  { type: 'glucose', label: 'Blood sugar', unit: 'mg/dL', step: '1' },
] as const;

/** What was typed, still as text: an empty box means it was not measured. */
export type Typed = Partial<Record<(typeof MEASURED)[number]['type'] | 'systolic' | 'diastolic', string>>;

export function readingsFrom(typed: Typed): object[] {
  const { systolic, diastolic } = typed;
  const pressure =
    systolic || diastolic ? [{ type: 'blood_pressure', systolic: Number(systolic), diastolic: Number(diastolic) }] : [];
  const others = MEASURED.filter((m) => typed[m.type]?.trim()).map((m) => ({
    type: m.type,
    value: Number(typed[m.type]),
  }));
  return [...pressure, ...others];
}
