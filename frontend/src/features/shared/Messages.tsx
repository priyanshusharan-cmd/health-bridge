import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Avatar,
  Button,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  PageHead,
  Segmented,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { useTyping } from '../../lib/events';
import { shortcut } from '../../lib/device';
import { ago, day, time } from '../../lib/format';
import { keys, useAction, useInbox, usePatientConversations, useThread } from '../../lib/queries';
import type { Conversation } from '../../lib/types';

export function Inbox() {
  const user = useUser();
  const { cid } = useParams();
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const { data, isPending, error, refetch } = useInbox(status);
  const [composing, setComposing] = useState(false);
  const awaitingMe = (data ?? []).filter((c) => c.awaiting === user.role).length;
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Messages"
        sub={awaitingMe ? `${awaitingMe} waiting for your reply` : 'You are up to date'}
        actions={
          <>
            <Segmented
              label="Show"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'open', label: 'Open' },
                { value: 'resolved', label: 'Closed' },
              ]}
            />
            {user.role === 'patient' ? (
              <Button variant="primary" onClick={() => setComposing(true)}>
                New message
              </Button>
            ) : null}
          </>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      <div className="inbox" data-open={!!cid}>
        <nav className="inbox-list" aria-label="Conversations">
          {isPending ? (
            <div style={{ padding: 16 }}>
              <Skeleton lines={4} />
            </div>
          ) : null}
          {data && !data.length ? (
            <div style={{ padding: 20 }} className="small muted">
              {status === 'open'
                ? user.role === 'patient'
                  ? 'No open conversations. Ask your care team anything before or after a visit.'
                  : 'No open conversations with your patients.'
                : 'No closed conversations.'}
            </div>
          ) : null}
          {(data ?? []).map((c) => (
            <InboxItem key={c.id} c={c} active={c.id === cid} />
          ))}
        </nav>
        {cid ? (
          <ThreadView id={cid} />
        ) : (
          <div className="thread-none">
            <p className="muted small">Choose a conversation.</p>
          </div>
        )}
      </div>
      {composing ? <NewConversation pid={user.id} onClose={() => setComposing(false)} /> : null}
    </div>
  );
}

function InboxItem({ c, active }: { c: Conversation; active: boolean }) {
  const user = useUser();
  const who = user.role === 'clinician' ? (c.patient?.name ?? 'Patient') : c.last_message.author.name;
  return (
    <Link to={`/messages/${c.id}`} className="inbox-item" aria-current={active ? 'page' : undefined}>
      <Avatar
        initials={
          (user.role === 'clinician'
            ? c.patient?.initials
            : c.last_message.author.name
                .split(' ')
                .map((p) => p[0])
                .slice(0, 2)
                .join('')) ?? '?'
        }
        size={30}
      />
      <div style={{ minWidth: 0 }}>
        <div className={cx('small truncate', c.unread > 0 && 'strong')}>{who}</div>
        <div className="small truncate">{c.subject}</div>
        <div className="xs muted truncate">{c.last_message.text}</div>
      </div>
      <div className="stack" style={{ gap: 6, justifyItems: 'end' }}>
        <span className="xs muted">{ago(c.last_message_at)}</span>
        {c.unread ? (
          <span className="count">{c.unread}</span>
        ) : c.awaiting === user.role ? (
          <i className="mark fill-you" title="Waiting for your reply" />
        ) : null}
      </div>
    </Link>
  );
}

export function ThreadView({ id, embedded }: { id: string; embedded?: boolean }) {
  const user = useUser();
  const navigate = useNavigate();
  const { data, isPending, error } = useThread(id);
  const typing = useTyping(id);
  const [text, setText] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const lastTyping = useRef(0);
  const send = useAction(() => api.post(`/conversations/${id}/messages`, { text }), {
    invalidate: [keys.thread(id), ['inbox']],
    onSuccess: () => setText(''),
  });
  const resolve = useAction(() => api.post(`/conversations/${id}/resolve`, {}), {
    success: 'Conversation closed',
    invalidate: [keys.thread(id), ['inbox']],
  });
  const reopen = useAction(() => api.post(`/conversations/${id}/reopen`), { invalidate: [keys.thread(id), ['inbox']] });

  const queryClient = useQueryClient();
  const count = data?.messages.length ?? 0;
  useEffect(() => {
    if (!count) return;
    body.current?.scrollTo({ top: body.current.scrollHeight });
    void queryClient.invalidateQueries({ queryKey: ['inbox'] }); // opening a thread marks it read
  }, [id, count, queryClient]);

  if (isPending)
    return (
      <div className="thread" style={{ padding: 20 }}>
        <Skeleton lines={5} />
      </div>
    );
  if (error || !data)
    return (
      <div className="thread" style={{ padding: 20 }}>
        <ErrorState error={error} />
      </div>
    );
  const others = data.participants.filter((p) => p.id !== user.id);
  const online = others.filter((p) => p.online).map((p) => p.name);

  return (
    <section className="thread" aria-label={data.subject}>
      <header className="thread-head spread">
        <div style={{ minWidth: 0 }}>
          {!embedded ? (
            <button type="button" className="link-btn xs show-sm" onClick={() => navigate('/messages')}>
              ← Conversations
            </button>
          ) : null}
          <div className="strong truncate">{data.subject}</div>
          <div className="xs muted">
            {user.role === 'clinician' ? (
              <Link to={`/patients/${data.patient_id}`}>
                {data.participants.find((p) => p.role === 'patient')?.name}
              </Link>
            ) : (
              others.map((p) => p.name).join(', ')
            )}
            {online.length ? ` · ${online.join(', ')} online` : ''}
          </div>
        </div>
        <div className="cluster">
          {data.status === 'resolved' ? <Tag>Closed</Tag> : null}
          {user.role === 'clinician' && data.status === 'open' ? (
            <Button size="sm" onClick={() => resolve.mutate()} busy={resolve.isPending}>
              Close
            </Button>
          ) : null}
          {data.status === 'resolved' ? (
            <Button size="sm" variant="ghost" onClick={() => reopen.mutate()}>
              Reopen
            </Button>
          ) : null}
        </div>
      </header>
      <div className="thread-body" ref={body}>
        {data.messages.map((m, i) => {
          const mine = m.author.id === user.id;
          const newDay = i === 0 || day(data.messages[i - 1].created_at) !== day(m.created_at);
          return (
            <div key={m.id} className="stack" style={{ gap: 18 }}>
              {newDay ? (
                <div className="label muted" style={{ textAlign: 'center' }}>
                  {day(m.created_at, { weekday: true })}
                </div>
              ) : null}
              <div className={cx('msg', mine && 'msg-mine')}>
                <span className="xs muted">
                  {mine ? 'You' : m.author.name} · {time(m.created_at)}
                </span>
                <div className="msg-text" dir="auto">
                  {m.text}
                </div>
              </div>
            </div>
          );
        })}
        {data.resolution ? (
          <div className="small muted" style={{ textAlign: 'center' }}>
            Closed by {data.resolution.by.name} {ago(data.resolution.at)}
            {data.resolution.note ? ` — ${data.resolution.note}` : ''}
          </div>
        ) : null}
      </div>
      <form
        className="thread-compose"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send.mutate();
        }}
      >
        <div className="xs muted" aria-live="polite" style={{ minHeight: 16 }}>
          {typing.length ? `${typing.join(', ')} ${typing.length === 1 ? 'is' : 'are'} typing…` : ''}
        </div>
        <Textarea
          value={text}
          placeholder={data.status === 'resolved' ? 'Write to reopen this conversation' : 'Write a reply'}
          aria-label="Reply"
          onChange={(e) => {
            setText(e.target.value);
            if (Date.now() - lastTyping.current > 2500) {
              lastTyping.current = Date.now();
              api.post(`/conversations/${id}/typing`).catch(() => {});
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) {
              e.preventDefault();
              send.mutate();
            }
          }}
        />
        <div className="spread">
          <span className="xs muted">{shortcut('Enter')} to send</span>
          <Button type="submit" variant="primary" size="sm" busy={send.isPending} disabled={!text.trim()}>
            Send
          </Button>
        </div>
      </form>
    </section>
  );
}

export function NewConversation({
  pid,
  onClose,
  subject: initialSubject = '',
}: {
  pid: string;
  onClose: () => void;
  subject?: string;
}) {
  const navigate = useNavigate();
  const [subject, setSubject] = useState(initialSubject);
  const [text, setText] = useState('');
  const start = useAction(() => api.post<{ id: string }>(`/patients/${pid}/conversations`, { subject, text }), {
    invalidate: [['inbox'], keys.area(pid, 'conversations')],
    onSuccess: (r) => {
      onClose();
      navigate(`/messages/${r.id}`);
    },
    quietError: true,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="New message"
      description="Your care team reads messages during clinic hours. For an emergency, call your local emergency number."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={start.isPending} onClick={() => start.mutate()}>
            Send
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {start.error && !fieldError(start.error, 'subject') && !fieldError(start.error, 'text') ? (
          <div className="form-error">{errorMessage(start.error)}</div>
        ) : null}
        <Field label="Subject" error={fieldError(start.error, 'subject')}>
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Question about my tablets"
            autoFocus
          />
        </Field>
        <Field label="Message" error={fieldError(start.error, 'text')}>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

export function PatientMessages({ pid }: { pid: string }) {
  const { data, isPending } = usePatientConversations(pid);
  const [composing, setComposing] = useState(false);
  return (
    <div className="stack">
      <div className="spread">
        <span className="small muted">Conversations with this patient, newest first.</span>
        <Button size="sm" variant="primary" onClick={() => setComposing(true)}>
          Message patient
        </Button>
      </div>
      {isPending ? <Skeleton lines={3} /> : null}
      {data && !data.length ? (
        <Empty title="No conversations yet">
          Start one to ask about something in the brief or to follow up after the visit.
        </Empty>
      ) : null}
      <ul className="list">
        {(data ?? []).map((c) => (
          <li key={c.id}>
            <Link to={`/messages/${c.id}`} className="row-link spread">
              <span style={{ minWidth: 0 }}>
                <span className={cx('truncate', c.unread > 0 && 'strong')} style={{ display: 'block' }}>
                  {c.subject}
                </span>
                <span className="xs muted truncate" style={{ display: 'block' }}>
                  {c.last_message.author.name}: {c.last_message.text}
                </span>
              </span>
              <span className="cluster" style={{ flexWrap: 'nowrap' }}>
                {c.status === 'resolved' ? (
                  <Tag>Closed</Tag>
                ) : c.awaiting === 'clinician' ? (
                  <Tag tone="ink">Your reply</Tag>
                ) : (
                  <Tag>With patient</Tag>
                )}
                <span className="xs muted">{ago(c.last_message_at)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {composing ? <NewConversation pid={pid} onClose={() => setComposing(false)} /> : null}
    </div>
  );
}
