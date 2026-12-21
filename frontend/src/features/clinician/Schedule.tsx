import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { DayStaff, type StaffEvent } from '../../components/score';
import { Button, Dialog, Empty, ErrorState, Field, Input, PageHead, Skeleton, Tag } from '../../components/ui';
import { api } from '../../lib/api';
import { day, when } from '../../lib/format';
import { keys, useAction, useSchedule } from '../../lib/queries';
import type { Appointment } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { AvailabilityDialog } from './AvailabilityDialog';

/** Consecutive free slots become one open-time band. */
function mergeRanges(starts: string[], step: number): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const s of [...starts].sort()) {
    const t = Date.parse(s);
    const last = out.at(-1);
    if (last && Date.parse(last.end) === t) last.end = new Date(t + step).toISOString();
    else out.push({ start: s, end: new Date(t + step).toISOString() });
  }
  return out;
}

function mondayOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function Schedule() {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const { data, isPending, error, refetch } = useSchedule(isoDate(week), 7);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<Appointment | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getFullYear(), week.getMonth(), week.getDate() + i));
  const hours = useMemo(() => {
    const ws = data?.availability.windows ?? [];
    if (!ws.length) return { from: 9, to: 18 };
    return {
      from: Math.min(...ws.map((w) => Number(w.start.slice(0, 2)))),
      to: Math.max(...ws.map((w) => Number(w.end.slice(0, 2)) + (w.end.endsWith('00') ? 0 : 1))),
    };
  }, [data]);
  const shift = (n: number) => setWeek((w) => new Date(w.getFullYear(), w.getMonth(), w.getDate() + n * 7));
  const booked = (data?.appointments ?? []).filter((a) => a.status === 'booked').length;

  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Schedule"
        sub={`${day(days[0])} – ${day(days[6], { year: true })} · ${booked} visit${booked === 1 ? '' : 's'} booked`}
        actions={
          <>
            <Button size="sm" onClick={() => shift(-1)} aria-label="Previous week">
              ←
            </Button>
            <Button size="sm" onClick={() => setWeek(mondayOf(new Date()))}>
              This week
            </Button>
            <Button size="sm" onClick={() => shift(1)} aria-label="Next week">
              →
            </Button>
            <Button variant="primary" onClick={() => setEditing(true)}>
              Opening hours
            </Button>
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={40} /> : null}
      {data && !data.availability.windows.length ? (
        <Empty
          title="Set your opening hours"
          action={
            <Button variant="primary" onClick={() => setEditing(true)}>
              Set opening hours
            </Button>
          }
        >
          Patients on your care list book from the slots these hours create.
        </Empty>
      ) : null}
      {data ? (
        <div className="week">
          {days.map((d) => {
            const key = isoDate(d);
            const appts = data.appointments.filter((a) => isoDate(new Date(a.starts_at)) === key);
            const slots = data.slots.filter((s) => isoDate(new Date(s)) === key);
            const events: StaffEvent[] = appts.map((a) => ({
              id: a.id,
              start: a.starts_at,
              end: a.ends_at,
              label: a.patient?.name.split(' ')[0] ?? 'Patient',
              sub: a.mode === 'video' ? 'Video' : undefined,
              fill: a.status === 'completed' ? 'fill-done' : a.status === 'no_show' ? 'fill-stale' : 'fill-you',
            }));
            const taken = new Set(appts.map((a) => a.starts_at));
            const step = (data.availability.slot_minutes || 20) * 60_000;
            return (
              <div key={key} className="week-day" data-today={isoDate(new Date()) === key}>
                <h3>{d.toLocaleDateString(undefined, { weekday: 'short' })}</h3>
                <div className="display" style={{ fontSize: '1.5rem' }}>
                  {d.getDate()}
                </div>
                {slots.length || events.length ? (
                  <div>
                    <DayStaff
                      day={d}
                      events={events}
                      fromHour={hours.from}
                      toHour={hours.to}
                      pxPerHour={64}
                      emptySlots={mergeRanges(
                        slots.filter((s) => !taken.has(s)),
                        step,
                      )}
                    />
                    <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                      {appts.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="link-btn xs"
                          style={{ textAlign: 'left' }}
                          onClick={() => setOpen(a)}
                        >
                          {new Date(a.starts_at).toLocaleTimeString(undefined, {
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })}{' '}
                          {a.patient?.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="xs muted" style={{ marginTop: 8 }}>
                    Closed
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      {editing && data ? <AvailabilityDialog current={data.availability} onClose={() => setEditing(false)} /> : null}
      {open ? <AppointmentDialog appt={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function AppointmentDialog({ appt, onClose }: { appt: Appointment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/appointments/${appt.id}/cancel`, { reason }), {
    success: 'Visit cancelled. The patient has been told.',
    invalidate: [['schedule'], keys.today],
    onSuccess: onClose,
  });
  const outcome = useAction(
    (status: 'completed' | 'no_show') => api.post(`/appointments/${appt.id}/outcome`, { status }),
    { success: 'Visit updated', invalidate: [['schedule'], keys.today], onSuccess: onClose },
  );
  const started = Date.parse(appt.starts_at) <= useNow();
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={appt.patient?.name ?? 'Visit'}
      description={`${when(appt.starts_at)} · ${appt.mode === 'video' ? 'Video call' : appt.location}`}
      footer={
        appt.status === 'booked' ? (
          started ? (
            <>
              <Button onClick={() => outcome.mutate('no_show')}>Did not attend</Button>
              <Button variant="primary" onClick={() => outcome.mutate('completed')}>
                Mark as seen
              </Button>
            </>
          ) : (
            <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel visit
            </Button>
          )
        ) : undefined
      }
    >
      <div className="stack">
        {appt.reason ? <p>Reason given: {appt.reason}</p> : null}
        <Link to={`/patients/${appt.patient_id}/brief`} onClick={onClose}>
          Open the brief
        </Link>
        {appt.status === 'booked' && !started ? (
          <Field label="Reason for cancelling (sent to the patient)">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="I am away that day. Please book another slot."
            />
          </Field>
        ) : null}
        {appt.status !== 'booked' ? <Tag>{appt.status.replace('_', ' ')}</Tag> : null}
      </div>
    </Dialog>
  );
}
