import { useState } from 'react';
import { Button, Check, Input, Skeleton, cx } from '../../components/ui';
import { api } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { keys, useAction, useTasks } from '../../lib/queries';
import type { CareTask } from '../../lib/types';

export function Tasks({ pid }: { pid: string }) {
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
            : 'You have no open tasks. New tasks from your clinician will appear here.'}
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
