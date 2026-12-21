import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Empty, ErrorState, Input, Select, Skeleton, Tag, cx } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { ago, day } from '../../lib/format';
import { useRecords } from '../../lib/queries';
import { recordPath } from './recordPath';
import { UploadList, UploadDialog } from './Upload';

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
