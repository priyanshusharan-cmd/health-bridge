import { useQueryClient } from '@tanstack/react-query';
import { FileText, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button, Dialog } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { bytes } from '../../lib/format';
import { keys, useAction } from '../../lib/queries';
import type { UploadJob } from '../../lib/types';

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain';

export function UploadList({ pid, jobs }: { pid: string; jobs: UploadJob[] }) {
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
