import { useState } from 'react';
import { Button, Check, Dialog, Field, FormError, Input, Select } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAction, useDoctors } from '../../lib/queries';
import type { PatientIdentity, QueueCard, QueueDay } from '../../lib/types';
import { useDirectory } from './Directory';
import { PatientForm } from './PatientForm';
import { REFRESH } from './refresh';

export function CheckInDialog({
  patient: given,
  booking,
  onClose,
}: {
  patient?: PatientIdentity;
  booking?: QueueDay['expected'][number];
  onClose: () => void;
}) {
  const [patient, setPatient] = useState<PatientIdentity | null>(given ?? null);
  const [q, setQ] = useState('');
  const found = useDirectory(q.trim());
  const doctors = useDoctors();
  const [doctor, setDoctor] = useState(booking?.clinician_id ?? '');
  const [complaint, setComplaint] = useState(booking?.reason ?? '');
  const [urgent, setUrgent] = useState(false);
  const [adding, setAdding] = useState(false);
  const doctorId = doctor || doctors.data?.[0]?.id || '';
  const save = useAction(
    () =>
      api.post<QueueCard>('/queue', {
        patient_id: patient!.id,
        clinician_id: doctorId,
        appointment_id: booking?.id ?? null,
        complaint,
        urgent,
      }),
    {
      success: (c) => `Token ${c.token} for ${c.patient.name}`,
      invalidate: REFRESH,
      onSuccess: onClose,
      quietError: true,
    },
  );
  if (adding)
    return (
      <PatientForm
        initialName={q}
        onClose={() => setAdding(false)}
        onSaved={(p) => {
          setPatient(p);
          setAdding(false);
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Check in"
      description={
        patient
          ? `${patient.name} · ${patient.mrn} · ${patient.phone}`
          : 'Find the patient by name, phone or hospital number.'
      }
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!patient || !doctorId}
            onClick={() => save.mutate()}
          >
            Give a token
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        {!patient ? (
          <>
            <Input
              type="search"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, phone or hospital number"
              aria-label="Find a patient"
            />
            <ul className="list pick">
              {(found.data?.patients ?? []).slice(0, 7).map((p) => (
                <li key={p.id}>
                  <button type="button" className="menu-item spread" onClick={() => setPatient(p)}>
                    <span className="strong">{p.name}</span>
                    <span className="small muted num">
                      {p.mrn} · {p.phone}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div>
              <Button size="sm" onClick={() => setAdding(true)}>
                New patient
              </Button>
            </div>
          </>
        ) : (
          <>
            {!given ? (
              <button
                type="button"
                className="link-btn small"
                style={{ justifySelf: 'start' }}
                onClick={() => setPatient(null)}
              >
                Choose someone else
              </button>
            ) : null}
            <Field label="Doctor">
              <Select value={doctorId} disabled={!!booking} onChange={(e) => setDoctor(e.target.value)}>
                {(doctors.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.specialty ? `, ${d.specialty}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Reason for coming" hint="In a few words, for the nurse and doctor.">
              <Input value={complaint} onChange={(e) => setComplaint(e.target.value)} maxLength={300} />
            </Field>
            <Check label="Urgent: see before others" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
          </>
        )}
      </div>
    </Dialog>
  );
}
