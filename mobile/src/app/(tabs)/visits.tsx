import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { day, plural, when } from '@web/lib/format';
import type { Appointment, EncounterSummary } from '@web/lib/types';
import { BookSheet } from '@/features/visits/BookSheet';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useAppointments, useEncounters, useRefresh } from '@/lib/queries';
import { useNow } from '@web/lib/useNow';
import { Corner } from '@/navigation/Corner';
import { go } from '@/navigation/go';
import {
  Button,
  Empty,
  ErrorState,
  Grow,
  Input,
  List,
  Loading,
  Row,
  Screen,
  Section,
  Sheet,
  Stack,
  Text,
  space,
} from '@/ui';

export default function Visits() {
  const user = useUser();
  const { data, isPending, error, refetch } = useAppointments(user.id);
  const past = useEncounters(user.id);
  const refresh = useRefresh(keys.area(user.id, 'appointments'), keys.area(user.id, 'visits'));
  const [booking, setBooking] = useState(false);
  const [cancelling, setCancelling] = useState<Appointment>();
  const now = useNow();
  const all = data?.appointments ?? [];
  const upcoming = all
    .filter((a) => a.status === 'booked' && Date.parse(a.ends_at) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const cancelled = all.filter((a) => a.status === 'cancelled' && Date.parse(a.starts_at) > now);

  return (
    <Screen
      title="Visits"
      sub={data ? (upcoming.length ? `${plural(upcoming.length, 'visit')} booked` : 'Nothing booked') : undefined}
      corner={<Corner />}
      actions={<Button kind="main" title="Book a visit" onPress={() => setBooking(true)} />}
      onRefresh={refresh}
    >
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !upcoming.length ? (
        <Empty title="No visit booked">Choose a doctor and a time. Your booking is confirmed immediately.</Empty>
      ) : null}
      {upcoming.length ? (
        <List items={upcoming} keyOf={(a) => a.id}>
          {(a) => (
            <Stack gap="sm" style={{ paddingVertical: space.lg }}>
              <Text v="number">{when(a.starts_at)}</Text>
              <Text>
                <Text strong>{a.clinician?.name}</Text>
                <Text tone="mute"> · {a.mode === 'video' ? 'Video call' : a.location}</Text>
              </Text>
              {a.reason ? (
                <Text v="small" tone="mute">
                  {a.reason}
                </Text>
              ) : null}
              <Button small title="Cancel visit" onPress={() => setCancelling(a)} style={{ alignSelf: 'flex-start' }} />
            </Stack>
          )}
        </List>
      ) : null}
      {cancelled.map((a) => (
        <Text key={a.id} v="small" tone="mute">
          {when(a.starts_at)} with {a.clinician?.name} was cancelled
          {a.cancelled?.by ? ` by ${a.cancelled.by.id === user.id ? 'you' : a.cancelled.by.name}` : ''}
          {a.cancelled?.reason ? `: ${a.cancelled.reason}` : '.'}
        </Text>
      ))}
      <Section title="Past visits">
        {past.data?.length ? (
          <List items={past.data} keyOf={(v) => v.id}>
            {(v) => <PastVisit visit={v} />}
          </List>
        ) : past.data ? (
          <Text tone="mute">Visit summaries and prescriptions appear here once your doctor signs them.</Text>
        ) : null}
      </Section>
      {booking ? <BookSheet pid={user.id} onClose={() => setBooking(false)} /> : null}
      {cancelling ? <CancelSheet visit={cancelling} onClose={() => setCancelling(undefined)} /> : null}
    </Screen>
  );
}

function PastVisit({ visit }: { visit: EncounterSummary }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => go(`/visits/${visit.id}`)}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row apart top>
        <Grow>
          <Text strong>{visit.diagnoses.map((d) => d.text).join(', ') || visit.complaint || 'Visit'}</Text>
          <Text v="small" tone="mute">
            {visit.clinician.name}
          </Text>
          {visit.medicines.length ? (
            <Text v="small" tone="mute">
              {visit.medicines.join(', ')}
            </Text>
          ) : null}
        </Grow>
        <Text v="small" tone="mute">
          {day(visit.day)}
        </Text>
      </Row>
    </Pressable>
  );
}

function CancelSheet({ visit, onClose }: { visit: Appointment; onClose: () => void }) {
  const user = useUser();
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/appointments/${visit.id}/cancel`, { reason }), {
    success: 'Visit cancelled',
    stale: [keys.patient(user.id), ['slots']],
    onSuccess: onClose,
  });
  return (
    <Sheet
      title="Cancel this visit?"
      description={`${when(visit.starts_at)} with ${visit.clinician?.name ?? 'your doctor'}. The time goes back to other patients.`}
      onClose={onClose}
    >
      <Input label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={300} />
      <View style={{ gap: space.md }}>
        <Button kind="danger" title="Cancel visit" busy={cancel.isPending} onPress={() => cancel.mutate()} />
        <Button title="Keep it" onPress={onClose} />
      </View>
    </Sheet>
  );
}
