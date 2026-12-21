import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button, Dialog, ErrorState, Notice, Skeleton, Tag, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { person, time } from '../../lib/format';
import { useAction, useEncounter } from '../../lib/queries';
import type { Encounter } from '../../lib/types';
import { VisitPaper } from '../shared/Documents';
import { OpenVisit } from './OpenVisit';
import { OrderTests } from './OrderTests';

export function ConsultRoom() {
  const { eid = '' } = useParams();
  const { data, isPending, error, refetch } = useEncounter(eid);
  const navigate = useNavigate();
  const start = useAction(() => api.post(`/encounters/${eid}/start`), { invalidate: [['encounter', eid], ['queue']] });
  const [adding, setAdding] = useState(false);
  if (isPending) return <Skeleton lines={10} height={22} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (data.status === 'in_consult') return <OpenVisit key={data.id} visit={data} />;
  if (data.status === 'completed') {
    return (
      <div className="paper-page">
        <div className="spread no-print" style={{ marginBottom: 20 }}>
          <Link to={`/patients/${data.patient_id}/visits`}>← {data.patient.name}</Link>
          <span className="cluster">
            <Button size="sm" onClick={() => setAdding(true)}>
              Add to note
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </span>
        </div>
        <VisitPaper visit={data} />
        <div className="cluster no-print" style={{ marginTop: 20 }}>
          <OrderTests visit={data} />
          <Link to="/" className="btn">
            Back to today
          </Link>
        </div>
        {adding ? <Addendum id={eid} onClose={() => setAdding(false)} /> : null}
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <VisitHead visit={data} />
      {data.status === 'left' ? (
        <Notice tone="quiet" title="This patient left before being seen">
          {data.left?.reason}
        </Notice>
      ) : (
        <Notice
          title={data.status === 'ready' ? 'Ready for you' : 'Still waiting for the nurse'}
          action={
            <Button variant="primary" busy={start.isPending} onClick={() => start.mutate()}>
              Start consultation
            </Button>
          }
        >
          {data.status === 'ready'
            ? 'Measurements are in.'
            : 'You can start now; measurements can be added during the visit.'}
        </Notice>
      )}
      <Button variant="ghost" onClick={() => navigate('/')}>
        Back to today
      </Button>
    </div>
  );
}

export function VisitHead({ visit, status }: { visit: Encounter; status?: React.ReactNode }) {
  return (
    <header className="patient-head" style={{ borderBottom: 'var(--hair) solid var(--ink)' }}>
      <div>
        <h1 className="patient-name">{visit.patient.name}</h1>
        <div className="patient-meta small">
          <span className="strong num" style={{ color: 'var(--ink)' }}>
            Token {visit.token}
          </span>
          <span>{person(visit.patient)}</span>
          <span className="num">{visit.patient.mrn}</span>
          <span>Arrived {time(visit.arrived_at)}</span>
          {visit.urgent ? <Tag tone="clash">Urgent</Tag> : null}
        </div>
      </div>
      {status}
    </header>
  );
}

function Addendum({ id, onClose }: { id: string; onClose: () => void }) {
  const [text, setText] = useState('');
  const save = useAction(() => api.post(`/encounters/${id}/addenda`, { text }), {
    success: 'Added to the note',
    invalidate: [['encounter', id]],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add to note"
      description="The signed note stays as it is. This is added below it with your name and the time, and the patient can read it."
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={text.trim().length < 3}
            onClick={() => save.mutate()}
          >
            Add
          </Button>
        </>
      }
    >
      <Textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Addition" autoFocus />
    </Dialog>
  );
}
