import { useMemo, useState } from 'react';
import { Button, Dialog, Field, FormError, Input, Segmented, Select, Skeleton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { time, when } from '../../lib/format';
import { keys, useAction, useDoctors, useSlots } from '../../lib/queries';
import type { VisitMode } from '../../lib/types';

/** Used by patients for themselves and by the front desk for anyone registered. */
export function BookingDialog({ pid, who, onClose }: { pid: string; who?: string; onClose: () => void }) {
  const doctors = useDoctors();
  const [picked, setPicked] = useState<string | null>(null);
  const doctorId = picked ?? doctors.data?.[0]?.id;
  const slots = useSlots(doctorId);
  const [slot, setSlot] = useState<string | null>(null);
  const [mode, setMode] = useState<VisitMode | null>(null);
  const [reason, setReason] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const byDay = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const s of slots.data?.slots ?? []) {
      const k = new Date(s).toDateString();
      out.set(k, [...(out.get(k) ?? []), s]);
    }
    return out;
  }, [slots.data]);
  const days = [...byDay.keys()];
  const chosenDay = date && byDay.has(date) ? date : days[0];
  const modes = (slots.data?.modes ?? []) as VisitMode[];
  const chosenMode = mode && modes.includes(mode) ? mode : modes[0];
  const book = useAction(
    () =>
      api.post(`/patients/${pid}/appointments`, { clinician_id: doctorId, starts_at: slot, mode: chosenMode, reason }),
    {
      success: () => `Booked for ${when(slot!)}`,
      invalidate: [keys.patient(pid), ['slots'], ['desk'], ['queue'], ['schedule']],
      onSuccess: onClose,
      quietError: true,
    },
  );
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={who ? `Book for ${who}` : 'Book a visit'}
      footer={
        <>
          <span className="small muted" style={{ marginRight: 'auto', alignSelf: 'center' }}>
            {slot
              ? `${when(slot)}, ${chosenMode === 'video' ? 'video call' : slots.data?.location || 'at the clinic'}`
              : 'Choose a time'}
          </span>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={book.isPending} disabled={!slot} onClick={() => book.mutate()}>
            Book visit
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={book.error ? errorMessage(book.error) : undefined} />
        {doctors.data && !doctors.data.length ? (
          <p className="muted">You are not registered at a clinic yet. Ask your clinic for an invitation link.</p>
        ) : null}
        <Field label="Doctor">
          <Select
            value={doctorId ?? ''}
            onChange={(e) => {
              setPicked(e.target.value);
              setSlot(null);
              setDate(null);
            }}
          >
            {(doctors.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.specialty ? `, ${d.specialty}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        {slots.isFetching && !slots.data ? <Skeleton lines={3} height={30} /> : null}
        {slots.data && !days.length ? (
          <p className="muted">No open times in the next three weeks. Try another doctor.</p>
        ) : null}
        {days.length ? (
          <>
            <div className="day-tabs" role="group" aria-label="Day">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="day-tab"
                  aria-pressed={d === chosenDay}
                  onClick={() => {
                    setDate(d);
                    setSlot(null);
                  }}
                >
                  <span className="xs">{new Date(d).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <b>{new Date(d).getDate()}</b>
                  <span className="xs">{new Date(d).toLocaleDateString(undefined, { month: 'short' })}</span>
                </button>
              ))}
            </div>
            <div className="slot-grid" role="group" aria-label="Time">
              {(byDay.get(chosenDay!) ?? []).map((s) => (
                <button key={s} type="button" className="slot-btn" aria-pressed={s === slot} onClick={() => setSlot(s)}>
                  {time(s)}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {modes.length > 1 ? (
          <Segmented
            label="Kind of visit"
            value={chosenMode!}
            onChange={setMode}
            options={[
              { value: 'in_person', label: 'At the clinic' },
              { value: 'video', label: 'Video call' },
            ]}
          />
        ) : null}
        <Field label="Reason (optional)">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Follow-up after blood test"
            maxLength={300}
          />
        </Field>
      </div>
    </Dialog>
  );
}
