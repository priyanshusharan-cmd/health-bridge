import { useState } from 'react';
import { KINDS } from '@web/features/shared/vitals';
import { localInput } from '@web/lib/format';
import type { VitalType } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { keys, useAction } from '@/lib/queries';
import { Button, DateField, FormError, Grow, Input, Picker, Row, Sheet } from '@/ui';

type Context = '' | 'fasting' | 'after_meal' | 'random' | 'resting' | 'after_activity';
const NOT_NOTED = { value: '' as Context, label: 'Not noted' };
const AROUND_FOOD: { value: Context; label: string }[] = [
  NOT_NOTED,
  { value: 'fasting', label: 'Fasting' },
  { value: 'after_meal', label: 'After a meal' },
  { value: 'random', label: 'Random' },
];
const AROUND_EFFORT: { value: Context; label: string }[] = [
  NOT_NOTED,
  { value: 'resting', label: 'At rest' },
  { value: 'after_activity', label: 'After activity' },
];

const whole = (text: string) => text.replace(/\D/g, '');
const decimal = (text: string) => text.replace(',', '.').replace(/[^\d.]/g, '');
const number = (text: string) => (text ? Number(text) : null);

export function ReadingSheet({ pid, first, onClose }: { pid: string; first: VitalType; onClose: () => void }) {
  const [type, setType] = useState(first);
  const [value, setValue] = useState('');
  const [top, setTop] = useState('');
  const [bottom, setBottom] = useState('');
  const [context, setContext] = useState<Context>('');
  const [at, setAt] = useState(() => localInput(new Date()));
  const [note, setNote] = useState('');
  const pressure = type === 'blood_pressure';
  const save = useAction(
    () =>
      api.post(`/patients/${pid}/vitals`, {
        type,
        value: pressure ? null : number(value),
        systolic: pressure ? number(top) : null,
        diastolic: pressure ? number(bottom) : null,
        context,
        note,
        measured_at: new Date(at).toISOString(),
      }),
    {
      success: 'Reading saved',
      stale: [keys.area(pid, 'vitals'), keys.area(pid, 'overview')],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const wrong = (key: string) => fieldError(save.error, key);

  return (
    <Sheet
      title="Log a reading"
      onClose={onClose}
      footer={<Button kind="main" title="Save reading" busy={save.isPending} onPress={() => save.mutate()} />}
    >
      <FormError message={generalError(save.error)} />
      <Picker
        label="What did you measure"
        value={type}
        onChange={(next) => {
          setType(next);
          setContext('');
        }}
        options={KINDS.map((k) => ({ value: k.type, label: k.label, note: k.unit }))}
      />
      {pressure ? (
        <Row top>
          <Grow>
            <Input
              label="Top number"
              hint="Systolic"
              keyboardType="number-pad"
              value={top}
              onChangeText={(t) => setTop(whole(t))}
              error={wrong('systolic')}
              placeholder="120"
            />
          </Grow>
          <Grow>
            <Input
              label="Bottom number"
              hint="Diastolic"
              keyboardType="number-pad"
              value={bottom}
              onChangeText={(t) => setBottom(whole(t))}
              error={wrong('diastolic')}
              placeholder="80"
            />
          </Grow>
        </Row>
      ) : (
        <Input
          label={`Value (${KINDS.find((k) => k.type === type)?.unit})`}
          keyboardType="decimal-pad"
          value={value}
          onChangeText={(t) => setValue(decimal(t))}
          error={wrong('value')}
        />
      )}
      <DateField label="When" value={at} onChange={setAt} withTime latest={new Date()} error={wrong('measured_at')} />
      <Picker
        label="Context"
        value={context}
        onChange={setContext}
        options={type === 'glucose' ? AROUND_FOOD : AROUND_EFFORT}
      />
      <Input label="Note (optional)" value={note} onChangeText={setNote} error={wrong('note')} maxLength={300} />
    </Sheet>
  );
}
