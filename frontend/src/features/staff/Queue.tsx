import { useState, type ReactNode } from 'react';
import { Button, Check, Dialog, Field, FormError, Input, Tag, Textarea, cx } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { minutesSince, person, time } from '../../lib/format';
import { useAction } from '../../lib/queries';
import type { QueueCard, VisitStatus } from '../../lib/types';
import { useNow } from '../../lib/useNow';
import { QUEUE_WORD } from '../shared/progress';
import { MEASURED, readingsFrom, type Typed } from '../shared/triage';

const FILL: Record<VisitStatus, string> = {
  waiting: 'fill-wait',
  ready: 'fill-you',
  in_consult: 'fill-busy',
  completed: 'fill-done',
  left: 'fill-stale',
};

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
        className={FILL[card.status]}
        style={{ width: `${Math.max(6, Math.min(100, (minutes / 90) * 100))}%` }}
        aria-hidden="true"
      />
      <span className="xs num">
        {QUEUE_WORD[card.status]} · {label}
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
  useNow(30_000); // redraws the waiting times
  if (!cards.length)
    return (
      <p className="muted" style={{ padding: '14px 0' }}>
        {empty}
      </p>
    );
  return <ul className="list">{cards.map(children)}</ul>;
}

export function TriageDialog({ card, onClose }: { card: QueueCard; onClose: () => void }) {
  const [typed, setTyped] = useState<Typed>({});
  const readings = readingsFrom(typed);
  const [note, setNote] = useState(card.triage?.note ?? '');
  const [urgent, setUrgent] = useState(card.urgent);
  const save = useAction(() => api.post(`/encounters/${card.id}/triage`, { readings, note, urgent }), {
    success: `${card.patient.name} is ready for ${card.clinician.name}`,
    invalidate: [['queue']],
    onSuccess: onClose,
    quietError: true,
  });
  const any = readings.length > 0 || !!note.trim();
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
            value={typed.systolic ?? ''}
            onChange={(e) => setTyped((t) => ({ ...t, systolic: e.target.value.replace(/\D/g, '') }))}
            autoFocus
          />
          <span className="muted">/</span>
          <Input
            inputMode="numeric"
            aria-label="Diastolic"
            placeholder="80"
            value={typed.diastolic ?? ''}
            onChange={(e) => setTyped((t) => ({ ...t, diastolic: e.target.value.replace(/\D/g, '') }))}
          />
          <span className="small muted">mmHg</span>
        </div>
        <div className="form-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
          {MEASURED.map((r) => (
            <Field key={r.type} label={`${r.label} (${r.unit})`}>
              <Input
                type="number"
                inputMode="decimal"
                step={r.step}
                value={typed[r.type] ?? ''}
                onChange={(e) => setTyped((t) => ({ ...t, [r.type]: e.target.value }))}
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
