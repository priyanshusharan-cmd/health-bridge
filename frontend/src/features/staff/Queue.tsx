import { useEffect, useState, type ReactNode } from 'react';
import { Button, Check, Dialog, Field, FormError, Input, Tag, Textarea, cx } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { minutesSince, person, time } from '../../lib/format';
import { useAction } from '../../lib/queries';
import type { QueueCard, VisitStatus } from '../../lib/types';

const STATE: Record<VisitStatus, { word: string; fill: string }> = {
  waiting: { word: 'Waiting for the nurse', fill: 'fill-wait' },
  ready: { word: 'Ready for the doctor', fill: 'fill-you' },
  in_consult: { word: 'With the doctor', fill: 'fill-busy' },
  completed: { word: 'Seen', fill: 'fill-done' },
  left: { word: 'Left before being seen', fill: 'fill-stale' },
};

function useMinute() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
}

/** Length is time: the block grows with the minutes someone has waited, up to 90. */
function WaitBlock({ card }: { card: QueueCard }) {
  const done = card.status === 'completed' || card.status === 'left';
  const minutes =
    done && card.completed_at
      ? Math.round((Date.parse(card.started_at ?? card.completed_at) - Date.parse(card.arrived_at)) / 60_000)
      : card.status === 'in_consult' && card.started_at
        ? minutesSince(card.started_at)
        : minutesSince(card.arrived_at);
  const label = done ? `waited ${minutes} min` : `${minutes} min`;
  return (
    <span className="wait">
      <i
        className={STATE[card.status].fill}
        style={{ width: `${Math.max(6, Math.min(100, (minutes / 90) * 100))}%` }}
        aria-hidden="true"
      />
      <span className="xs num">
        {STATE[card.status].word} · {label}
      </span>
    </span>
  );
}

export function QueueRow({
  card,
  showDoctor,
  action,
  onOpen,
}: {
  card: QueueCard;
  showDoctor?: boolean;
  action?: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <li className={cx('visit-row', (card.status === 'completed' || card.status === 'left') && 'visit-done')}>
      <span className="visit-token num" aria-label={`Token ${card.token}`}>
        {card.token}
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="cluster" style={{ gap: '2px 10px' }}>
          {onOpen ? (
            <button type="button" className="link-btn strong" onClick={onOpen}>
              {card.patient.name}
            </button>
          ) : (
            <span className="strong">{card.patient.name}</span>
          )}
          <span className="small muted">{person(card.patient)}</span>
          {card.urgent && card.status !== 'completed' ? <Tag tone="clash">Urgent</Tag> : null}
        </div>
        <div className="small muted truncate">
          {[card.complaint, showDoctor ? card.clinician.name : ''].filter(Boolean).join(' · ') || 'No reason given'}
        </div>
        <WaitBlock card={card} />
      </div>
      <div className="visit-action">{action}</div>
    </li>
  );
}

export function QueueList({
  cards,
  empty,
  children,
}: {
  cards: QueueCard[];
  empty: string;
  children: (card: QueueCard) => ReactNode;
}) {
  useMinute();
  if (!cards.length)
    return (
      <p className="muted" style={{ padding: '14px 0' }}>
        {empty}
      </p>
    );
  return <ul className="list">{cards.map(children)}</ul>;
}

const READINGS = [
  { type: 'temperature', label: 'Temperature', unit: '°C', step: '0.1' },
  { type: 'heart_rate', label: 'Pulse', unit: 'bpm', step: '1' },
  { type: 'spo2', label: 'Oxygen', unit: '%', step: '1' },
  { type: 'weight', label: 'Weight', unit: 'kg', step: '0.1' },
  { type: 'glucose', label: 'Blood sugar', unit: 'mg/dL', step: '1' },
] as const;

export function TriageDialog({ card, onClose }: { card: QueueCard; onClose: () => void }) {
  const [bp, setBp] = useState({ systolic: '', diastolic: '' });
  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState(card.triage?.note ?? '');
  const [urgent, setUrgent] = useState(card.urgent);
  const save = useAction(
    () => {
      const readings: object[] = READINGS.filter((r) => values[r.type]?.trim()).map((r) => ({
        type: r.type,
        value: Number(values[r.type]),
      }));
      if (bp.systolic || bp.diastolic)
        readings.unshift({ type: 'blood_pressure', systolic: Number(bp.systolic), diastolic: Number(bp.diastolic) });
      return api.post(`/encounters/${card.id}/triage`, { readings, note, urgent });
    },
    {
      success: `${card.patient.name} is ready for ${card.clinician.name}`,
      invalidate: [['queue']],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const any = bp.systolic || Object.values(values).some((v) => v.trim()) || note.trim();
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Token ${card.token}`}
      description={`${card.patient.name}, ${person(card.patient)}. ${card.complaint || 'No reason given'}.`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={save.isPending} disabled={!any} onClick={() => save.mutate()}>
            {card.status === 'waiting' ? 'Save and mark ready' : 'Add measurements'}
          </Button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          if (any) save.mutate();
        }}
      >
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        <div className="measure">
          <span className="label">Blood pressure</span>
          <Input
            inputMode="numeric"
            aria-label="Systolic"
            placeholder="120"
            value={bp.systolic}
            onChange={(e) => setBp((b) => ({ ...b, systolic: e.target.value.replace(/\D/g, '') }))}
            autoFocus
          />
          <span className="muted">/</span>
          <Input
            inputMode="numeric"
            aria-label="Diastolic"
            placeholder="80"
            value={bp.diastolic}
            onChange={(e) => setBp((b) => ({ ...b, diastolic: e.target.value.replace(/\D/g, '') }))}
          />
          <span className="small muted">mmHg</span>
        </div>
        <div className="form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
          {READINGS.map((r) => (
            <Field key={r.type} label={`${r.label} (${r.unit})`}>
              <Input
                type="number"
                inputMode="decimal"
                step={r.step}
                value={values[r.type] ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [r.type]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <Field label="Note for the doctor">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ minHeight: 64 }}
            placeholder="Limping; came with her son."
            maxLength={600}
          />
        </Field>
        <Check
          label="Urgent: move to the front of the queue"
          checked={urgent}
          onChange={(e) => setUrgent(e.target.checked)}
        />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function arrivedAt(card: QueueCard): string {
  return `Arrived ${time(card.arrived_at)}`;
}
