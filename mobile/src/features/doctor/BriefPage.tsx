import { useState } from 'react';
import { ATTRIBUTION, BRIEF_WORD, citationHref, emptySection } from '@web/features/shared/briefWords';
import { ago, day, plural } from '@web/lib/format';
import type { Brief, BriefFlag, BriefItem, BriefStatus, Citation } from '@web/lib/types';
import { api, fieldError, generalError } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useBrief } from '@/lib/queries';
import { Website } from '@/navigation/Website';
import { go } from '@/navigation/go';
import {
  Button,
  Check,
  Empty,
  ErrorState,
  FormError,
  Grow,
  Input,
  LinkText,
  List,
  Loading,
  Notice,
  Pattern,
  Row,
  Section,
  Stack,
  Tag,
  Text,
  space,
  type Fill,
} from '@/ui';

const TONE: Record<BriefStatus, 'solid' | 'clash' | 'quiet' | 'ink'> = {
  approved: 'solid',
  flagged: 'clash',
  outdated: 'quiet',
  pending: 'ink',
};

const FLAG_FILL: Record<BriefFlag['kind'], Fill> = {
  conflict: 'clash',
  missing: 'none',
  unverified: 'wait',
  extraction: 'stale',
};

const QUOTED = ['reason', 'questions'];
const ATTRIBUTED = ['medications', 'allergies'];
const QUOTES_SHOWN = 6;

export function BriefPage({ pid }: { pid: string }) {
  const { data, isPending, error, refetch } = useBrief(pid);
  const prepare = useAction(() => api.post<Brief>(`/patients/${pid}/brief`, {}), {
    success: 'Brief prepared from the latest information',
    stale: [keys.area(pid, 'brief'), keys.area(pid, 'overview'), keys.today],
  });
  if (isPending) return <Loading />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const { brief, source_revision } = data;
  if (!brief)
    return (
      <Empty
        title="No brief yet"
        action={<Button kind="main" title="Prepare brief" busy={prepare.isPending} onPress={() => prepare.mutate()} />}
      >
        Prepare one once the patient has shared visit details or records. Every line links back to where it came from.
      </Empty>
    );
  const stale = brief.status === 'outdated' || brief.source_revision !== source_revision;
  return (
    <>
      <Stack>
        <Tag tone={TONE[brief.status]} label={BRIEF_WORD[brief.status]} />
        <Text v="small" tone="mute">
          Version {brief.version}, prepared {ago(brief.created_at)} by {brief.created_by.name} from{' '}
          {plural(brief.sources.length, 'source')}
        </Text>
        {stale ? (
          <Notice title="This brief is out of date" fill="stale">
            {`${brief.outdated_reason ?? 'The record changed after it was prepared.'} Prepare a new one before reviewing.`}
          </Notice>
        ) : null}
        <Button
          small
          kind={stale ? 'main' : 'plain'}
          title={stale ? 'Prepare a new brief' : 'Prepare again'}
          busy={prepare.isPending}
          onPress={() => prepare.mutate()}
          style={{ alignSelf: 'flex-start' }}
        />
      </Stack>
      <Review key={brief.id} brief={brief} pid={pid} open={!stale && brief.status !== 'approved'} />
    </>
  );
}

/** The brief itself. While it is `open` each conflict has to be confirmed before the doctor can approve. */
function Review({ brief, pid, open }: { brief: Brief; pid: string; open: boolean }) {
  const [confirmed, setConfirmed] = useState<string[]>(brief.reviews.at(-1)?.confirmed_flags ?? []);
  const toggle = (id: string) => setConfirmed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const left = brief.flags.filter((f) => f.kind === 'conflict' && !confirmed.includes(f.id)).length;
  return (
    <>
      {brief.flags.length ? (
        <Section title={`To check · ${brief.flags.length}`}>
          <List items={brief.flags} keyOf={(f) => f.id}>
            {(f) => (
              <Flag
                flag={f}
                pid={pid}
                confirmed={confirmed.includes(f.id)}
                onConfirm={open && f.kind === 'conflict' ? () => toggle(f.id) : undefined}
              />
            )}
          </List>
        </Section>
      ) : null}
      {brief.sections.map((section) => (
        <Section key={section.key} title={section.label}>
          {section.items.length ? (
            section.items.map((item, i) => <Item key={i} item={item} section={section.key} pid={pid} />)
          ) : (
            <Text tone="mute">{emptySection(section.key)}</Text>
          )}
        </Section>
      ))}
      <Text v="small" tone="mute">
        Included {brief.coverage.records_included} of {plural(brief.coverage.records_available, 'record')}. Every line
        is quoted from its source. The brief contains no automated diagnosis or summary.
      </Text>
      {brief.reviews.length ? (
        <Section title="Review history">
          {brief.reviews.map((r) => (
            <Text key={r.at} v="small">
              <Text strong>{BRIEF_WORD[r.outcome]}</Text> by {r.reviewer.name}, {ago(r.at)}
              {r.note ? <Text tone="mute">. {r.note}</Text> : null}
            </Text>
          ))}
        </Section>
      ) : null}
      {open ? <Decision brief={brief} pid={pid} confirmed={confirmed} left={left} /> : null}
      {brief.status === 'approved' ? (
        <Website title="Write instructions on the website" path={`/patients/${pid}/care-plan?compose=1`} />
      ) : null}
    </>
  );
}

function Flag({
  flag,
  pid,
  confirmed,
  onConfirm,
}: {
  flag: BriefFlag;
  pid: string;
  confirmed: boolean;
  onConfirm?: () => void;
}) {
  return (
    <Row top gap="md" style={{ paddingVertical: space.md }}>
      <Pattern fill={FLAG_FILL[flag.kind]} style={{ marginTop: 3 }} />
      <Grow style={{ gap: space.sm }}>
        <Text strong tone={flag.kind === 'conflict' ? 'clash' : 'ink'}>
          {flag.title}
        </Text>
        <Text v="small" tone="mute">
          {flag.detail}
        </Text>
        {flag.citations.slice(0, QUOTES_SHOWN).map((c, i) => (
          <Quote key={`${c.source_id}-${i}`} citation={c} pid={pid} />
        ))}
        {onConfirm ? <Check label="Confirmed with the patient" checked={confirmed} onChange={onConfirm} /> : null}
      </Grow>
    </Row>
  );
}

function Quote({ citation: c, pid }: { citation: Citation; pid: string }) {
  return (
    <Stack gap="xs">
      {c.quote ? <Text v="small">“{c.quote}”</Text> : null}
      <Source citation={c} pid={pid} />
    </Stack>
  );
}

function Source({ citation: c, pid }: { citation: Citation; pid: string }) {
  const { role } = useUser();
  const title = c.source_type === 'record' && c.page ? `${c.title}, page ${c.page}` : c.title;
  return <LinkText title={title} onPress={() => go(citationHref(c, pid, role))} />;
}

function Item({ item, section, pid }: { item: BriefItem; section: string; pid: string }) {
  const about = [item.record_kind, item.record_date ? day(item.record_date) : ''].filter(Boolean).join(' · ');
  return (
    <Stack gap="xs">
      {section === 'records' && about ? (
        <Text v="small" tone="mute">
          {about}
        </Text>
      ) : null}
      <Text selectable>{QUOTED.includes(section) ? `“${item.text}”` : item.text}</Text>
      {ATTRIBUTED.includes(section) ? (
        <Text v="small" tone="mute">
          {ATTRIBUTION[item.attribution]}
        </Text>
      ) : null}
      {item.citations[0] ? <Source citation={item.citations[0]} pid={pid} /> : null}
    </Stack>
  );
}

function Decision({ brief, pid, confirmed, left }: { brief: Brief; pid: string; confirmed: string[]; left: number }) {
  const [note, setNote] = useState('');
  const [ask, setAsk] = useState('');
  const review = useAction(
    (outcome: 'approved' | 'flagged') =>
      api.post<{ conversation_id: string | null }>(`/briefs/${brief.id}/review`, {
        outcome,
        note,
        source_revision: brief.source_revision,
        confirmed_flags: confirmed,
        ask_patient: ask,
      }),
    {
      success: (_, outcome) => (outcome === 'approved' ? 'Brief approved' : 'Brief flagged'),
      stale: [keys.area(pid, 'brief'), keys.area(pid, 'overview'), keys.today, keys.patients, ['inbox']],
      onSuccess: (r) => {
        setNote('');
        setAsk('');
        if (r.conversation_id) go(`/messages/${r.conversation_id}`);
      },
      quietError: true,
    },
  );
  const deciding = review.isPending ? review.variables : undefined;
  return (
    <Section title="Your review">
      <FormError message={generalError(review.error)} />
      <Input
        label="Review note"
        hint="Saved with the brief. Not shared with the patient."
        lines={3}
        value={note}
        onChangeText={setNote}
        error={fieldError(review.error, 'note')}
      />
      <Input
        label="Ask the patient (optional)"
        hint="Sent as a message when you flag the brief."
        lines={3}
        value={ask}
        onChangeText={setAsk}
        error={fieldError(review.error, 'ask_patient')}
      />
      {left ? (
        <Text v="small" tone="clash">
          Confirm {plural(left, 'conflict')} above to approve.
        </Text>
      ) : null}
      <Row wrap>
        <Button
          kind="main"
          title="Approve brief"
          busy={deciding === 'approved'}
          disabled={review.isPending || left > 0}
          onPress={() => review.mutate('approved')}
        />
        <Button
          title={ask.trim() ? 'Flag and ask' : 'Flag'}
          busy={deciding === 'flagged'}
          disabled={review.isPending}
          onPress={() => review.mutate('flagged')}
        />
      </Row>
    </Section>
  );
}
