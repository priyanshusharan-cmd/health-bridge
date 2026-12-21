import type { Person } from '@web/lib/types';
import { Tag } from '@/ui';

/** Who stands behind a line of the record: the patient's own word, or a doctor who has confirmed it. */
export function Source({ source, by }: { source: 'patient_reported' | 'clinician_verified'; by: Person | null }) {
  if (source !== 'clinician_verified') return <Tag label="Patient reported" />;
  return <Tag tone="ink" label={by ? `Confirmed by ${by.name}` : 'Confirmed'} />;
}
