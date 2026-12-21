import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { recordPath } from '@web/features/shared/recordPath';
import { day } from '@web/lib/format';
import type { RecordSummary, UploadJob } from '@web/lib/types';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useRecords } from '@/lib/queries';
import { go } from '@/navigation/go';
import {
  Button,
  Empty,
  ErrorState,
  Frame,
  Grow,
  Input,
  LinkText,
  List,
  Loading,
  Picker,
  Row,
  Stack,
  Text,
  space,
  useColors,
} from '@/ui';
import { AddSheet } from './AddSheet';

const EVERY = 'all';
const SEARCH_FROM = 6; // a short list is quicker to read than to search

export function RecordsPage({ pid }: { pid: string }) {
  const mine = useUser().id === pid;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState(EVERY);
  const [adding, setAdding] = useState(false);
  const searching = !!q.trim() || kind !== EVERY;
  const { data, isPending, error, refetch } = useRecords(pid, q.trim(), kind === EVERY ? '' : kind);

  return (
    <Stack gap="xl">
      <Button kind="main" title="Add records" onPress={() => setAdding(true)} style={{ alignSelf: 'flex-start' }} />
      {data?.uploads.map((job) => (
        <Upload key={job.id} job={job} />
      ))}
      {data && (searching || data.records.length >= SEARCH_FROM) ? (
        <Stack gap="lg">
          <Input
            label="Search"
            value={q}
            onChangeText={setQ}
            placeholder="Haemoglobin, or a hospital"
            returnKeyType="search"
            autoCorrect={false}
          />
          <Picker
            label="Type"
            value={kind}
            onChange={setKind}
            options={[{ value: EVERY, label: 'All types' }, ...data.kinds.map((k) => ({ value: k, label: k }))]}
          />
        </Stack>
      ) : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !data.records.length ? (
        searching ? (
          <Text tone="mute">No records match. Try another word or type.</Text>
        ) : (
          <Empty title="No records yet">
            {mine
              ? 'Add lab reports, prescriptions, discharge summaries or a photo of a paper report. Your doctor sees them before your visit.'
              : 'Add reports, prescriptions or scans to this patient’s file.'}
          </Empty>
        )
      ) : null}
      {data?.records.length ? (
        <List items={data.records} keyOf={(r) => r.id}>
          {(r) => <RecordRow record={r} to={recordPath(pid, r.id, !mine)} />}
        </List>
      ) : null}
      {adding ? <AddSheet pid={pid} onClose={() => setAdding(false)} /> : null}
    </Stack>
  );
}

function RecordRow({ record, to }: { record: RecordSummary; to: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => go(to)}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row apart top>
        <Grow>
          <Text strong>{record.title}</Text>
          <Text v="small" tone="mute">
            {[record.kind, record.provider].filter(Boolean).join(' · ')}
          </Text>
        </Grow>
        <Text v="small" tone="mute">
          {record.date ? day(record.date) : 'No date'}
        </Text>
      </Row>
    </Pressable>
  );
}

function Upload({ job }: { job: UploadJob }) {
  const c = useColors();
  const failed = job.state === 'failed';
  const dismiss = useAction(() => api.post(`/upload-jobs/${job.id}/dismiss`), {
    stale: [keys.area(job.patient_id, 'records')],
  });
  return (
    <Frame tone={failed ? 'clash' : 'quiet'} accessibilityLiveRegion="polite">
      <Row apart>
        <Text strong style={{ flex: 1 }} numberOfLines={1}>
          {job.filename}
        </Text>
        {failed ? <LinkText title="Dismiss" onPress={() => dismiss.mutate()} /> : null}
      </Row>
      {failed ? (
        <Text v="small">{job.error}</Text>
      ) : (
        <>
          <Text v="small" tone="mute">
            {job.state === 'queued' ? 'Waiting to be read' : 'Reading the document'}
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: job.progress }}
            style={{ height: 4, backgroundColor: c.band }}
          >
            <View style={{ height: 4, width: `${Math.max(6, job.progress)}%`, backgroundColor: c.ink }} />
          </View>
        </>
      )}
    </Frame>
  );
}
