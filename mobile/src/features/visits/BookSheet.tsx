import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { time, when, whenInText } from '@web/lib/format';
import type { VisitMode } from '@web/lib/types';
import { api, errorMessage } from '@/lib/api';
import { keys, useAction, useDoctors, useSlots } from '@/lib/queries';
import {
  Button,
  FormError,
  HAIR,
  Input,
  Loading,
  Picker,
  Segmented,
  Sheet,
  Stack,
  TOUCH,
  Text,
  space,
  useColors,
} from '@/ui';

const part = (day: string, options: Intl.DateTimeFormatOptions) => new Date(day).toLocaleDateString('en-IN', options);

export function BookSheet({ pid, onClose }: { pid: string; onClose: () => void }) {
  const doctors = useDoctors();
  const [picked, setPicked] = useState<string>();
  const [day, setDay] = useState<string>();
  const [slot, setSlot] = useState<string>();
  const [mode, setMode] = useState<VisitMode>();
  const [reason, setReason] = useState('');

  const doctorId = picked ?? doctors.data?.[0]?.id;
  const open = useSlots(doctorId);
  const byDay = useMemo(() => {
    const days = new Map<string, string[]>();
    for (const s of open.data?.slots ?? []) {
      const key = new Date(s).toDateString();
      days.set(key, [...(days.get(key) ?? []), s]);
    }
    return days;
  }, [open.data]);
  const days = [...byDay.keys()];
  const shownDay = day && byDay.has(day) ? day : days[0];
  const modes = open.data?.modes ?? [];
  const shownMode = mode && modes.includes(mode) ? mode : modes[0];

  const book = useAction(
    () =>
      api.post(`/patients/${pid}/appointments`, { clinician_id: doctorId, starts_at: slot, mode: shownMode, reason }),
    {
      success: () => `Booked for ${whenInText(slot!)}`,
      stale: [keys.patient(pid), ['slots'], ['schedule']],
      onSuccess: onClose,
      quietError: true,
    },
  );

  return (
    <Sheet
      title="Book a visit"
      onClose={onClose}
      footer={
        <>
          <Text v="small" tone="mute" style={{ flex: 1, alignSelf: 'center' }}>
            {slot
              ? `${when(slot)}, ${shownMode === 'video' ? 'video call' : open.data?.location || 'at the clinic'}`
              : 'Choose a time'}
          </Text>
          <Button kind="main" title="Book visit" busy={book.isPending} disabled={!slot} onPress={() => book.mutate()} />
        </>
      }
    >
      <FormError message={book.error ? errorMessage(book.error) : undefined} />
      {doctors.isPending ? <Loading /> : null}
      {doctors.data && !doctors.data.length ? (
        <Text tone="mute">You are not registered at a clinic yet. Ask your clinic for an invitation link.</Text>
      ) : null}
      {doctors.data?.length ? (
        <Picker
          label="Doctor"
          value={doctorId}
          onChange={(id) => {
            setPicked(id);
            setSlot(undefined);
            setDay(undefined);
          }}
          options={doctors.data.map((d) => ({ value: d.id, label: d.name, note: d.specialty }))}
        />
      ) : null}
      {open.isFetching && !open.data ? <Loading label="Finding open times" /> : null}
      {open.data && !days.length ? (
        <Text tone="mute">No open times in the next three weeks. Try another doctor.</Text>
      ) : null}
      {shownDay ? (
        <Stack gap="lg">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {days.map((d) => (
              <Choice
                key={d}
                on={d === shownDay}
                label={part(d, { weekday: 'long', day: 'numeric', month: 'long' })}
                onPress={() => {
                  setDay(d);
                  setSlot(undefined);
                }}
              >
                {(tone) => (
                  <View style={{ alignItems: 'center', minWidth: 40 }}>
                    <Text v="tiny" tone={tone}>
                      {part(d, { weekday: 'short' })}
                    </Text>
                    <Text v="number" tone={tone}>
                      {new Date(d).getDate()}
                    </Text>
                    <Text v="tiny" tone={tone}>
                      {part(d, { month: 'short' })}
                    </Text>
                  </View>
                )}
              </Choice>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {(byDay.get(shownDay) ?? []).map((s) => (
              <Choice key={s} on={s === slot} label={time(s)} onPress={() => setSlot(s)}>
                {(tone) => (
                  <Text strong tone={tone} style={{ fontVariant: ['tabular-nums'], minWidth: 48 }} center>
                    {time(s)}
                  </Text>
                )}
              </Choice>
            ))}
          </View>
        </Stack>
      ) : null}
      {modes.length > 1 && shownMode ? (
        <Segmented
          label="Kind of visit"
          value={shownMode}
          onChange={setMode}
          options={[
            { value: 'in_person', label: 'At the clinic' },
            { value: 'video', label: 'Video call' },
          ]}
        />
      ) : null}
      {shownDay ? (
        <Input
          label="Reason (optional)"
          value={reason}
          onChangeText={setReason}
          placeholder="Follow-up after blood test"
          maxLength={300}
        />
      ) : null}
    </Sheet>
  );
}

function Choice({
  on,
  label,
  onPress,
  children,
}: {
  on: boolean;
  label: string;
  onPress: () => void;
  children: (tone: 'ink' | 'onInk') => React.ReactNode;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: TOUCH,
        justifyContent: 'center',
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderWidth: HAIR,
        borderColor: c.ink,
        backgroundColor: on ? c.ink : pressed ? c.band : 'transparent',
      })}
    >
      {children(on ? 'onInk' : 'ink')}
    </Pressable>
  );
}
