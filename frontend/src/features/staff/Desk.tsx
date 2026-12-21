import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Dialog, ErrorState, Field, Input, PageHead, Segmented, Skeleton, Tag } from '../../components/ui';
import { api } from '../../lib/api';
import { longDay, plural, rupees, time } from '../../lib/format';
import { useAction, useDoctors, useQueue } from '../../lib/queries';
import type { QueueCard, QueueDay } from '../../lib/types';
import { QueueList, QueueRow } from './Queue';
import { CheckInDialog } from './CheckInDialog';
import { PatientForm } from './PatientForm';
import { PaymentDialog } from './PaymentDialog';
import { REFRESH } from './refresh';

export function Desk() {
  const { data, isPending, error, refetch } = useQueue();
  const doctors = useDoctors();
  const [open, setOpen] = useState<'register' | 'checkin' | null>(null);
  const [arriving, setArriving] = useState<QueueDay['expected'][number] | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<QueueCard | null>(null);
  const [filter, setFilter] = useState('');
  const navigate = useNavigate();
  const cards = (data?.encounters ?? []).filter((c) => !filter || c.clinician.id === filter);
  const active = cards.filter((c) => ['waiting', 'ready', 'in_consult'].includes(c.status));
  const finished = cards.filter((c) => !active.includes(c));
  const action = (c: QueueCard) => {
    const due = c.invoice && c.invoice.balance > 0;
    return (
      <>
        {due ? (
          <Button size="sm" variant="primary" onClick={() => setPaying(c.invoice!.id)}>
            Take {rupees(c.invoice!.balance)}
          </Button>
        ) : c.invoice ? (
          <Link to={`/billing/${c.invoice.id}`} className="small">
            Receipt
          </Link>
        ) : null}
        {c.status === 'waiting' || c.status === 'ready' ? (
          <Button size="sm" variant="ghost" onClick={() => setLeaving(c)}>
            Left
          </Button>
        ) : null}
      </>
    );
  };
  return (
    <div className="stack-lg">
      <PageHead
        title="Front desk"
        sub={
          data
            ? `${longDay(new Date())} · ${plural(active.length, 'person', 'people')} in the clinic · ${data.expected.length} still expected`
            : longDay(new Date())
        }
        actions={
          <>
            <Button onClick={() => setOpen('register')}>Register patient</Button>
            <Button variant="primary" onClick={() => setOpen('checkin')}>
              Check in
            </Button>
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={7} height={36} /> : null}
      {data ? (
        <div className="cols cols-desk">
          <section>
            <div className="section-head">
              <h2>Queue</h2>
              {(doctors.data ?? []).length > 1 ? (
                <Segmented
                  label="Doctor"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: '', label: 'Everyone' },
                    ...(doctors.data ?? []).map((d) => ({ value: d.id, label: d.name.replace(/^Dr\.?\s*/, 'Dr ') })),
                  ]}
                />
              ) : null}
            </div>
            <QueueList cards={active} empty="No patients are waiting.">
              {(c) => (
                <QueueRow
                  key={c.id}
                  card={c}
                  showDoctor={!filter}
                  action={action(c)}
                  onOpen={() => navigate(`/directory/${c.patient.id}`)}
                />
              )}
            </QueueList>
            {finished.length ? (
              <details style={{ marginTop: 20 }}>
                <summary className="label muted" style={{ cursor: 'pointer', padding: '8px 0' }}>
                  {finished.length} finished today
                </summary>
                <QueueList cards={finished} empty="">
                  {(c) => (
                    <QueueRow
                      key={c.id}
                      card={c}
                      showDoctor={!filter}
                      action={action(c)}
                      onOpen={() => navigate(`/directory/${c.patient.id}`)}
                    />
                  )}
                </QueueList>
              </details>
            ) : null}
          </section>
          <aside className="stack-lg">
            <section>
              <div className="section-head">
                <h2>Booked, not here yet</h2>
              </div>
              {data.expected.length ? (
                <ul className="list">
                  {data.expected
                    .filter((e) => !filter || e.clinician_id === filter)
                    .map((e) => (
                      <li key={e.id} className="spread" style={{ padding: '12px 0' }}>
                        <span style={{ minWidth: 0 }}>
                          <span className="strong num">{time(e.starts_at)}</span> {e.patient?.name}
                          <span className="small muted truncate" style={{ display: 'block' }}>
                            {e.clinician_name}
                            {e.reason ? ` · ${e.reason}` : ''}
                          </span>
                        </span>
                        {e.mode === 'video' ? (
                          <Tag>Video</Tag>
                        ) : (
                          <Button size="sm" onClick={() => setArriving(e)}>
                            Arrived
                          </Button>
                        )}
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="muted small">Everyone booked for today has arrived.</p>
              )}
            </section>
            {data.board_url ? (
              <p className="small muted">
                Waiting-room screen:{' '}
                <a href={data.board_url} target="_blank" rel="noreferrer">
                  open the token board
                </a>
                . It shows numbers only.
              </p>
            ) : null}
          </aside>
        </div>
      ) : null}
      {open === 'register' ? (
        <PatientForm
          onClose={() => setOpen(null)}
          onSaved={(p) => {
            setOpen(null);
            navigate(`/directory/${p.id}`);
          }}
        />
      ) : null}
      {open === 'checkin' ? <CheckInDialog onClose={() => setOpen(null)} /> : null}
      {arriving ? (
        <CheckInDialog patient={arriving.patient} booking={arriving} onClose={() => setArriving(null)} />
      ) : null}
      {paying ? <PaymentDialog id={paying} onClose={() => setPaying(null)} /> : null}
      {leaving ? <LeaveDialog card={leaving} onClose={() => setLeaving(null)} /> : null}
    </div>
  );
}

function LeaveDialog({ card, onClose }: { card: QueueCard; onClose: () => void }) {
  const [reason, setReason] = useState('Could not wait');
  const leave = useAction(() => api.post(`/encounters/${card.id}/leave`, { reason }), {
    success: `${card.patient.name} marked as left`,
    invalidate: REFRESH,
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Left before being seen"
      description={`Token ${card.token}, ${card.patient.name}. This closes the visit; the invoice stays open until it is paid or voided.`}
      footer={
        <>
          <Button onClick={onClose}>Still here</Button>
          <Button
            variant="danger"
            busy={leave.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => leave.mutate()}
          >
            Mark as left
          </Button>
        </>
      }
    >
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}
