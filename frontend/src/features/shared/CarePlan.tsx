import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Button,
  Check,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Mark,
  Notice,
  Segmented,
  Select,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { keys, useAction, useBrief, useInstructions, useLanguages, useTasks } from '../../lib/queries';
import type { CareTask, Instruction } from '../../lib/types';

export function CarePlanPage({ pid }: { pid: string }) {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const composing = params.get('compose') === '1';
  const setComposing = (on: boolean) => setParams(on ? { compose: '1' } : {}, { replace: true });
  return (
    <div className="stack-lg">
      {user.role === 'clinician' ? (
        <div className="spread">
          <span className="small muted">
            Instructions are versioned. The patient always sees the current one, and earlier versions stay on record.
          </span>
          <Button variant="primary" onClick={() => setComposing(true)}>
            Write instructions
          </Button>
        </div>
      ) : null}
      <Instructions pid={pid} />
      <Tasks pid={pid} />
      {composing ? <Composer pid={pid} onClose={() => setComposing(false)} /> : null}
    </div>
  );
}

function Instructions({ pid }: { pid: string }) {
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

function Composer({ pid, onClose }: { pid: string; onClose: () => void }) {
  const languages = useLanguages();
  const brief = useBrief(pid);
  const approved =
    brief.data?.brief?.status === 'approved' && brief.data.brief.source_revision === brief.data.source_revision;
  const [form, setForm] = useState({ original: '', plain: '', language: 'en', translated: '', override_reason: '' });
  const [tasks, setTasks] = useState<{ title: string; due_date: string }[]>([]);
  const send = useAction(
    (status: 'published' | 'draft') =>
      api.post<{ tasks_created: number }>(`/patients/${pid}/instructions`, {
        ...form,
        status,
        tasks: tasks.filter((t) => t.title.trim()).map((t) => ({ title: t.title, due_date: t.due_date || null })),
      }),
    {
      success: (_, s) => (s === 'published' ? 'Instructions sent to the patient' : 'Draft saved'),
      invalidate: [keys.area(pid, 'instructions'), keys.area(pid, 'tasks'), keys.today, keys.area(pid, 'overview')],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k: string) => fieldError(send.error, k);
  const lang = languages.data?.find((l) => l.code === form.language);
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title="Write instructions"
      description="The patient sees the plain-language version and, if chosen, your reviewed translation. HealthBridge never translates clinical text automatically."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button busy={send.isPending && send.variables === 'draft'} onClick={() => send.mutate('draft')}>
            Save draft
          </Button>
          <Button
            variant="primary"
            busy={send.isPending && send.variables === 'published'}
            onClick={() => send.mutate('published')}
          >
            Send to patient
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {!brief.isPending && !approved ? (
          <Notice title="No approved brief">
            There is no approved, current brief for this patient. You can still send instructions if you give a reason,
            which is kept on record.
          </Notice>
        ) : null}
        {send.error && !Object.keys((send.error as ApiError).fields ?? {}).length ? (
          <div className="form-error">{errorMessage(send.error)}</div>
        ) : null}
        <Field label="Clinical instructions" hint="For the record and other clinicians." error={err('original')}>
          <Textarea
            value={form.original}
            onChange={set('original')}
            placeholder="Ferrous sulphate 100 mg once daily after breakfast for 3 months. Repeat CBC in 6 weeks."
          />
        </Field>
        <Field
          label="Plain language for the patient"
          hint="Short sentences, everyday words, what to do and when."
          error={err('plain')}
        >
          <Textarea
            value={form.plain}
            onChange={set('plain')}
            placeholder="Take one iron tablet every morning after breakfast for three months. Get your blood tested again in six weeks."
          />
        </Field>
        <div className="form-row">
          <Field label="Patient’s language" error={err('language')}>
            <Select value={form.language} onChange={set('language')}>
              {(languages.data ?? [{ code: 'en', name: 'English', region: '', direction: 'ltr' as const }]).map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {form.language !== 'en' ? (
          <Field
            label={`Reviewed translation (${lang?.name ?? form.language})`}
            hint="Written or checked by you or a qualified colleague."
            error={err('translated')}
          >
            <Textarea
              value={form.translated}
              onChange={set('translated')}
              dir={lang?.direction ?? 'auto'}
              lang={form.language}
            />
          </Field>
        ) : null}
        <div className="field">
          <span className="label">Care tasks for the patient</span>
          {tasks.map((t, i) => (
            <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
              <Input
                value={t.title}
                onChange={(e) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                placeholder="Repeat blood test at City Diagnostics"
                aria-label="Task"
              />
              <Input
                type="date"
                value={t.due_date}
                onChange={(e) => setTasks((ts) => ts.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))}
                style={{ width: 170 }}
                aria-label="Due date"
              />
              <Button
                variant="icon"
                aria-label="Remove task"
                onClick={() => setTasks((ts) => ts.filter((_, j) => j !== i))}
              >
                <X size={16} />
              </Button>
            </div>
          ))}
          <div>
            <Button size="sm" variant="ghost" onClick={() => setTasks((ts) => [...ts, { title: '', due_date: '' }])}>
              <Plus size={14} /> Add a task
            </Button>
          </div>
        </div>
        {!approved ? (
          <Field label="Reason for sending without an approved brief" error={err('override_reason')}>
            <Input
              value={form.override_reason}
              onChange={set('override_reason')}
              placeholder="Phone consultation; records reviewed verbally"
            />
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}

function Tasks({ pid }: { pid: string }) {
  const user = useUser();
  const { data, isPending } = useTasks(pid);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const toggle = useAction((t: CareTask) => api.patch(`/tasks/${t.id}`, { done: t.status !== 'done' }), {
    invalidate: [keys.area(pid, 'tasks'), keys.area(pid, 'overview')],
  });
  const add = useAction(() => api.post(`/patients/${pid}/tasks`, { title, due_date: due || null }), {
    success: 'Task added',
    invalidate: [keys.area(pid, 'tasks')],
    onSuccess: () => {
      setTitle('');
      setDue('');
      setAdding(false);
    },
  });
  const remove = useAction((id: string) => api.del(`/tasks/${id}`), { invalidate: [keys.area(pid, 'tasks')] });
  const open = (data ?? []).filter((t) => t.status === 'open');
  const done = (data ?? []).filter((t) => t.status === 'done');
  return (
    <section className="section">
      <div className="section-head">
        <h2>Tasks</h2>
        {user.role === 'clinician' ? (
          <Button size="sm" onClick={() => setAdding((a) => !a)}>
            Add task
          </Button>
        ) : null}
      </div>
      {adding ? (
        <form
          className="cluster"
          style={{ marginBottom: 16, flexWrap: 'nowrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Bring your glucometer to the visit"
            aria-label="Task"
            autoFocus
          />
          <Input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            style={{ width: 170 }}
            aria-label="Due date"
          />
          <Button type="submit" variant="primary" busy={add.isPending} disabled={title.trim().length < 3}>
            Add
          </Button>
        </form>
      ) : null}
      {isPending ? <Skeleton lines={3} /> : null}
      {data && !data.length ? (
        <p className="muted">
          {user.role === 'clinician'
            ? 'No tasks for this patient.'
            : 'Nothing to do right now. Tasks from your clinician show up here.'}
        </p>
      ) : null}
      <ul className="list">
        {[...open, ...done].map((t) => (
          <li key={t.id} className="spread" style={{ padding: '12px 0', alignItems: 'flex-start' }}>
            <Check
              checked={t.status === 'done'}
              onChange={() => toggle.mutate(t)}
              label={
                <span>
                  <span
                    className={cx(t.status === 'done' && 'muted')}
                    style={t.status === 'done' ? { textDecoration: 'line-through' } : undefined}
                  >
                    {t.title}
                  </span>
                  <span className="xs muted" style={{ display: 'block' }}>
                    {t.due_date ? `Due ${day(t.due_date)}` : 'No due date'} · from {t.created_by.name}
                    {t.status === 'done' && t.completed_at ? ` · done ${ago(t.completed_at)}` : ''}
                  </span>
                  {t.detail ? (
                    <span className="small muted" style={{ display: 'block' }}>
                      {t.detail}
                    </span>
                  ) : null}
                </span>
              }
            />
            {user.role === 'clinician' ? (
              <Button size="sm" variant="ghost" onClick={() => remove.mutate(t.id)} aria-label={`Remove ${t.title}`}>
                Remove
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
