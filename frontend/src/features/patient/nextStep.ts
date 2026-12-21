/** What a patient should do next, and how far their visit has come. Shared with the phone app. */
import { day, plural } from '../../lib/format';
import type { BriefStatus, Instruction, Overview, StepKey, StepState } from '../../lib/types';

export interface NextStep {
  title: string;
  body: string;
  to: string;
  action: string;
}

export function nextStep(o: Overview, instruction: Instruction | undefined): NextStep | null {
  const state = (k: StepKey) => o.card.progress.steps.find((s) => s.key === k)!.state;
  if (instruction && !instruction.acknowledgement)
    return {
      title: `${instruction.author.name} sent you instructions`,
      body: 'Read them, then say whether they are clear.',
      to: '/care-plan',
      action: 'Read instructions',
    };
  if (o.counts.unread_messages)
    return {
      title: `You have ${plural(o.counts.unread_messages, 'unread message')}`,
      body: 'Your care team wrote to you.',
      to: '/messages',
      action: 'Read messages',
    };
  if (state('intake') === 'empty')
    return {
      title: 'Say why you are coming in',
      body: 'Two minutes now saves you repeating it at the clinic. Write it the way you would say it.',
      to: '/visit',
      action: 'Describe the problem',
    };
  if (state('records') === 'empty')
    return {
      title: 'Add your earlier reports',
      body: 'A photo of a paper report is enough. Your doctor reads them before you meet.',
      to: '/records',
      action: 'Add records',
    };
  if (!o.card.next_visit)
    return {
      title: 'Book your next visit',
      body: 'Pick a time that suits you from the open slots.',
      to: '/visits',
      action: 'See open times',
    };
  if (o.open_tasks[0])
    return {
      title: o.open_tasks[0].title,
      body: o.open_tasks[0].due_date ? `Due ${day(o.open_tasks[0].due_date)}.` : 'From your care plan.',
      to: '/care-plan',
      action: 'Open care plan',
    };
  return null;
}

export const STEP: Record<StepKey, { label: string; to: string; words: Partial<Record<StepState, string>> }> = {
  intake: { label: 'Your visit details', to: '/visit', words: { done: 'Shared', empty: 'Not written yet' } },
  records: {
    label: 'Your records',
    to: '/records',
    words: { done: 'Added', empty: 'None added', busy: 'Reading a file' },
  },
  brief: {
    label: 'Prepared for the doctor',
    to: '/visit',
    words: { done: 'Ready', current: 'Not sent yet', stale: 'Being updated', empty: 'After your details' },
  },
  review: {
    label: 'Doctor’s review',
    to: '/messages',
    words: { done: 'Reviewed', current: 'Waiting', flag: 'Waiting', empty: 'Not yet' },
  },
  instructions: {
    label: 'Your instructions',
    to: '/care-plan',
    words: { done: 'Ready to read', current: 'Being written', empty: 'After the visit' },
  },
};

export function stepWords(step: { key: StepKey; state: StepState }, brief: BriefStatus | null): string {
  if (step.key === 'review' && brief === 'flagged') return 'Your doctor has a question';
  return STEP[step.key].words[step.state] ?? 'In progress';
}
