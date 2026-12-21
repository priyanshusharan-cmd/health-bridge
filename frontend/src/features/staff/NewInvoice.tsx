import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Dialog, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { rupees } from '../../lib/format';
import { keys, useAction, useServices } from '../../lib/queries';
import type { Invoice } from '../../lib/types';

export function NewInvoice({ pid, onClose }: { pid: string; onClose: () => void }) {
  const services = useServices();
  const navigate = useNavigate();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const options = (services.data ?? []).filter((s) => s.category !== 'lab' && s.active);
  const chosen = options.filter((s) => counts[s.id]);
  const save = useAction(
    () =>
      api.post<Invoice>('/invoices', {
        patient_id: pid,
        items: chosen.map((s) => ({ service_id: s.id, quantity: counts[s.id] })),
      }),
    {
      success: (i) => `${i.number} created`,
      invalidate: [keys.patient(pid), ['invoices']],
      onSuccess: (i) => navigate(`/billing/${i.id}`),
    },
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="New invoice"
      description="Tests are billed when a doctor orders them."
      footer={
        <>
          <b className="num" style={{ marginRight: 'auto', alignSelf: 'center' }}>
            {rupees(chosen.reduce((n, s) => n + s.price * counts[s.id], 0))}
          </b>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={!chosen.length} busy={save.isPending} onClick={() => save.mutate()}>
            Create
          </Button>
        </>
      }
    >
      <ul className="list">
        {options.map((s) => (
          <li key={s.id} className="spread" style={{ padding: '8px 0' }}>
            <label htmlFor={`q-${s.id}`}>
              {s.name} <span className="muted num">{rupees(s.price)}</span>
            </label>
            <Input
              id={`q-${s.id}`}
              type="number"
              min={0}
              max={50}
              value={counts[s.id] ?? 0}
              onChange={(e) =>
                setCounts((c) => ({ ...c, [s.id]: Math.max(0, Math.min(50, Number(e.target.value) || 0)) }))
              }
              style={{ width: 80 }}
            />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
