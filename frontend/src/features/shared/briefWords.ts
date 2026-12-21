/** How a visit brief names its sources, its state and what is missing. Used by the website and the phone app. */
import type { BriefItem, BriefStatus, Citation, Role } from '../../lib/types';

export const ATTRIBUTION: Record<BriefItem['attribution'], string> = {
  patient_reported: 'Patient reported',
  clinician_verified: 'Confirmed by clinician',
  document: 'From a document',
  measured: 'Logged reading',
};

export const BRIEF_WORD: Record<BriefStatus, string> = {
  approved: 'Approved',
  flagged: 'Flagged',
  outdated: 'Out of date',
  pending: 'Waiting for review',
};

const NOTHING_IN: Record<string, string> = {
  reason: 'The patient has not described the reason for the visit.',
  questions: 'No questions listed.',
  medications: 'No current medications listed.',
  allergies: 'No allergies listed.',
  readings: 'No readings logged.',
};

export const emptySection = (key: string) => NOTHING_IN[key] ?? 'No records included.';

/** The page a quoted line came from. In a record, the quote itself is passed along so it can be highlighted. */
export function citationHref(c: Citation, pid: string, role: Role): string {
  const base = role === 'clinician' ? `/patients/${pid}` : '';
  switch (c.source_type) {
    case 'record':
      return `${base}/records/${c.source_id}?q=${encodeURIComponent(c.quote.slice(0, 160))}`;
    case 'intake':
      return role === 'clinician' ? `/patients/${pid}` : '/visit';
    default:
      return `${base}/health`;
  }
}

export function sourceHint(c: Citation): string {
  if (c.source_type === 'intake') return 'in their words';
  if (c.source_type !== 'record') return 'list';
  return c.page ? `page ${c.page}` : 'open source';
}
