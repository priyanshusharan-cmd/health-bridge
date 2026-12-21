import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Mark,
  Notice,
  Segmented,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { keys, useAction, useInstructions, useLanguages } from '../../lib/queries';
import type { Instruction } from '../../lib/types';

export function Instructions({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending, error, refetch } = useInstructions(pid);
  if (isPending) return <Skeleton lines={5} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const current = data?.find((i) => i.status === 'published');
  const drafts = data?.filter((i) => i.status === 'draft') ?? [];
  const earlier = data?.filter((i) => i.status === 'superseded' || i.status === 'withdrawn') ?? [];
  return (
    <section className="stack">
      {drafts.map((d) => (
        <InstructionCard key={d.id} item={d} pid={pid} />
      ))}
      {current ? (
        <InstructionCard item={current} pid={pid} />
      ) : drafts.length ? null : (
        <Empty title="No instructions yet">
          {user.role === 'clinician'
            ? 'Write instructions after you approve the brief. Add a plain-language version and, if the patient prefers another language, a reviewed translation.'
            : 'After your visit, your clinician’s instructions appear here in plain language.'}
        </Empty>
      )}
      {earlier.length ? (
        <details>
          <summary className="small muted" style={{ cursor: 'pointer', padding: '8px 0' }}>
            {earlier.length} earlier version{earlier.length === 1 ? '' : 's'}
          </summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {earlier.map((i) => (
              <InstructionCard key={i.id} item={i} pid={pid} compact />
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function InstructionCard({ item, pid, compact }: { item: Instruction; pid: string; compact?: boolean }) {
  const user = useUser();
  const navigate = useNavigate();
  const languages = useLanguages();
  const lang = languages.data?.find((l) => l.code === item.language);
  const [view, setView] = useState<'plain' | 'translated' | 'clinical'>(
    user.role === 'patient' && item.translated ? 'translated' : 'plain',
  );
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState('');
  const ack = useAction(
    (body: { status: 'understood' | 'question'; question?: string }) =>
      api.post<{ conversation_id: string | null }>(`/instructions/${item.id}/acknowledge`, body),
    {
      success: (_, b) =>
        b.status === 'understood'
          ? 'Thanks. Your clinician can see you have read this.'
          : 'Question sent to your care team',
      invalidate: [keys.area(pid, 'instructions'), ['inbox']],
      onSuccess: (r) => {
        setAsking(false);
        if (r.conversation_id) navigate(`/messages/${r.conversation_id}`);
      },
    },
  );
  const publish = useAction(() => api.post(`/instructions/${item.id}/publish`, { override_reason: reason }), {
    success: 'Sent to the patient',
    invalidate: [keys.area(pid, 'instructions'), keys.today],
  });
  const withdraw = useAction(() => api.post(`/instructions/${item.id}/withdraw`, { reason }), {
    success: 'Instructions withdrawn',
    invalidate: [keys.area(pid, 'instructions')],
    onSuccess: () => setWithdrawing(false),
  });
  const text = view === 'translated' ? item.translated : view === 'clinical' ? item.original : item.plain;
  const options: { value: 'plain' | 'translated' | 'clinical'; label: string }[] = [
    { value: 'plain', label: 'Plain English' },
  ];
  if (item.translated) options.push({ value: 'translated', label: lang?.name.split(' (')[0] ?? item.language });
  if (user.role === 'clinician') options.push({ value: 'clinical', label: 'Clinical' });

  return (
    <article className={cx('panel', compact && 'notice-quiet')} style={{ padding: compact ? 16 : 24 }}>
      <div className="spread" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="cluster">
          {item.status === 'published' ? (
            <Tag tone="solid">Current</Tag>
          ) : item.status === 'draft' ? (
            <Tag tone="ink">Draft</Tag>
          ) : (
            <Tag>{item.status === 'withdrawn' ? 'Withdrawn' : 'Replaced'}</Tag>
          )}
          <span className="small muted">
            Version {item.version} · {item.author.name} · {day(item.published_at ?? item.created_at)}
          </span>
        </div>
        {options.length > 1 && !compact ? (
          <Segmented label="Version" value={view} onChange={setView} options={options} />
        ) : null}
      </div>
      {item.reassess && user.role === 'clinician' ? (
        <div style={{ marginBottom: 14 }}>
          <Notice title="New information since these were sent">
            The patient’s records or medicines changed after publication. Check whether these instructions still hold.
          </Notice>
        </div>
      ) : null}
      <p
        className="prose"
        dir="auto"
        lang={view === 'translated' ? item.language : 'en'}
        style={{ fontSize: compact ? 'var(--t-base)' : 'var(--t-lg)', lineHeight: 1.6 }}
      >
        {text}
      </p>
      {item.withdrawn ? (
        <p className="small clash-text" style={{ marginTop: 10 }}>
          Withdrawn by {item.withdrawn.by.name}: {item.withdrawn.reason}
        </p>
      ) : null}
      {item.override_reason && user.role === 'clinician' && !compact ? (
        <p className="xs muted" style={{ marginTop: 10 }}>
          Sent without an approved brief: {item.override_reason}
        </p>
      ) : null}
      {!compact ? (
        <div style={{ marginTop: 18 }}>
          {item.status === 'published' && user.role === 'patient' ? (
            item.acknowledgement ? (
              <span className="small muted">
                <Mark fill={item.acknowledgement.status === 'understood' ? 'fill-done' : 'fill-you'} />{' '}
                {item.acknowledgement.status === 'understood'
                  ? 'You marked these as understood'
                  : 'You asked a question'}{' '}
                {ago(item.acknowledgement.at)}
              </span>
            ) : asking ? (
              <div className="form-grid">
                <Field label="Your question">
                  <Textarea value={question} onChange={(e) => setQuestion(e.target.value)} autoFocus />
                </Field>
                <div className="form-actions">
                  <Button
                    variant="primary"
                    busy={ack.isPending}
                    disabled={question.trim().length < 3}
                    onClick={() => ack.mutate({ status: 'question', question })}
                  >
                    Send question
                  </Button>
                  <Button variant="ghost" onClick={() => setAsking(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="cluster">
                <Button variant="primary" busy={ack.isPending} onClick={() => ack.mutate({ status: 'understood' })}>
                  I understand
                </Button>
                <Button onClick={() => setAsking(true)}>I have a question</Button>
              </div>
            )
          ) : null}
          {item.status === 'published' && user.role === 'clinician' ? (
            <div className="spread" style={{ flexWrap: 'wrap' }}>
              <span className="small muted">
                {item.acknowledgement
                  ? item.acknowledgement.status === 'understood'
                    ? `Patient marked these as understood ${ago(item.acknowledgement.at)}`
                    : `Patient asked a question ${ago(item.acknowledgement.at)}`
                  : 'Not yet acknowledged by the patient'}
              </span>
              <Button size="sm" variant="danger" onClick={() => setWithdrawing(true)}>
                Withdraw
              </Button>
            </div>
          ) : null}
          {item.status === 'draft' && user.role === 'clinician' ? (
            <div className="form-grid">
              <Field
                label="Reason, if the brief is not approved"
                hint="Leave empty when the current brief is approved."
              >
                <Input value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <div className="form-actions">
                <Button variant="primary" busy={publish.isPending} onClick={() => publish.mutate()}>
                  Send to patient
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <Dialog
        open={withdrawing}
        onOpenChange={setWithdrawing}
        title="Withdraw instructions"
        description="The patient sees that these were withdrawn and why."
        footer={
          <>
            <Button onClick={() => setWithdrawing(false)}>Cancel</Button>
            <Button
              variant="danger"
              busy={withdraw.isPending}
              disabled={reason.trim().length < 3}
              onClick={() => withdraw.mutate()}
            >
              Withdraw
            </Button>
          </>
        }
      >
        <Field label="Reason">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Dose changed after lab results"
          />
        </Field>
      </Dialog>
    </article>
  );
}
