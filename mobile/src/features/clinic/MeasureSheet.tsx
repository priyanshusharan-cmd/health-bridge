import { useState } from 'react';
import { MEASURED, readingsFrom, type Typed } from '@web/features/shared/triage';
import { person } from '@web/lib/format';
import type { QueueCard } from '@web/lib/types';
import { api, errorMessage } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { Button, Check, FormError, Grow, Input, Row, Sheet } from '@/ui';

const numeral = (text: string) => text.replace(',', '.').replace(/[^\d.]/g, '');

/** A nurse's measurements. Saving them moves the patient on to the doctor. */
export function MeasureSheet({ card, onClose }: { card: QueueCard; onClose: () => void }) {
  const [typed, setTyped] = useState<Typed>({});
  const [note, setNote] = useState(card.triage?.note ?? '');
  const [urgent, setUrgent] = useState(card.urgent);
  const readings = readingsFrom(typed);
  const save = useAction(() => api.post(`/encounters/${card.id}/triage`, { readings, note, urgent }), {
    success: `${card.patient.name} is ready for ${card.clinician.name}`,
    stale: [['queue']],
    onSuccess: onClose,
    quietError: true,
  });
  const box = (key: keyof Typed) => ({
    value: typed[key] ?? '',
    onChangeText: (text: string) => setTyped((t) => ({ ...t, [key]: numeral(text) })),
    keyboardType: 'decimal-pad' as const,
  });
  return (
    <Sheet
      title={`Token ${card.token}`}
      description={`${card.patient.name}, ${person(card.patient)}. ${card.complaint || 'No reason given'}.`}
      onClose={onClose}
      footer={
        <Button
          kind="main"
          title={card.status === 'waiting' ? 'Save and mark ready' : 'Add measurements'}
          busy={save.isPending}
          disabled={!readings.length && !note.trim()}
          onPress={() => save.mutate()}
        />
      }
    >
      <FormError message={save.error ? errorMessage(save.error) : undefined} />
      <Row top>
        <Grow>
          <Input label="Systolic" hint="mmHg, the top number" {...box('systolic')} />
        </Grow>
        <Grow>
          <Input label="Diastolic" hint="mmHg, the bottom number" {...box('diastolic')} />
        </Grow>
      </Row>
      {MEASURED.map((m) => (
        <Input key={m.type} label={`${m.label} (${m.unit})`} {...box(m.type)} />
      ))}
      <Input label="Note for the doctor" value={note} onChangeText={setNote} lines={3} maxLength={600} />
      <Check label="Urgent: move to the front of the queue" checked={urgent} onChange={setUrgent} />
    </Sheet>
  );
}
