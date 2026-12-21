import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Check, Dialog, Field, Input, Select } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { keys, useAction, useAvailability } from '../../lib/queries';
import type { Availability } from '../../lib/types';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function AvailabilityDialog({ current, onClose }: { current: Availability; onClose: () => void }) {
  const availability = useAvailability();
  const user = useUser();
  const [form, setForm] = useState<Availability>(availability.data ?? current);
  const save = useAction(() => api.put('/me/availability', form), {
    success: 'Opening hours saved',
    invalidate: [keys.availability, ['schedule'], ['slots']],
    onSuccess: onClose,
    quietError: true,
  });
  const update = (i: number, patch: Partial<Availability['windows'][number]>) =>
    setForm((f) => ({ ...f, windows: f.windows.map((w, j) => (j === i ? { ...w, ...patch } : w)) }));
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title="Opening hours"
      description="Patients on your care list book from slots inside these hours."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save hours
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {save.error ? <div className="form-error">{errorMessage(save.error)}</div> : null}
        <div className="form-row">
          <Field label="Visit length">
            <Select
              value={form.slot_minutes}
              onChange={(e) => setForm((f) => ({ ...f, slot_minutes: Number(e.target.value) }))}
            >
              {[10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time zone">
            <Input value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} />
          </Field>
        </div>
        <Field label="Where in-person visits happen">
          <Input
            value={form.location}
            onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            placeholder={user.organization?.name ? `${user.organization.name} · Room 2` : 'Clinic name and room'}
          />
        </Field>
        <div className="cluster">
          <Check
            label="In-person visits"
            checked={form.in_person}
            onChange={(e) => setForm((f) => ({ ...f, in_person: e.target.checked }))}
          />
          <Check
            label="Video visits"
            checked={form.video}
            onChange={(e) => setForm((f) => ({ ...f, video: e.target.checked }))}
          />
        </div>
        <div className="field">
          <span className="label">Weekly hours</span>
          {form.windows.map((w, i) => (
            <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
              <Select
                value={w.weekday}
                onChange={(e) => update(i, { weekday: Number(e.target.value) })}
                aria-label="Day"
                style={{ maxWidth: 170 }}
              >
                {WEEKDAYS.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </Select>
              <Input
                type="time"
                value={w.start}
                onChange={(e) => update(i, { start: e.target.value })}
                aria-label="From"
                style={{ maxWidth: 130 }}
              />
              <span className="muted">to</span>
              <Input
                type="time"
                value={w.end}
                onChange={(e) => update(i, { end: e.target.value })}
                aria-label="Until"
                style={{ maxWidth: 130 }}
              />
              <Button
                variant="icon"
                aria-label="Remove these hours"
                onClick={() => setForm((f) => ({ ...f, windows: f.windows.filter((_, j) => j !== i) }))}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          ))}
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setForm((f) => ({ ...f, windows: [...f.windows, { weekday: 0, start: '09:30', end: '13:30' }] }))
              }
            >
              <Plus size={14} /> Add hours
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
