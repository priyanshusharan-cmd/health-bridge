import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { keys, useAction, useBrief, useLanguages } from '../../lib/queries';

export function Composer({ pid, onClose }: { pid: string; onClose: () => void }) {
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
      description="The patient sees the plain-language version and, if chosen, your reviewed translation. Clinical text is never translated automatically."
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
