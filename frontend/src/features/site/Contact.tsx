import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, ErrorState, Field, FormError, Input, Notice, Select, Skeleton, Textarea } from '../../components/ui';
import { api, fieldError, generalError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useSite, type Site } from '../../lib/site';
import { useTitle } from '../../lib/useTitle';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Details({ site }: { site: Site }) {
  const { email, phone, address, hours, grievance_officer: officer } = site.contact;
  if (!email && !phone && !address)
    return <p className="muted">Contact details will be published here soon. Until then, your clinic can help you.</p>;
  return (
    <dl className="contact-details">
      {email ? (
        <Row label="Email">
          <a href={`mailto:${email}`}>{email}</a>
        </Row>
      ) : null}
      {phone ? (
        <Row label="Phone">
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
        </Row>
      ) : null}
      {hours ? <Row label="Hours">{hours}</Row> : null}
      {address ? (
        <Row label="Address">
          {site.operator}
          <br />
          {address}
        </Row>
      ) : null}
      {officer ? <Row label="Privacy complaints">{officer}</Row> : null}
    </dl>
  );
}

function MessageForm({ topics }: { topics: Site['topics'] }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    topic: topics[0].value,
    // A demo address cannot receive a reply
    name: user && !user.is_demo ? user.name : '',
    email: user && !user.is_demo ? user.email : '',
    message: '',
  });
  const send = useMutation({ mutationFn: () => api.post('/contact', form) });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate();
  };
  if (send.isSuccess)
    return (
      <Notice title="Message sent">
        Thank you. We will reply to <b>{form.email}</b>.
      </Notice>
    );
  return (
    <form className="form-grid" onSubmit={submit} noValidate>
      <FormError error={generalError(send.error)} />
      <Field label="Topic" error={fieldError(send.error, 'topic')}>
        <Select value={form.topic} onChange={set('topic')}>
          {topics.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="form-row">
        <Field label="Your name" error={fieldError(send.error, 'name')}>
          <Input autoComplete="name" value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email" error={fieldError(send.error, 'email')}>
          <Input type="email" autoComplete="email" value={form.email} onChange={set('email')} />
        </Field>
      </div>
      <Field
        label="Message"
        error={fieldError(send.error, 'message')}
        hint="Please do not include medical details or passwords."
      >
        <Textarea rows={6} maxLength={4000} value={form.message} onChange={set('message')} />
      </Field>
      <div>
        <Button type="submit" variant="primary" busy={send.isPending}>
          Send message
        </Button>
      </div>
    </form>
  );
}

export function Contact() {
  const { data: site, error, refetch } = useSite();
  useTitle('Contact');
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!site) return <Skeleton lines={6} />;
  return (
    <div className="contact">
      <header className="site-title">
        <h1>Contact</h1>
        <p className="lede">
          For an appointment, a result, a bill or anything about your care, please contact your clinic directly. For
          help with HealthBridge itself, write to us.
        </p>
      </header>
      <div className={site.contact.form ? 'contact-columns' : undefined}>
        <section>
          <h2>Reach us</h2>
          <Details site={site} />
          <p className="small">
            The <Link to="/help">Help page</Link> answers common questions about signing in, bookings and records.
          </p>
          <Notice title={`In an emergency, call ${site.emergency_number}`}>
            Messages sent here are not monitored in real time.
          </Notice>
        </section>
        {site.contact.form ? (
          <section>
            <h2>Send a message</h2>
            <MessageForm topics={site.topics} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
