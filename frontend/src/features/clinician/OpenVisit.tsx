import { X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Field, FormError, Input, Textarea } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { keys, useAction } from '../../lib/queries';
import type { Encounter } from '../../lib/types';
import { VisitHead } from './Consult';
import { useAutosave } from './useAutosave';
import { Prescription } from './Prescription';
import { OrderTests } from './OrderTests';
import { Chart } from './VisitChart';

export function OpenVisit({ visit }: { visit: Encounter }) {
  const navigate = useNavigate();
  const { note, change, flush, state, problem, matches, rev } = useAutosave(visit);
  const [reason, setReason] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const invalidate = [['encounter', visit.id], ['queue'], keys.today, keys.patient(visit.patient_id), ['lab']];
  const sign = useAction(
    async () => {
      if (!(await flush())) throw new ApiError(0, 'The note has not been saved yet. Save it before signing.');
      return api.post(`/encounters/${visit.id}/sign`, { rev: rev.current, allergy_reason: reason });
    },
    { success: 'Signed and added to the patient’s record', invalidate, quietError: true },
  );
  const pause = useAction(
    async () => {
      await flush();
      return api.post(`/encounters/${visit.id}/pause`);
    },
    { invalidate, onSuccess: () => navigate('/') },
  );
  const addDiagnosis = () => {
    const text = diagnosis.trim();
    if (text.length > 1 && !note.diagnoses.some((d) => d.text.toLowerCase() === text.toLowerCase()))
      change({ diagnoses: [...note.diagnoses, { text, code: '', provisional: false }] });
    setDiagnosis('');
  };
  const text = (k: 'complaint' | 'history' | 'examination' | 'assessment' | 'plan' | 'advice') => ({
    value: note[k],
    onChange: (e: { target: { value: string } }) => change({ [k]: e.target.value }),
  });
  const word = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Not saved' }[state];
  const canSign = note.assessment.trim() || note.diagnoses.length;

  return (
    <div>
      <VisitHead
        visit={visit}
        status={
          <span className="small" aria-live="polite">
            <i
              className={`mark ${state === 'saved' ? 'fill-done' : state === 'error' ? 'fill-clash' : 'fill-busy'}`}
              aria-hidden="true"
            />{' '}
            {word}
          </span>
        }
      />
      <div className="cols cols-consult">
        <div className="form-grid consult-note">
          {state === 'error' ? (
            <div className="form-error" role="alert">
              {problem}{' '}
              <button type="button" className="link-btn" onClick={() => void flush()}>
                Try again
              </button>
            </div>
          ) : null}
          <Field label="Why they came">
            <Textarea style={{ minHeight: 64 }} {...text('complaint')} placeholder={visit.complaint} />
          </Field>
          <Field label="History">
            <Textarea {...text('history')} />
          </Field>
          <Field label="Examination">
            <Textarea {...text('examination')} />
          </Field>
          <div className="field">
            <label className="label" htmlFor="dx">
              Diagnosis
            </label>
            {note.diagnoses.length ? (
              <ul className="cluster" style={{ listStyle: 'none', padding: 0 }}>
                {note.diagnoses.map((d, i) => (
                  <li key={d.text} className="chip">
                    <span className="strong">{d.text}</span>
                    <button
                      type="button"
                      className="xs link-btn"
                      aria-pressed={d.provisional}
                      onClick={() =>
                        change({
                          diagnoses: note.diagnoses.map((x, j) =>
                            j === i ? { ...x, provisional: !x.provisional } : x,
                          ),
                        })
                      }
                    >
                      {d.provisional ? 'provisional' : 'confirmed'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${d.text}`}
                      onClick={() => change({ diagnoses: note.diagnoses.filter((_, j) => j !== i) })}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="input-group">
              <Input
                id="dx"
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDiagnosis();
                  }
                }}
                onBlur={addDiagnosis}
                placeholder="Type a diagnosis, then Enter"
              />
              <Button onClick={addDiagnosis}>Add</Button>
            </div>
          </div>
          <Field label="Assessment">
            <Textarea style={{ minHeight: 72 }} {...text('assessment')} />
          </Field>
          <Prescription items={note.prescription} onChange={(prescription) => change({ prescription })} />
          {matches.length ? (
            <div className="conflict-box" role="alert">
              <span className="label">
                <i className="mark fill-clash" aria-hidden="true" /> Possible allergy
              </span>
              {matches.map((m) => (
                <p key={m.medicine + m.allergy} style={{ marginTop: 6 }}>
                  <b>{m.medicine}</b> may match the listed allergy to <b>{m.allergy}</b>
                  {m.reaction ? ` (${m.reaction})` : ''}.
                </p>
              ))}
              <Field label="Reason to prescribe anyway" className="reason">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Tolerated amoxicillin in 2024"
                />
              </Field>
              <p className="xs muted" style={{ marginTop: 6 }}>
                Allergy matches are based on medicine names only. Interactions and doses are not checked.
              </p>
            </div>
          ) : null}
          <Field label="Plan" hint="Clinic record only. Not shared with the patient.">
            <Textarea {...text('plan')} />
          </Field>
          <Field label="Advice for the patient" hint="Shared with the patient when you sign. Use everyday words.">
            <Textarea {...text('advice')} />
          </Field>
          <Field label="See them again on">
            <Input
              type="date"
              value={note.follow_up_on ?? ''}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => change({ follow_up_on: e.target.value || null })}
              style={{ maxWidth: 200 }}
            />
          </Field>
        </div>
        <Chart visit={visit} />
      </div>
      <div className="review-bar">
        <FormError error={sign.error ? errorMessage(sign.error) : undefined} />
        <div className="cluster consult-actions" style={{ marginTop: sign.error ? 12 : 0 }}>
          <Button
            variant="primary"
            busy={sign.isPending}
            disabled={!canSign || (matches.length > 0 && reason.trim().length < 5)}
            onClick={() => sign.mutate()}
          >
            Sign and finish
          </Button>
          <OrderTests visit={visit} />
          <Button variant="ghost" busy={pause.isPending} onClick={() => pause.mutate()}>
            Back to queue
          </Button>
          <span className="small muted">
            {!canSign
              ? 'Add a diagnosis or assessment to sign.'
              : 'Signed notes are final. Later changes are added as an addendum.'}
          </span>
        </div>
      </div>
    </div>
  );
}
