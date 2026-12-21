import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  Button,
  Dialog,
  Empty,
  ErrorState,
  Field,
  FormError,
  Glyph,
  Input,
  PageHead,
  Segmented,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { ago, longDay, person, plural, time } from '../../lib/format';
import { useAction, useLabOrders, useQueue } from '../../lib/queries';
import type { LabOrder, QueueCard } from '../../lib/types';
import { QueueList, QueueRow, TriageDialog } from './Queue';

/* ---------- Nurse ---------- */

export function NurseStation() {
  const { data, isPending, error, refetch } = useQueue();
  const [open, setOpen] = useState<QueueCard | null>(null);
  const navigate = useNavigate();
  const all = data?.encounters ?? [];
  const waiting = all.filter((c) => c.status === 'waiting');
  const others = all.filter((c) => c.status === 'ready' || c.status === 'in_consult');
  return (
    <div className="stack-lg">
      <PageHead
        title="Measurements"
        sub={`${longDay(new Date())} · ${waiting.length ? `${plural(waiting.length, 'patient')} to see` : 'nobody waiting for you'}`}
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={36} /> : null}
      {data ? (
        <div className="cols cols-2">
          <section>
            <div className="section-head">
              <h2>Waiting for you</h2>
            </div>
            <QueueList cards={waiting} empty="Patients appear here as soon as the front desk checks them in.">
              {(c) => (
                <QueueRow
                  key={c.id}
                  card={c}
                  showDoctor
                  onOpen={() => navigate(`/chart/${c.patient.id}`)}
                  action={
                    <Button size="sm" variant="primary" onClick={() => setOpen(c)}>
                      Measure
                    </Button>
                  }
                />
              )}
            </QueueList>
          </section>
          <section>
            <div className="section-head">
              <h2>Ready or with the doctor</h2>
            </div>
            <QueueList cards={others} empty="No patients yet.">
              {(c) => (
                <QueueRow
                  key={c.id}
                  card={c}
                  showDoctor
                  onOpen={() => navigate(`/chart/${c.patient.id}`)}
                  action={
                    <Button size="sm" variant="ghost" onClick={() => setOpen(c)}>
                      Add
                    </Button>
                  }
                />
              )}
            </QueueList>
          </section>
        </div>
      ) : null}
      {open ? <TriageDialog card={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

/* ---------- Laboratory ---------- */

const STEP: Record<LabOrder['status'], { word: string; fill: string }> = {
  ordered: { word: 'Take the sample', fill: 'fill-none' },
  collected: { word: 'Enter results', fill: 'fill-you' },
  resulted: { word: 'Check and release', fill: 'fill-wait' },
  released: { word: 'Released', fill: 'fill-done' },
  cancelled: { word: 'Cancelled', fill: 'fill-stale' },
};

export function LabBench() {
  const [view, setView] = useState<'open' | 'released' | 'cancelled'>('open');
  const { data, isPending, error, refetch } = useLabOrders(view);
  const [entering, setEntering] = useState<LabOrder | null>(null);
  const [checking, setChecking] = useState<LabOrder | null>(null);
  const [cancelling, setCancelling] = useState<LabOrder | null>(null);
  const collect = useAction((o: LabOrder) => api.post(`/lab/orders/${o.id}/collect`), {
    success: (_, o) => `Sample ${o.accession} taken`,
    invalidate: [['lab']],
  });
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Laboratory"
        sub={
          view === 'open' && data
            ? data.length
              ? `${plural(data.length, 'test')} in progress`
              : 'Nothing in progress'
            : undefined
        }
        actions={
          <Segmented
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'open', label: 'In progress' },
              { value: 'released', label: 'Released' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={5} height={34} /> : null}
      {data && !data.length ? (
        <Empty title={view === 'open' ? 'The bench is clear' : 'Nothing here'}>
          New orders appear here as soon as a doctor places them.
        </Empty>
      ) : null}
      {data?.length ? (
        <table className="table table-stack">
          <thead>
            <tr>
              <th>Sample</th>
              <th>Test</th>
              <th>Patient</th>
              <th className="hide-sm">Asked by</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
              <tr key={o.id}>
                <td className="num">
                  <i className={cx('mark', STEP[o.status].fill)} aria-hidden="true" style={{ marginRight: 8 }} />
                  {o.accession}
                </td>
                <td>
                  <span className="strong">{o.name}</span> {o.urgent ? <Tag tone="clash">Urgent</Tag> : null}
                  {o.note ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      {o.note}
                    </span>
                  ) : null}
                  {o.cancelled ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      {o.cancelled.reason}
                    </span>
                  ) : null}
                </td>
                <td>
                  {o.patient?.name}
                  <span className="xs muted num" style={{ display: 'block' }}>
                    {[o.patient ? person(o.patient) : '', o.patient?.mrn].filter(Boolean).join(' · ')}
                  </span>
                </td>
                <td className="small muted hide-sm">
                  {o.ordered_by.name}
                  <span className="xs" style={{ display: 'block' }}>
                    {ago(o.ordered_at)}
                  </span>
                </td>
                <td>
                  <div className="cluster" style={{ justifyContent: 'flex-end' }}>
                    {o.status === 'ordered' ? (
                      <Button
                        size="sm"
                        variant="primary"
                        busy={collect.isPending && collect.variables?.id === o.id}
                        onClick={() => collect.mutate(o)}
                      >
                        Sample taken
                      </Button>
                    ) : null}
                    {o.status === 'collected' ? (
                      <Button size="sm" variant="primary" onClick={() => setEntering(o)}>
                        Enter results
                      </Button>
                    ) : null}
                    {o.status === 'resulted' ? (
                      <Button size="sm" variant="primary" onClick={() => setChecking(o)}>
                        Check and release
                      </Button>
                    ) : null}
                    {o.status === 'released' ? (
                      <Button size="sm" variant="ghost" onClick={() => setChecking(o)}>
                        View
                      </Button>
                    ) : null}
                    {o.status === 'ordered' || o.status === 'collected' ? (
                      <Button size="sm" variant="ghost" onClick={() => setCancelling(o)}>
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {entering ? <ResultsDialog order={entering} onClose={() => setEntering(null)} /> : null}
      {checking ? (
        <ReleaseDialog
          order={checking}
          onClose={() => setChecking(null)}
          onEdit={() => {
            setEntering(checking);
            setChecking(null);
          }}
        />
      ) : null}
      {cancelling ? <CancelTest order={cancelling} onClose={() => setCancelling(null)} /> : null}
    </div>
  );
}

function ResultsDialog({ order, onClose }: { order: LabOrder; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.results.map((r) => [r.name, r.value])),
  );
  const [comment, setComment] = useState(order.comment);
  const save = useAction(() => api.post(`/lab/orders/${order.id}/results`, { values, comment }), {
    success: 'Saved. Check it, then release it.',
    invalidate: [['lab']],
    onSuccess: onClose,
    quietError: true,
  });
  const missing = (order.analytes ?? []).some((a) => fieldError(save.error, a.name));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={order.name}
      description={`${order.patient?.name} · ${order.accession}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save results
          </Button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error && !missing ? errorMessage(save.error) : undefined} />
        {(order.analytes ?? []).map((a, i) => (
          <Field
            key={a.name}
            label={a.unit ? `${a.name} (${a.unit})` : a.name}
            hint={a.interval !== '—' ? `Reference ${a.interval}` : undefined}
            error={fieldError(save.error, a.name)}
          >
            <Input
              className="num"
              value={values[a.name] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [a.name]: e.target.value }))}
              autoFocus={i === 0}
            />
          </Field>
        ))}
        <Field label="Comment (optional)">
          <Textarea
            style={{ minHeight: 60 }}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Sample slightly haemolysed."
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ReleaseDialog({ order, onClose, onEdit }: { order: LabOrder; onClose: () => void; onEdit: () => void }) {
  const release = useAction(() => api.post(`/lab/orders/${order.id}/release`), {
    success: `${order.name} released to the doctor and patient`,
    invalidate: [['lab']],
    onSuccess: onClose,
  });
  const done = order.status === 'released';
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={order.name}
      description={
        done
          ? `${order.patient?.name} · ${order.accession} · released by ${order.released?.by.name} ${ago(order.released!.at)}`
          : `${order.patient?.name} · ${order.accession}. Once released, the report joins the patient’s record and cannot be changed.`
      }
      footer={
        done ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onEdit}>Change a value</Button>
            <Button variant="primary" busy={release.isPending} onClick={() => release.mutate()}>
              Release report
            </Button>
          </>
        )
      }
    >
      <table className="table">
        <thead>
          <tr>
            <th>Measurement</th>
            <th>Result</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {order.results.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className="num">
                <b className={r.flag ? 'clash-text' : undefined}>{r.value}</b> {r.unit}{' '}
                {r.flag ? <Tag tone="clash">{r.flag === 'H' ? 'High' : 'Low'}</Tag> : null}
              </td>
              <td className="num muted">{r.interval}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.comment ? <p style={{ marginTop: 14 }}>{order.comment}</p> : null}
      <p className="xs muted" style={{ marginTop: 14 }}>
        Entered by {order.resulted?.by.name}. High and low come from comparing each value with the reference interval in
        the price list.
      </p>
    </Dialog>
  );
}

function CancelTest({ order, onClose }: { order: LabOrder; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/lab/orders/${order.id}/cancel`, { reason }), {
    success: 'Test cancelled and taken off the bill',
    invalidate: [['lab'], ['encounter'], ['invoices']],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Cancel this test?"
      description={`${order.name} for ${order.patient?.name}. It is also taken off the invoice.`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button
            variant="danger"
            busy={cancel.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => cancel.mutate()}
          >
            Cancel test
          </Button>
        </>
      }
    >
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Patient declined" autoFocus />
      </Field>
    </Dialog>
  );
}

/* ---------- Waiting-room board (public, tokens only) ---------- */

export function Board() {
  const { key = '' } = useParams();
  const { data, error } = useQuery({
    queryKey: ['board', key],
    queryFn: () =>
      api.get<{ clinic: string; rooms: { doctor: string; now: number | null; next: number[] }[] }>(`/board/${key}`),
    refetchInterval: 8000,
  });
  if (error)
    return (
      <main className="content">
        <ErrorState error={error} />
      </main>
    );
  return (
    <main className="board">
      <header className="spread">
        <span className="cluster">
          <Glyph />
          <b className="display" style={{ fontSize: '1.5rem' }}>
            {data?.clinic}
          </b>
        </span>
        <span className="display num" style={{ fontSize: '1.5rem' }}>
          {time(new Date())}
        </span>
      </header>
      <div className="board-rooms">
        {(data?.rooms ?? []).map((r) => (
          <section key={r.doctor}>
            <h2 className="label">{r.doctor}</h2>
            <div className="board-now num" aria-label={r.now ? `Now seeing token ${r.now}` : 'Between patients'}>
              {r.now ?? '–'}
            </div>
            <p className="label muted">{r.now ? 'Now seeing' : 'Please wait'}</p>
            <ol className="board-next num" aria-label="Next tokens">
              {r.next.slice(0, 5).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </section>
        ))}
        {data && !data.rooms.length ? <p style={{ fontSize: '1.5rem' }}>No patients are waiting.</p> : null}
      </div>
    </main>
  );
}
