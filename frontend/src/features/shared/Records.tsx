import { useQueryClient } from '@tanstack/react-query';
import { FileText, Upload } from 'lucide-react';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Notice,
  Segmented,
  Select,
  Skeleton,
  Tag,
  Textarea,
  cx,
} from '../../components/ui';
import { API, ApiError, api, errorMessage, fieldError } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, bytes, day } from '../../lib/format';
import { keys, useAction, useRecord, useRecords } from '../../lib/queries';
import type { RecordDetail, UploadJob } from '../../lib/types';

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain';

export function recordPath(pid: string, rid: string, clinician: boolean) {
  return clinician ? `/patients/${pid}/records/${rid}` : `/records/${rid}`;
}

export function RecordsPage({ pid }: { pid: string }) {
  const user = useUser();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const { data, isPending, error, refetch } = useRecords(pid, q.trim(), kind);
  const [uploadOpen, setUploadOpen] = useState(false);
  const clinician = user.role === 'clinician';
  return (
    <div className="stack-lg">
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <div className="cluster" style={{ flex: 1, minWidth: 260 }}>
          <Input
            type="search"
            placeholder="Search titles, providers and text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 360 }}
            aria-label="Search records"
          />
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            style={{ maxWidth: 200 }}
            aria-label="Record type"
          >
            <option value="">All types</option>
            {(data?.kinds ?? []).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Select>
        </div>
        <Button variant="primary" onClick={() => setUploadOpen(true)}>
          Add records
        </Button>
      </div>
      {data?.uploads.length ? <UploadList pid={pid} jobs={data.uploads} /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={5} height={28} /> : null}
      {data && !data.records.length ? (
        q || kind ? (
          <p className="muted">No records match. Try another word or type.</p>
        ) : (
          <Empty
            title="No records yet"
            action={
              <Button variant="primary" onClick={() => setUploadOpen(true)}>
                Add the first record
              </Button>
            }
          >
            {clinician
              ? 'Add reports, prescriptions or scans to this patient’s file.'
              : 'Add lab reports, prescriptions, discharge summaries or a photo of a paper report. Your clinician sees them before your visit.'}
          </Empty>
        )
      ) : null}
      {data?.records.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Record</th>
              <th className="hide-sm">Type</th>
              <th>Date</th>
              <th className="hide-sm">Added</th>
            </tr>
          </thead>
          <tbody>
            {data.records.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={recordPath(pid, r.id, clinician)} className="strong">
                    {r.title}
                  </Link>
                  <div className="xs muted">
                    {r.provider ?? 'Provider not detected'}
                    {r.method === 'tesseract_ocr' || r.method === 'mixed_pdf' ? ' · read from a scan' : ''}
                  </div>
                </td>
                <td className="hide-sm">
                  <Tag>{r.kind}</Tag>
                </td>
                <td className="num">{r.date ? day(r.date) : <span className="muted">Unknown</span>}</td>
                <td className="hide-sm small muted">
                  {ago(r.created_at)}
                  <div className="xs">
                    {r.uploaded_by.role === 'patient'
                      ? clinician
                        ? 'by patient'
                        : 'by you'
                      : `by ${r.uploaded_by.name}`}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <UploadDialog pid={pid} open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}

function UploadList({ pid, jobs }: { pid: string; jobs: UploadJob[] }) {
  const dismiss = useAction((id: string) => api.post(`/upload-jobs/${id}/dismiss`), {
    invalidate: [keys.area(pid, 'records')],
  });
  return (
    <ul className="list box" aria-live="polite">
      {jobs.map((j) => (
        <li key={j.id} style={{ padding: '10px 0' }}>
          <div className="spread">
            <span className="cluster" style={{ gap: 10 }}>
              <FileText size={16} />
              <span className="strong small">{j.filename}</span>
              <span className="xs muted">{bytes(j.size)}</span>
            </span>
            {j.state === 'failed' ? (
              <Button size="sm" variant="ghost" onClick={() => dismiss.mutate(j.id)}>
                Dismiss
              </Button>
            ) : (
              <span className="xs muted">{j.state === 'queued' ? 'Waiting' : 'Reading the document…'}</span>
            )}
          </div>
          {j.state === 'failed' ? (
            <p className="small clash-text" style={{ marginTop: 6 }}>
              {j.error}
            </p>
          ) : (
            <div
              className="progress"
              style={{ marginTop: 8 }}
              role="progressbar"
              aria-valuenow={j.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Processing ${j.filename}`}
            >
              <span style={{ width: `${Math.max(6, j.progress)}%` }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function UploadDialog({
  pid,
  open,
  onOpenChange,
}: {
  pid: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const user = useUser();
  const queryClient = useQueryClient();

  const send = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setBusy(true);
    let ok = 0;
    for (const file of list) {
      const form = new FormData();
      form.append('file', file);
      form.append('idempotency_key', crypto.randomUUID());
      try {
        await api.upload<UploadJob>(`/patients/${pid}/records`, form);
        ok += 1;
      } catch (err) {
        const dup = err instanceof ApiError && err.code === 'duplicate_record';
        toast.error(dup ? 'Already uploaded' : `Could not add ${file.name}`, { description: errorMessage(err) });
      }
    }
    setBusy(false);
    queryClient.invalidateQueries({ queryKey: keys.area(pid, 'records') });
    queryClient.invalidateQueries({ queryKey: keys.area(pid, 'overview') });
    if (ok) {
      toast.success(ok === 1 ? 'Uploading 1 file' : `Uploading ${ok} files`, {
        description: 'Text is read in the background. You can keep working.',
      });
      onOpenChange(false);
      navigate(user.role === 'clinician' ? `/patients/${pid}/records` : '/records');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    send(e.dataTransfer.files);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add records"
      description="PDF, photo (PNG or JPG) or text file, up to 15 MB each."
    >
      <div
        className="dropzone"
        data-over={over}
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        aria-busy={busy}
      >
        <Upload size={22} />
        <b>{busy ? 'Uploading…' : 'Drop files here or choose from your device'}</b>
        <span className="small muted">Photos of paper reports work. Keep the page flat and well lit.</span>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => e.target.files && send(e.target.files)}
        />
      </div>
    </Dialog>
  );
}

function highlight(text: string, q: string | null): { before: string; match: string; after: string } | null {
  if (!q) return null;
  const at = text.indexOf(q);
  if (at < 0) {
    const short = q.slice(0, 60);
    const at2 = text.indexOf(short);
    if (at2 < 0) return null;
    return {
      before: text.slice(0, at2),
      match: text.slice(at2, at2 + short.length),
      after: text.slice(at2 + short.length),
    };
  }
  return { before: text.slice(0, at), match: text.slice(at, at + q.length), after: text.slice(at + q.length) };
}

export function RecordViewer({ pid, rid }: { pid: string; rid: string }) {
  const user = useUser();
  const [params] = useSearchParams();
  const q = params.get('q');
  const { data, isPending, error, refetch } = useRecord(rid);
  const [view, setView] = useState<'text' | 'original'>(q ? 'text' : 'original');
  const parts = useMemo(() => (data ? highlight(data.text, q) : null), [data, q]);
  const back = user.role === 'clinician' ? `/patients/${pid}/records` : '/records';

  if (isPending) return <Skeleton lines={10} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return null;
  const fileUrl = `${API}/records/${rid}/file`;
  const canPreview = data.has_file && (data.media_type === 'application/pdf' || data.media_type.startsWith('image/'));

  return (
    <div className="stack-lg">
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <div>
          <Link to={back} className="small">
            ← All records
          </Link>
          <h2 className="display" style={{ fontSize: '2rem', marginTop: 10 }}>
            {data.title}
          </h2>
          <div className="patient-meta small">
            <span>{data.kind}</span>
            <span>{data.date ? day(data.date, { year: true }) : 'Date unknown'}</span>
            <span>{data.provider ?? 'Provider unknown'}</span>
          </div>
        </div>
        {canPreview ? (
          <Segmented
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: 'original', label: 'Original' },
              { value: 'text', label: 'Text' },
            ]}
          />
        ) : null}
      </div>
      <div className="viewer">
        <div style={{ minWidth: 0 }}>
          {q && !parts && view === 'text' ? (
            <div style={{ marginBottom: 12 }}>
              <Notice tone="quiet" title="The quoted passage was not found">
                The record may have been corrected since the brief was prepared.
              </Notice>
            </div>
          ) : null}
          {view === 'original' && canPreview ? (
            data.media_type === 'application/pdf' ? (
              <iframe className="doc-frame" src={fileUrl} title={`Original of ${data.title}`} />
            ) : (
              <img className="doc-image" src={fileUrl} alt={`Scan of ${data.title}`} />
            )
          ) : (
            <div className="doc-text" dir="auto" role="region" aria-label={`Text of ${data.title}`} tabIndex={0}>
              {parts ? (
                <>
                  {parts.before}
                  <mark ref={(el) => el?.scrollIntoView({ block: 'center' })}>{parts.match}</mark>
                  {parts.after}
                </>
              ) : (
                data.text
              )}
            </div>
          )}
          {data.truncated ? (
            <p className="xs muted" style={{ marginTop: 8 }}>
              Only the first 120,000 characters are stored as text. The original file is complete.
            </p>
          ) : null}
        </div>
        <RecordSide pid={pid} record={data} />
      </div>
    </div>
  );
}

function RecordSide({ pid, record }: { pid: string; record: RecordDetail }) {
  const user = useUser();
  const navigate = useNavigate();
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const scanned = record.method === 'tesseract_ocr' || record.method === 'mixed_pdf';
  return (
    <aside className="stack" style={{ alignContent: 'start' }}>
      <dl className="kv small">
        <dt>Added</dt>
        <dd>
          {ago(record.created_at)} by {record.uploaded_by.id === user.id ? 'you' : record.uploaded_by.name}
        </dd>
        <dt>File</dt>
        <dd>
          {record.filename} · {bytes(record.size)}
        </dd>
        <dt>Text</dt>
        <dd>
          {scanned ? 'Read from a scan; check numbers against the original' : 'Taken directly from the file'}
          {record.text_corrected ? ' · corrected by a clinician' : ''}
        </dd>
        <dt>Version</dt>
        <dd>{record.version}</dd>
      </dl>
      {record.warnings.length ? (
        <Notice tone="clash" title="Parts could not be read">
          {record.warnings.join(' ')}
        </Notice>
      ) : null}
      <div className="cluster">
        <a className="btn btn-sm" href={`${API}/records/${record.id}/file?download=true`}>
          Download
        </a>
        <Button size="sm" onClick={() => setEdit(true)}>
          Correct details
        </Button>
        {user.role === 'clinician' ? (
          <Button size="sm" onClick={() => setTextOpen(true)}>
            Correct text
          </Button>
        ) : null}
      </div>
      {record.versions.length ? (
        <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          <span className="label muted">Changes</span>
          {record.versions.map((v) => (
            <div key={v.id} className="small">
              <b>v{v.version}</b> {Object.keys(v.changes).join(', ')} · {v.author.name}, {ago(v.created_at)}
              {v.reason ? <div className="xs muted">“{v.reason}”</div> : null}
            </div>
          ))}
        </div>
      ) : null}
      <div style={{ marginTop: 'auto', paddingTop: 24 }}>
        <Button size="sm" variant="danger" onClick={() => setRemove(true)}>
          Remove record
        </Button>
      </div>
      <EditDetails record={record} pid={pid} open={edit} onOpenChange={setEdit} />
      <CorrectText record={record} open={textOpen} onOpenChange={setTextOpen} />
      <RemoveRecord
        record={record}
        pid={pid}
        open={remove}
        onOpenChange={setRemove}
        onDone={() => navigate(user.role === 'clinician' ? `/patients/${pid}/records` : '/records')}
      />
    </aside>
  );
}

const KINDS = [
  'Visit note',
  'Lab report',
  'Imaging',
  'Prescription',
  'Discharge summary',
  'Referral',
  'Vaccination',
  'Other',
];

function EditDetails({
  record,
  pid,
  open,
  onOpenChange,
}: {
  record: RecordDetail;
  pid: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const user = useUser();
  const [form, setForm] = useState({
    title: record.title,
    kind: record.kind,
    date: record.date ?? '',
    provider: record.provider ?? '',
    reason: '',
  });
  const save = useAction(
    () => api.patch(`/records/${record.id}`, { ...form, date: form.date || null, provider: form.provider || null }),
    {
      success: 'Record details updated',
      invalidate: [keys.record(record.id), keys.area(pid, 'records'), keys.area(pid, 'brief')],
      onSuccess: () => onOpenChange(false),
      quietError: true,
    },
  );
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Correct details"
      description="The original file never changes. Each correction is kept as a version."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error && !Object.keys((save.error as ApiError).fields ?? {}).length ? (
          <div className="form-error">{errorMessage(save.error)}</div>
        ) : null}
        <Field label="Title" error={fieldError(save.error, 'title')}>
          <Input value={form.title} onChange={set('title')} />
        </Field>
        <div className="form-row">
          <Field label="Type" error={fieldError(save.error, 'kind')}>
            <Select value={form.kind} onChange={set('kind')}>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </Select>
          </Field>
          <Field label="Date on the record" error={fieldError(save.error, 'date')}>
            <Input type="date" value={form.date} onChange={set('date')} />
          </Field>
        </div>
        <Field label="Provider" error={fieldError(save.error, 'provider')}>
          <Input value={form.provider} onChange={set('provider')} placeholder="Hospital, clinic or lab" />
        </Field>
        <Field
          label={user.role === 'clinician' ? 'Reason for the change' : 'Note (optional)'}
          error={fieldError(save.error, 'reason')}
        >
          <Input value={form.reason} onChange={set('reason')} placeholder="Date taken from the letterhead" />
        </Field>
      </div>
    </Dialog>
  );
}

function CorrectText({
  record,
  open,
  onOpenChange,
}: {
  record: RecordDetail;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [text, setText] = useState(record.text);
  const [reason, setReason] = useState('');
  const save = useAction(
    () => api.post(`/records/${record.id}/text`, { text, reason, expected_version: record.version }),
    {
      success: 'Text corrected. The brief will need to be prepared again.',
      invalidate: [keys.record(record.id), keys.area(record.patient_id, 'brief')],
      onSuccess: () => onOpenChange(false),
      quietError: true,
    },
  );
  return (
    <Dialog
      wide
      open={open}
      onOpenChange={onOpenChange}
      title="Correct extracted text"
      description="Fix what the scanner misread. The original file is kept as it was."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => save.mutate()}
          >
            Save correction
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error ? <div className="form-error">{errorMessage(save.error)}</div> : null}
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ minHeight: 320, fontVariantNumeric: 'tabular-nums' }}
          aria-label="Record text"
        />
        <Field label="What did you correct?">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Haemoglobin value misread as 1.8"
          />
        </Field>
      </div>
    </Dialog>
  );
}

function RemoveRecord({
  record,
  pid,
  open,
  onOpenChange,
  onDone,
}: {
  record: RecordDetail;
  pid: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const remove = useAction(() => api.post(`/records/${record.id}/remove`, { reason }), {
    success: 'Record removed',
    invalidate: [keys.area(pid, 'records'), keys.area(pid, 'brief'), keys.area(pid, 'overview')],
    onSuccess: () => {
      onOpenChange(false);
      onDone();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Remove this record?"
      description="It disappears from the record list and future briefs. The removal is noted in the activity log."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Keep it</Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </>
      }
    >
      <Field label="Reason (optional)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Uploaded the wrong file" />
      </Field>
    </Dialog>
  );
}

export function RecordsMini({ pid, limit = 4 }: { pid: string; limit?: number }) {
  const user = useUser();
  const { data } = useRecords(pid);
  const rows = data?.records.slice(0, limit) ?? [];
  if (!rows.length) return <p className="small muted">No records yet.</p>;
  return (
    <ul className="list">
      {rows.map((r) => (
        <li key={r.id} className={cx('spread')} style={{ padding: '10px 0' }}>
          <Link to={recordPath(pid, r.id, user.role === 'clinician')} className="small strong truncate">
            {r.title}
          </Link>
          <span className="xs muted num">{r.date ? day(r.date) : r.kind}</span>
        </li>
      ))}
    </ul>
  );
}
