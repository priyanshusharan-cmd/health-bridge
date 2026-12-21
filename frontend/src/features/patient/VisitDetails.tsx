import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  ErrorState,
  Field,
  FormError,
  Input,
  PageHead,
  Segmented,
  Select,
  Skeleton,
  Textarea,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { keys, useAction, useIntake, useLanguages } from '../../lib/queries';
import { useSite } from '../../lib/site';

export function VisitDetails() {
  const user = useUser();
  const { data, isPending, error, refetch } = useIntake(user.id);
  return (
    <div className="stack-lg">
      <PageHead
        title="Visit details"
        sub="Write it the way you would say it. Any language is fine; your doctor sees your own words."
      />
      {isPending ? <Skeleton lines={6} /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <DetailsForm key={data.current?.id ?? 'new'} current={data.current} history={data.history} /> : null}
    </div>
  );
}

function DetailsForm({
  current,
  history,
}: {
  current: import('../../lib/types').Intake | null;
  history: import('../../lib/types').Intake[];
}) {
  const site = useSite();
  const user = useUser();
  const navigate = useNavigate();
  const languages = useLanguages();
  const [fresh, setFresh] = useState(false);
  const [form, setForm] = useState({
    reason: current?.reason ?? '',
    duration: current?.duration ?? '',
    questions: current?.questions ?? '',
    language: current?.language ?? user.language,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = useAction(
    async () => {
      await api.put(`/patients/${user.id}/intake`, { ...form, new_visit: fresh });
      await api.post(`/patients/${user.id}/brief`, {});
    },
    {
      success: 'Sent. Your doctor sees this before your visit.',
      invalidate: [keys.patient(user.id)],
      onSuccess: () => navigate('/'),
      quietError: true,
    },
  );
  const err = (k: string) => fieldError(save.error, k);
  return (
    <div className="cols cols-2">
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {current ? (
          <Segmented
            label="Which visit"
            value={fresh ? 'new' : 'same'}
            onChange={(v) => {
              setFresh(v === 'new');
              setForm((f) =>
                v === 'new'
                  ? { ...f, reason: '', duration: '', questions: '' }
                  : {
                      reason: current.reason,
                      duration: current.duration,
                      questions: current.questions,
                      language: current.language,
                    },
              );
            }}
            options={[
              { value: 'same', label: 'Update this visit' },
              { value: 'new', label: 'A new problem' },
            ]}
          />
        ) : null}
        <FormError error={save.error && !err('reason') ? errorMessage(save.error) : undefined} />
        <Field
          label="What is bothering you?"
          error={err('reason')}
          hint="What you feel, where, what makes it better or worse."
        >
          <Textarea
            value={form.reason}
            onChange={set('reason')}
            style={{ minHeight: 160 }}
            placeholder="I get breathless when I climb the stairs at work, and I am tired by lunchtime."
          />
        </Field>
        <Field label="Since when?" error={err('duration')}>
          <Input value={form.duration} onChange={set('duration')} placeholder="About two weeks" />
        </Field>
        <Field
          label="What do you want to ask?"
          error={err('questions')}
          hint="One question on each line. They reach the doctor so none gets forgotten."
        >
          <Textarea value={form.questions} onChange={set('questions')} placeholder="Do I need to change my tablets?" />
        </Field>
        <Field label="Language you wrote in">
          <Select value={form.language} onChange={set('language')}>
            {(languages.data ?? []).map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="form-actions">
          <Button type="submit" variant="primary" busy={save.isPending} disabled={!form.reason.trim()}>
            Send to my doctor
          </Button>
          {current && !fresh ? <span className="small muted">Last sent {ago(current.updated_at)}</span> : null}
        </div>
      </form>
      <aside className="stack-lg small">
        <section>
          <div className="section-head">
            <h2>Also worth adding</h2>
          </div>
          <ul className="list">
            <li style={{ padding: '8px 0' }}>
              <Link to="/records">Earlier reports and prescriptions</Link>
            </li>
            <li style={{ padding: '8px 0' }}>
              <Link to="/health">Medicines you take, and allergies</Link>
            </li>
            <li style={{ padding: '8px 0' }}>
              <Link to="/health">Readings from home, such as blood pressure</Link>
            </li>
          </ul>
        </section>
        {history.length ? (
          <section>
            <div className="section-head">
              <h2>Earlier visits</h2>
            </div>
            <ul className="list">
              {history.map((h) => (
                <li key={h.id} style={{ padding: '8px 0' }}>
                  <span className="muted">{day(h.created_at, { year: true })}</span>
                  <p className="clamp-2" dir="auto">
                    {h.reason}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="muted">
          This form is not monitored in real time. For chest pain, trouble breathing or heavy bleeding, call{' '}
          {site.data?.emergency_number ?? 'your local emergency number'} now.
        </p>
      </aside>
    </div>
  );
}
