import { useState } from 'react';
import { toast } from 'sonner';
import { api, errorMessage } from '../lib/api';
import { Button } from './ui';

const KEEP_FOR = 60_000; // long enough for a slow device to start saving

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_FOR);
}

/** Saves a file from the API. A plain link would not carry the sign-in when the API has another address. */
export function DownloadButton({
  path,
  name,
  size,
  children,
}: {
  path: string;
  name: string;
  size?: 'sm';
  children: string;
}) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      save(await api.file(path), name);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size={size} busy={busy} onClick={() => void download()}>
      {children}
    </Button>
  );
}
