import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Medication } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { keys, useAction } from '@/lib/queries';
import { Button, Check, Field, FormError, HAIR, Input, Picker, Row, Sheet, TOUCH, Text, useColors } from '@/ui';

const MOST = 6; // at one time, as on the server
const TIMES = ['Morning', 'Noon', 'Night'];
const WITH_FOOD: { value: Medication['timing']; label: string }[] = [
  { value: 'before_food', label: 'Before food' },
  { value: 'after_food', label: 'After food' },
  { value: 'with_food', label: 'With food' },
  { value: 'any', label: 'Any time' },
];

export function MedicineSheet({ pid, medicine, onClose }: { pid: string; medicine?: Medication; onClose: () => void }) {
  const [name, setName] = useState(medicine?.name ?? '');
  const [form, setForm] = useState({
    dose: medicine?.dose ?? '',
    schedule: medicine?.schedule ?? ([1, 0, 0] as Medication['schedule']),
    timing: medicine?.timing ?? 'after_food',
    as_needed: medicine?.as_needed ?? false,
    notes: medicine?.notes ?? '',
  });
  const change = (part: Partial<typeof form>) => setForm((f) => ({ ...f, ...part }));
  const stale = ['medications', 'brief', 'overview'].map((area) => keys.area(pid, area));
  const save = useAction(
    () =>
      medicine
        ? api.patch(`/medications/${medicine.id}`, form)
        : api.post(`/patients/${pid}/medications`, { ...form, name }),
    { success: medicine ? 'Medicine updated' : 'Medicine added', stale, onSuccess: onClose, quietError: true },
  );
  const remove = useAction(() => api.del(`/medications/${medicine?.id}`), {
    success: 'Medicine removed',
    stale,
    onSuccess: onClose,
  });
  const wrong = (key: string) => fieldError(save.error, key);

  return (
    <Sheet
      title={medicine ? medicine.name : 'Add a medicine'}
      onClose={onClose}
      footer={<Button kind="main" title="Save" busy={save.isPending} onPress={() => save.mutate()} />}
    >
      <FormError message={generalError(save.error)} />
      {medicine ? null : (
        <Input label="Medicine" value={name} onChangeText={setName} error={wrong('name')} placeholder="Metformin" />
      )}
      <Input
        label="Strength or dose"
        value={form.dose}
        onChangeText={(dose) => change({ dose })}
        error={wrong('dose')}
        placeholder="500 mg"
      />
      <Field label="How many, and when" error={wrong('schedule') ?? wrong('request')}>
        {TIMES.map((time, i) => (
          <Count
            key={time}
            label={time}
            value={form.schedule[i]}
            onChange={(n) =>
              change({ schedule: form.schedule.map((x, j) => (j === i ? n : x)) as Medication['schedule'] })
            }
          />
        ))}
      </Field>
      <Picker label="With food" value={form.timing} onChange={(timing) => change({ timing })} options={WITH_FOOD} />
      <Check
        label="Also taken when needed (SOS)"
        checked={form.as_needed}
        onChange={(as_needed) => change({ as_needed })}
      />
      <Input
        label="Notes"
        value={form.notes}
        onChangeText={(notes) => change({ notes })}
        error={wrong('notes')}
        placeholder="Once a week, on Sundays"
      />
      {medicine ? (
        <Button kind="danger" title="Remove" busy={remove.isPending} onPress={() => remove.mutate()} />
      ) : null}
    </Sheet>
  );
}

function Count({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const c = useColors();
  const step = (by: number, Icon: typeof Plus, name: string) => {
    const next = value + by;
    const off = next < 0 || next > MOST;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${label}`}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => onChange(next)}
        style={({ pressed }) => ({
          width: TOUCH,
          height: TOUCH,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: off ? 0.35 : 1,
          backgroundColor: pressed ? c.band : 'transparent',
        })}
      >
        <Icon size={18} color={c.ink} />
      </Pressable>
    );
  };
  return (
    <Row apart>
      <Text>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: HAIR, borderColor: c.ink }}>
        {step(-1, Minus, 'One less')}
        <Text v="number" center style={{ width: 36 }} accessibilityLabel={`${label}: ${value}`}>
          {value}
        </Text>
        {step(1, Plus, 'One more')}
      </View>
    </Row>
  );
}
