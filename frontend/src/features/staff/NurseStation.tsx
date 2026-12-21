import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, ErrorState, PageHead, Skeleton } from '../../components/ui';
import { longDay, plural } from '../../lib/format';
import { useQueue } from '../../lib/queries';
import type { QueueCard } from '../../lib/types';
import { QueueList, QueueRow, TriageDialog } from './Queue';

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
