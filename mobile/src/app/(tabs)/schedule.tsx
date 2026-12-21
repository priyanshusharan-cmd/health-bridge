import { useState } from 'react';
import { Pressable } from 'react-native';
import { isoDate, mergeRanges, mondayOf } from '@web/features/clinician/week';
import { longDay, time } from '@web/lib/format';
import type { Appointment } from '@web/lib/types';
import { VisitSheet } from '@/features/doctor/VisitSheet';
import { WeekStrip } from '@/features/doctor/WeekStrip';
import { useRefresh, useSchedule, type Week } from '@/lib/queries';
import { Corner } from '@/navigation/Corner';
import { Website } from '@/navigation/Website';
import { Empty, ErrorState, Grow, List, Loading, Pattern, Row, Screen, Stack, Text, space, type Fill } from '@/ui';

const FILL: Record<Appointment['status'], Fill> = {
  booked: 'you',
  completed: 'done',
  no_show: 'stale',
  cancelled: 'stale',
};

type Entry = { start: string; end: string; visit?: Appointment };

const on = (day: string) => (start: string) => isoDate(new Date(start)) === day;

/** A day in order: visits, and the open time between them. */
function entriesOf(week: Week, day: string): Entry[] {
  const visits = week.appointments.filter((a) => a.status !== 'cancelled' && on(day)(a.starts_at));
  const taken = new Set(visits.map((v) => v.starts_at));
  const free = week.slots.filter((s) => on(day)(s) && !taken.has(s));
  return [
    ...visits.map((visit) => ({ start: visit.starts_at, end: visit.ends_at, visit })),
    ...mergeRanges(free, week.availability.slot_minutes * 60_000),
  ].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export default function Schedule() {
  const [day, setDay] = useState(() => new Date());
  const { data, isPending, error, refetch } = useSchedule(isoDate(mondayOf(day)));
  const refresh = useRefresh(['schedule']);
  const [open, setOpen] = useState<Appointment>();
  const booked: Record<string, number> = {};
  for (const a of data?.appointments ?? []) {
    const key = isoDate(new Date(a.starts_at));
    if (a.status === 'booked') booked[key] = (booked[key] ?? 0) + 1;
  }
  const entries = data ? entriesOf(data, isoDate(day)) : [];
  const noHours = data && !data.availability.windows.length;
  return (
    <Screen title="Schedule" sub={longDay(day)} corner={<Corner />} onRefresh={refresh}>
      <WeekStrip selected={day} onSelect={setDay} booked={booked} />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {noHours ? (
        <Empty title="Set your opening hours" action={<Website title="Open the website" path="/schedule" />}>
          Patients on your care list book from the slots these hours create.
        </Empty>
      ) : null}
      {data && !noHours ? (
        <Stack gap="lg">
          {entries.length ? (
            <List items={entries} keyOf={(e) => e.start}>
              {(e) => <Slot entry={e} onOpen={setOpen} />}
            </List>
          ) : (
            <Text tone="mute">Closed</Text>
          )}
          <Website title="Change opening hours on the website" path="/schedule" />
        </Stack>
      ) : null}
      {open ? <VisitSheet visit={open} onClose={() => setOpen(undefined)} /> : null}
    </Screen>
  );
}

function Slot({ entry: { start, end, visit }, onOpen }: { entry: Entry; onOpen: (visit: Appointment) => void }) {
  const note = !visit ? '' : visit.status === 'no_show' ? 'Did not attend' : visit.mode === 'video' ? 'Video call' : '';
  return (
    <Pressable
      accessible
      accessibilityRole={visit ? 'button' : undefined}
      disabled={!visit}
      onPress={() => visit && onOpen(visit)}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row gap="lg">
        <Pattern fill={visit ? FILL[visit.status] : 'none'} style={{ width: 14, height: 28 }} />
        <Text v="small" strong={!!visit} tone={visit ? 'ink' : 'mute'} style={{ minWidth: 92 }}>
          {time(start)}–{time(end)}
        </Text>
        <Grow>
          <Text tone={visit ? 'ink' : 'mute'}>{visit ? (visit.patient?.name ?? 'Patient') : 'Open'}</Text>
        </Grow>
        {note ? (
          <Text v="small" tone="mute">
            {note}
          </Text>
        ) : null}
      </Row>
    </Pressable>
  );
}
