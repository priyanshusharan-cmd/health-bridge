import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { highlight } from '@web/features/shared/highlight';
import { ago, bytes, day } from '@web/lib/format';
import type { RecordDetail } from '@web/lib/types';
import { errorMessage } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { openDocument } from '@/lib/files';
import { useRecord } from '@/lib/queries';
import { Button, ErrorState, Loading, Notice, Row, Screen, Section, Stack, Text, toast, useColors } from '@/ui';
import { CorrectSheet, RemoveSheet } from './RecordSheets';

/** One document: its text, its original, and where both came from. `quote` marks a passage a brief refers to. */
export function RecordPage({ id, quote }: { id: string; quote?: string }) {
  const { data, isPending, error, refetch } = useRecord(id);
  const sub = data
    ? [data.kind, data.date ? day(data.date, { year: true }) : 'Date unknown', data.provider]
        .filter(Boolean)
        .join(' · ')
    : undefined;
  return (
    <Screen back title={data?.title ?? 'Record'} sub={sub}>
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <Contents record={data} quote={quote} /> : null}
    </Screen>
  );
}

function Contents({ record, quote }: { record: RecordDetail; quote?: string }) {
  const user = useUser();
  const [sheet, setSheet] = useState<'correct' | 'remove'>();
  const open = useMutation({
    mutationFn: () => openDocument(`/records/${record.id}/file`, record.filename),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const scanned = record.method === 'tesseract_ocr' || record.method === 'mixed_pdf';
  const by = record.uploaded_by.id === user.id ? 'you' : record.uploaded_by.name;
  return (
    <>
      {record.has_file ? (
        <Button
          kind="main"
          title="Open the original"
          busy={open.isPending}
          onPress={() => open.mutate()}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
      {record.warnings.length ? (
        <Notice title="Parts could not be read" fill="clash">
          {record.warnings.join(' ')}
        </Notice>
      ) : null}
      <Section title="Text">
        <Passage text={record.text} quote={quote} />
        {record.truncated ? (
          <Text v="small" tone="mute">
            Only the first part is stored as text. The original file is complete.
          </Text>
        ) : null}
      </Section>
      <Section title="About this record">
        <Text v="small" tone="mute">
          Added {ago(record.created_at)} by {by} · {bytes(record.size)}
        </Text>
        <Text v="small" tone="mute">
          {scanned
            ? 'The text was read from a scan. Check numbers against the original.'
            : 'The text was taken directly from the file.'}
          {record.text_corrected ? ' A doctor has corrected it.' : ''}
        </Text>
        {record.versions.map((v) => (
          <Text key={v.id} v="small" tone="mute">
            {v.author.name} changed {Object.keys(v.changes).join(', ')} {ago(v.created_at)}
            {v.reason ? `: ${v.reason}` : ''}
          </Text>
        ))}
        <Row wrap>
          <Button small title="Correct details" onPress={() => setSheet('correct')} />
          <Button small kind="danger" title="Remove" onPress={() => setSheet('remove')} />
        </Row>
      </Section>
      {sheet === 'correct' ? <CorrectSheet record={record} onClose={() => setSheet(undefined)} /> : null}
      {sheet === 'remove' ? <RemoveSheet record={record} onClose={() => setSheet(undefined)} /> : null}
    </>
  );
}

function Passage({ text, quote }: { text: string; quote?: string }) {
  const c = useColors();
  const found = highlight(text, quote ?? null);
  if (!found) return <Text selectable>{text}</Text>;
  return (
    <Stack>
      <Text v="small" tone="mute">
        The passage the brief refers to is marked.
      </Text>
      <Text selectable>
        {found.before}
        <Text style={{ backgroundColor: c.ink, color: c.onInk }}>{found.match}</Text>
        {found.after}
      </Text>
    </Stack>
  );
}
