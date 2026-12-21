import { recordPath } from '@web/features/shared/recordPath';
import { kindLabel, readingText } from '@web/features/shared/vitals';
import { ORDER_WORD } from '@web/features/shared/words';
import { TIMING, day, time } from '@web/lib/format';
import type { Encounter } from '@web/lib/types';
import { DoseStrip } from '@/features/health/DoseStrip';
import { useUser } from '@/lib/auth';
import { useEncounter } from '@/lib/queries';
import { go } from '@/navigation/go';
import { ErrorState, Grow, LinkText, List, Loading, Notice, Row, Screen, Stack, Text, space } from '@/ui';
import { Letterhead, Part } from './Paper';

/** A finished visit: what was found, what to take, what comes next. */
export function VisitPage({ id }: { id: string }) {
  const { data, isPending, error, refetch } = useEncounter(id);
  return (
    <Screen
      back
      title="Visit summary"
      sub={data ? `${day(data.day, { year: true, weekday: true })} · Token ${data.token}` : undefined}
    >
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <Summary visit={data} /> : null}
    </Screen>
  );
}

function Summary({ visit }: { visit: Encounter }) {
  const clinician = useUser().role === 'clinician';
  const { note } = visit;
  return (
    <Stack gap="xl">
      <Letterhead clinic={visit.clinic} patient={visit.patient} />
      {visit.signed_by ? null : <Notice title="Not signed yet">The doctor can still change this summary.</Notice>}
      <Part label="Diagnosis">
        {note.diagnoses.map((d) => `${d.text}${d.provisional ? ' (provisional)' : ''}`).join('\n')}
      </Part>
      <Part label="Came in with">{note.complaint || visit.complaint}</Part>
      {clinician ? (
        <>
          <Part label="History">{note.history}</Part>
          <Part label="Examination">{note.examination}</Part>
        </>
      ) : null}
      <Part label="Measured">
        {visit.vitals.map((v) => `${kindLabel(v.type)} ${readingText(v)} ${v.unit}`).join('\n')}
      </Part>
      {clinician ? (
        <>
          <Part label="Assessment">{note.assessment}</Part>
          <Part label="Plan">{note.plan}</Part>
        </>
      ) : null}
      {note.prescription.length ? (
        <Part label="Prescription">
          <List items={note.prescription} keyOf={(m) => m.name}>
            {(m) => (
              <Row apart top style={{ paddingVertical: space.md }}>
                <Grow>
                  <Text strong>
                    {m.name} <Text tone="mute">{m.dose}</Text>
                  </Text>
                  <Text v="small" tone="mute">
                    {[TIMING[m.timing], m.days ? `${m.days} days` : '', m.notes].filter(Boolean).join(' · ')}
                  </Text>
                </Grow>
                <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
              </Row>
            )}
          </List>
        </Part>
      ) : null}
      {visit.orders.length ? (
        <Part label="Tests">
          <List items={visit.orders} keyOf={(o) => o.id}>
            {(o) => (
              <Row apart style={{ paddingVertical: space.md }}>
                <Text strong style={{ flex: 1 }}>
                  {o.name}
                </Text>
                {o.record_id ? (
                  <LinkText
                    title="Open the report"
                    onPress={() => go(recordPath(visit.patient_id, o.record_id!, clinician))}
                  />
                ) : (
                  <Text v="small" tone="mute">
                    {ORDER_WORD[o.status]}
                  </Text>
                )}
              </Row>
            )}
          </List>
        </Part>
      ) : null}
      <Part label="Advice">{note.advice}</Part>
      <Part label="Come back on">{note.follow_up_on ? day(note.follow_up_on, { year: true, weekday: true }) : ''}</Part>
      {visit.addenda.map((a) => (
        <Part key={a.at} label={`Added ${day(a.at)}`}>
          {`${a.text}\n${a.by.name}`}
        </Part>
      ))}
      {visit.signed_by && visit.signed_at ? (
        <Text v="small" tone="mute">
          Signed electronically by {visit.signed_by.name}, {day(visit.signed_at, { year: true })},{' '}
          {time(visit.signed_at)}
        </Text>
      ) : null}
    </Stack>
  );
}
