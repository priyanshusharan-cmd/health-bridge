import { useState } from 'react';
import { Button, Dialog, FormError, Skeleton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { keys, useAction, useOverview } from '../../lib/queries';
import type { CareTeamMember } from '../../lib/types';

/** The doctors who can open this patient's record, and a way to end that. */
export function CareTeam() {
  const user = useUser();
  const { data, isPending } = useOverview(user.id);
  const [leaving, setLeaving] = useState<CareTeamMember | null>(null);
  return (
    <section className="section">
      <div className="section-head">
        <h2>Doctors who can open your record</h2>
      </div>
      {isPending ? <Skeleton lines={2} /> : null}
      {data && !data.care_team.length ? <p className="muted">No doctor can open your record at the moment.</p> : null}
      <ul className="list">
        {(data?.care_team ?? []).map((doctor) => (
          <li key={doctor.id} className="spread" style={{ padding: '8px 0' }}>
            <span>
              <b>{doctor.name}</b> <span className="small muted">{doctor.specialty}</span>
            </span>
            {user.is_demo ? null : (
              <Button size="sm" onClick={() => setLeaving(doctor)} aria-label={`Remove ${doctor.name}`}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {leaving ? <RemoveDoctor doctor={leaving} onClose={() => setLeaving(null)} /> : null}
    </section>
  );
}

function RemoveDoctor({ doctor, onClose }: { doctor: CareTeamMember; onClose: () => void }) {
  const { id } = useUser();
  const remove = useAction(() => api.del(`/patients/${id}/care-team/${doctor.id}`), {
    success: `${doctor.name} can no longer open your record`,
    invalidate: [keys.patient(id)],
    onSuccess: onClose,
    quietError: true,
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${doctor.name}?`}
      footer={
        <>
          <Button onClick={onClose}>Keep</Button>
          <Button variant="primary" busy={remove.isPending} onClick={() => remove.mutate()}>
            Remove doctor
          </Button>
        </>
      }
    >
      <div className="stack">
        <FormError error={remove.error ? errorMessage(remove.error) : undefined} />
        <p>
          They will no longer be able to open your records, readings or messages. Notes and prescriptions they have
          already signed stay with the clinic.
        </p>
        <p className="muted">Booking or attending another visit with them gives access again.</p>
      </div>
    </Dialog>
  );
}
