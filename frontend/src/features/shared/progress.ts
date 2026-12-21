/** The names of the five steps of a visit, of their states, and of where someone is inside the clinic. */
import type { StepKey, StepState, VisitStatus } from '../../lib/types';

export const STEP_LABEL: Record<StepKey, string> = {
  intake: 'Visit details',
  records: 'Records',
  brief: 'Brief',
  review: 'Review',
  instructions: 'Instructions',
};

const STATE_WORD: Record<StepState, string> = {
  done: 'done',
  current: 'needs attention',
  flag: 'needs attention, conflict or flag',
  empty: 'not started',
  busy: 'processing',
  stale: 'out of date',
};

/** The drawing of the steps, in words, for people who listen to the page. */
export const progressSummary = (steps: { key: StepKey; state: StepState }[]) =>
  steps.map((s) => `${STEP_LABEL[s.key]}: ${STATE_WORD[s.state]}`).join('; ');

export const QUEUE_WORD: Record<VisitStatus, string> = {
  waiting: 'Waiting for the nurse',
  ready: 'Ready for the doctor',
  in_consult: 'With the doctor',
  completed: 'Seen',
  left: 'Left before being seen',
};
