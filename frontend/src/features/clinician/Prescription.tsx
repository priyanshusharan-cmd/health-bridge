import { Plus, X } from 'lucide-react';
import { Button, Check, Input, Select } from '../../components/ui';
import { TIMING } from '../../lib/format';
import type { RxItem } from '../../lib/types';
import { DoseStrip } from '../shared/Medications';

const BLANK: RxItem = {
  name: '',
  dose: '',
  schedule: [1, 0, 1],
  timing: 'after_food',
  as_needed: false,
  days: 5,
  notes: '',
};

export function Prescription({ items, onChange }: { items: RxItem[]; onChange: (items: RxItem[]) => void }) {
  const patch = (i: number, p: Partial<RxItem>) => onChange(items.map((m, j) => (j === i ? { ...m, ...p } : m)));
  return (
    <div className="field">
      <span className="label">Prescription</span>
      {items.map((m, i) => (
        <fieldset key={i} className="rx">
          <legend className="visually-hidden">Medicine {i + 1}</legend>
          <Input
            aria-label="Medicine"
            value={m.name}
            onChange={(e) => patch(i, { name: e.target.value })}
            placeholder="Medicine"
            className="rx-name"
            autoFocus={!m.name}
          />
          <Input
            aria-label="Strength"
            value={m.dose}
            onChange={(e) => patch(i, { dose: e.target.value })}
            placeholder="500 mg"
            className="rx-dose"
          />
          <Button
            variant="icon"
            className="rx-x"
            aria-label={`Remove ${m.name || 'medicine'}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <X size={16} />
          </Button>
          <div className="rx-when">
            {(['Morning', 'Noon', 'Night'] as const).map((slot, n) => (
              <Select
                key={slot}
                aria-label={slot}
                value={m.schedule[n]}
                onChange={(e) =>
                  patch(i, {
                    schedule: m.schedule.map((v, k) => (k === n ? Number(e.target.value) : v)) as RxItem['schedule'],
                  })
                }
              >
                {[0, 1, 2, 3].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            ))}
            <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
          </div>
          <Select
            aria-label="With food"
            value={m.timing}
            onChange={(e) => patch(i, { timing: e.target.value as RxItem['timing'] })}
          >
            {(['after_food', 'before_food', 'with_food', 'any'] as const).map((t) => (
              <option key={t} value={t}>
                {TIMING[t] || 'any time'}
              </option>
            ))}
          </Select>
          <span className="cluster" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <Input
              type="number"
              min={1}
              max={365}
              aria-label="Days"
              value={m.days ?? ''}
              onChange={(e) =>
                patch(i, { days: e.target.value ? Math.min(365, Math.max(1, Number(e.target.value))) : null })
              }
              style={{ width: 76 }}
            />
            <span className="small">days</span>
          </span>
          <Check
            label="when needed"
            checked={m.as_needed}
            onChange={(e) => patch(i, { as_needed: e.target.checked })}
          />
        </fieldset>
      ))}
      <div>
        <Button size="sm" variant="ghost" onClick={() => onChange([...items, BLANK])}>
          <Plus size={14} /> Add medicine
        </Button>
      </div>
    </div>
  );
}
