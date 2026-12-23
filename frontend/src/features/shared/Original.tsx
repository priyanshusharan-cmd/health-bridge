import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ErrorState, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import type { RecordDetail } from '../../lib/types';

/** The scan or PDF as it was uploaded. */
export function Original({ record }: { record: RecordDetail }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['record-file', record.id],
    queryFn: ({ signal }) => api.file(`/records/${record.id}/file`, signal),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (error) return <ErrorState error={error} retry={refetch} />;
  if (!data) return <Skeleton lines={10} />;
  return <FileView file={data} title={record.title} />;
}

function FileView({ file, title }: { file: Blob; title: string }) {
  const show = useCallback(
    (element: HTMLIFrameElement | HTMLImageElement | null) => {
      if (!element) return;
      const url = URL.createObjectURL(file);
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );
  return file.type === 'application/pdf' ? (
    <iframe className="doc-frame" ref={show} title={`Original of ${title}`} />
  ) : (
    <img className="doc-image" ref={show} alt={`Scan of ${title}`} />
  );
}
