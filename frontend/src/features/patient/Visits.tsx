import { useState } from 'react';
import { Button, Dialog, Empty, ErrorState, Field, Input, PageHead, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { plural, when } from '../../lib/format';
import { keys, useAction, useAppointments, useEncounters } from '../../lib/queries';
import type { Appointment } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { VisitList } from '../shared/Documents';
import { BookingDialog } from './BookingDialog';

export function Visits() {
  const user = useUser();
  const { data, isPending, error, refetch } = useAppointments(user.id);
  const past = useEncounters(user.id);
  const [booking, setBooking] = useState(false);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const now = useNow();
  const upcoming = (data?.appointments ?? [])
    .filter((a) => a.status === 'booked' && Date.parse(a.ends_at) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const cancelled = (data?.appointments ?? []).filter((a) => a.status === 'cancelled' && Date.parse(a.starts_at) > now);
  return (
    <div className="stack-lg">
      <PageHead
        title="Appointments"
        sub={upcoming.length ? `${plural(upcoming.length, 'visit')} booked` : 'Nothing booked'}
        actions={
          <Button variant="primary" onClick={() => setBooking(true)}>
            Book a visit
          </Button>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} height={24} /> : null}
      {upcoming.length ? (
        <ul className="list">
          {upcoming.map((a) => (
            <li key={a.id} className="spread" style={{ padding: '18px 0', flexWrap: 'wrap' }}>
              <div>
                <div className="display num" style={{ fontSize: '1.75rem' }}>
                  {when(a.starts_at)}
                </div>
                <p style={{ marginTop: 8 }}>
                  {a.clinician?.name} <span className="muted">· {a.mode === 'video' ? 'Video call' : a.location}</span>
                </p>
                {a.reason ? <p className="small muted">{a.reason}</p> : null}
              </div>
              <Button size="sm" onClick={() => setCancelling(a)}>
                Cancel visit
              </Button>
            </li>
          ))}
        </ul>
      ) : data ? (
        <Empty
          title="No visit booked"
          action={
            <Button variant="primary" onClick={() => setBooking(true)}>
              See open times
            </Button>
          }
        >
          Choose a doctor and a time. Your booking is confirmed immediately.
        </Empty>
      ) : null}
      {cancelled.map((a) => (
        <p key={a.id} className="small muted">
          {when(a.starts_at)} with {a.clinician?.name} was cancelled
          {a.cancelled?.by ? ` by ${a.cancelled.by.id === user.id ? 'you' : a.cancelled.by.name}` : ''}
          {a.cancelled?.reason ? `: ${a.cancelled.reason}` : '.'}
        </p>
      ))}
      <section>
        <div className="section-head">
          <h2>Past visits</h2>
        </div>
        {past.isPending ? <Skeleton lines={3} /> : null}
        {past.data?.length ? (
          <VisitList rows={past.data} to={(id) => `/visits/${id}`} />
        ) : past.data ? (
          <p className="muted">Visit summaries and prescriptions appear here once your doctor signs them.</p>
        ) : null}
      </section>
      {booking ? <BookingDialog pid={user.id} onClose={() => setBooking(false)} /> : null}
      {cancelling ? <CancelDialog appt={cancelling} pid={user.id} onClose={() => setCancelling(null)} /> : null}
    </div>
  );
}

function CancelDialog({ appt, pid, onClose }: { appt: Appointment; pid: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/appointments/${appt.id}/cancel`, { reason }), {
    success: 'Visit cancelled',
    invalidate: [keys.patient(pid), ['slots'], ['desk'], ['queue']],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Cancel this visit?"
      description={`${when(appt.starts_at)} with ${appt.clinician?.name ?? 'your doctor'}. The time goes back to other patients.`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel visit
          </Button>
        </>
      }
    >
      <Field label="Reason (optional)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}
