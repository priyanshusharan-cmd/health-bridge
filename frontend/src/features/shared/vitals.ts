import type { Vital, VitalType } from '../../lib/types';

export const KINDS: { type: VitalType; label: string; unit: string }[] = [
  { type: 'blood_pressure', label: 'Blood pressure', unit: 'mmHg' },
  { type: 'heart_rate', label: 'Heart rate', unit: 'bpm' },
  { type: 'weight', label: 'Weight', unit: 'kg' },
  { type: 'glucose', label: 'Blood sugar', unit: 'mg/dL' },
  { type: 'temperature', label: 'Temperature', unit: '°C' },
  { type: 'spo2', label: 'Oxygen', unit: '%' },
];

export function readingText(v: Vital): string {
  return v.type === 'blood_pressure' ? `${v.systolic}/${v.diastolic}` : `${v.value}`;
}

export function kindLabel(t: VitalType): string {
  return KINDS.find((k) => k.type === t)?.label ?? t;
}
