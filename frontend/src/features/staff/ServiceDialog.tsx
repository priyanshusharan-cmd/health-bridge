import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Button, Check, Dialog, Field, FormError, Input, Select } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { toPaise } from '../../lib/format';
import { useAction, useDoctors } from '../../lib/queries';
import type { Service } from '../../lib/types';

type Row = { name: string; unit: string; low: string; high: string; femaleLow: string; femaleHigh: string };

export const CATEGORY: Record<Service['category'], string> = {
  consultation: 'Consultations',
  lab: 'Laboratory tests',
  procedure: 'Procedures',
  other: 'Other',
};

export function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const doctors = useDoctors();
  const [form, setForm] = useState({
    name: service?.name ?? '',
    code: service?.code ?? '',
    category: service?.category ?? ('procedure' as Service['category']),
    price: service ? String(service.price / 100) : '',
    clinician_id: service?.clinician_id ?? '',
    active: service?.active ?? true,
  });
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
  const [rows, setRows] = useState<Row[]>(
    (service?.analytes ?? []).map((a) => ({
      name: a.name,
      unit: a.unit,
      low: text(a.low),
      high: text(a.high),
      femaleLow: text(a.female?.[0]),
      femaleHigh: text(a.female?.[1]),
    })),
  );
  const price = toPaise(form.price);
  const number = (s: string) => (s.trim() === '' ? null : Number(s));
  const save = useAction(
    () => {
      const analytes =
        form.category === 'lab'
          ? rows
              .filter((r) => r.name.trim())
              .map((r) => ({
                name: r.name.trim(),
                unit: r.unit,
                low: number(r.low),
                high: number(r.high),
                female: r.femaleLow && r.femaleHigh ? [Number(r.femaleLow), Number(r.femaleHigh)] : null,
              }))
          : [];
      const body = {
        ...form,
        price,
        analytes,
        clinician_id: form.category === 'consultation' && form.clinician_id ? form.clinician_id : null,
      };
      return service ? api.put(`/services/${service.id}`, body) : api.post('/services', body);
    },
    { success: 'Price list updated', invalidate: [['services']], onSuccess: onClose, quietError: true },
  );
  const row = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={service ? service.name : 'Add service'}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={price === null || form.name.trim().length < 2 || form.code.trim().length < 2}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        <div className="form-row">
          <Field label="Name">
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              autoFocus={!service}
            />
          </Field>
          <Field label="Code">
            <Input
              value={form.code}
              onChange={(e) =>
                setForm((f) => ({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') }))
              }
              placeholder="PROC-ECG"
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Kind">
            <Select
              value={form.category}
              disabled={!!service}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as Service['category'] }))}
            >
              <option value="consultation">Consultation</option>
              <option value="lab">Laboratory test</option>
              <option value="procedure">Procedure</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Price (₹)" error={form.price && price === null ? 'Enter an amount, like 500.' : undefined}>
            <Input
              inputMode="decimal"
              value={form.price}
              onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
            />
          </Field>
        </div>
        {form.category === 'consultation' ? (
          <Field label="Fee for" hint="A fee set for one doctor replaces the standard fee.">
            <Select
              value={form.clinician_id}
              onChange={(e) => setForm((f) => ({ ...f, clinician_id: e.target.value }))}
            >
              <option value="">Every doctor (standard fee)</option>
              {(doctors.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {form.category === 'lab' ? (
          <div className="field">
            <span className="label">Measurements and reference intervals</span>
            <span className="field-hint">
              Use your own laboratory’s intervals. Results outside them are marked high or low.
            </span>
            <div className="analytes">
              {rows.map((r, i) => (
                <div key={i} className="analyte">
                  <Input
                    aria-label="Measurement"
                    placeholder="Haemoglobin"
                    value={r.name}
                    onChange={(e) => row(i, { name: e.target.value })}
                  />
                  <Input
                    aria-label="Unit"
                    placeholder="g/dL"
                    value={r.unit}
                    onChange={(e) => row(i, { unit: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Lowest normal"
                    placeholder="Low"
                    value={r.low}
                    onChange={(e) => row(i, { low: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Highest normal"
                    placeholder="High"
                    value={r.high}
                    onChange={(e) => row(i, { high: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Lowest normal for women"
                    placeholder="Low, women"
                    value={r.femaleLow}
                    onChange={(e) => row(i, { femaleLow: e.target.value })}
                  />
                  <Input
                    type="number"
                    step="any"
                    aria-label="Highest normal for women"
                    placeholder="High, women"
                    value={r.femaleHigh}
                    onChange={(e) => row(i, { femaleHigh: e.target.value })}
                  />
                  <Button
                    variant="icon"
                    aria-label={`Remove ${r.name || 'measurement'}`}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    <X size={16} />
                  </Button>
                </div>
              ))}
            </div>
            <div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRows((rs) => [...rs, { name: '', unit: '', low: '', high: '', femaleLow: '', femaleHigh: '' }])
                }
              >
                <Plus size={14} /> Add measurement
              </Button>
            </div>
          </div>
        ) : null}
        {service ? (
          <Check
            label="Offered now"
            checked={form.active}
            onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
          />
        ) : null}
      </div>
    </Dialog>
  );
}
