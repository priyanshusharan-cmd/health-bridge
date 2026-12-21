import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, ErrorState, Notice, Segmented, Skeleton } from '../../components/ui';
import { API } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { ago, bytes, day } from '../../lib/format';
import { useRecord } from '../../lib/queries';
import type { RecordDetail } from '../../lib/types';
import { EditDetails, CorrectText, RemoveRecord } from './RecordDialogs';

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

  const Title = user.role === 'patient' ? 'h1' : 'h2'; // a doctor reads it inside the patient's page, which has its own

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
          <Title className="display" style={{ fontSize: '2rem', marginTop: 10 }}>
            {data.title}
          </Title>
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
