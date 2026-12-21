import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Dialog, Field, FormError, Input, Select } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useAction } from '../../lib/queries';
import type { PatientIdentity } from '../../lib/types';
import { REFRESH } from './refresh';

export function PatientForm({
  patient,
  initialName = '',
  onClose,
  onSaved,
}: {
  patient?: PatientIdentity;
  initialName?: string;
  onClose: () => void;
  onSaved: (p: PatientIdentity) => void;
}) {
  const [form, setForm] = useState({
    name: patient?.name ?? (/\d/.test(initialName) ? '' : initialName),
    phone: patient?.phone ?? (/\d{4,}/.test(initialName) ? initialName : ''),
    date_of_birth: patient?.date_of_birth ?? '',
    sex: patient?.sex ?? 'unspecified',
    email: patient?.email ?? '',
    address: patient?.address ?? '',
    emergency_contact: patient?.emergency_contact ?? '',
  });
  const save = useAction(
    (confirm_new: boolean) => {
      const body = { ...form, date_of_birth: form.date_of_birth || null, confirm_new };
      return patient
        ? api.patch<PatientIdentity>(`/directory/${patient.id}`, body)
        : api.post<PatientIdentity>('/directory', body);
    },
    {
      success: (p) => (patient ? 'Details saved' : `${p.name} registered as ${p.mrn}`),
      invalidate: REFRESH,
      onSuccess: onSaved,
      quietError: true,
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(save.error, k);
  const duplicate = save.error instanceof ApiError && save.error.code === 'possible_duplicate' ? save.error : null;
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={patient ? 'Edit details' : 'Register patient'}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {duplicate ? (
            <Button busy={save.isPending} onClick={() => save.mutate(true)}>
              Register anyway
            </Button>
          ) : null}
          <Button variant="primary" busy={save.isPending && !duplicate} onClick={() => save.mutate(false)}>
            {patient ? 'Save' : 'Register'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {duplicate ? (
          <div className="form-error" role="alert">
            {duplicate.message}{' '}
            <Link to={`/directory/${duplicate.fields.patient_id}`} onClick={onClose}>
              Open that patient
            </Link>
          </div>
        ) : save.error && !['name', 'phone', 'email', 'date_of_birth'].some(err) ? (
          <FormError error={errorMessage(save.error)} />
        ) : null}
        <div className="form-row">
          <Field label="Full name" error={err('name')}>
            <Input value={form.name} onChange={set('name')} autoFocus />
          </Field>
          <Field label="Phone" error={err('phone')}>
            <Input inputMode="tel" value={form.phone} onChange={set('phone')} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Date of birth" error={err('date_of_birth')}>
            <Input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} />
          </Field>
          <Field label="Sex">
            <Select value={form.sex} onChange={set('sex')}>
              <option value="unspecified">Not given</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>
        <Field
          label="Email (optional)"
          hint="Their own address. They need it to sign in and see their record."
          error={err('email')}
        >
          <Input type="email" value={form.email} onChange={set('email')} disabled={patient?.has_login} />
        </Field>
        <div className="form-row">
          <Field label="Address">
            <Input value={form.address} onChange={set('address')} />
          </Field>
          <Field label="Emergency contact">
            <Input value={form.emergency_contact} onChange={set('emergency_contact')} placeholder="Name and phone" />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
