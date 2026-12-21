import { useState } from 'react';
import { Button, Check, Dialog, Field, FormError, Input } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { rupees } from '../../lib/format';
import { useAction, useServices } from '../../lib/queries';
import type { Encounter } from '../../lib/types';

export function OrderTests({ visit }: { visit: Encounter }) {
  const [open, setOpen] = useState(false);
  const services = useServices();
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [urgent, setUrgent] = useState(false);
  const active = visit.orders.filter((o) => o.status !== 'cancelled').map((o) => o.name);
  const tests = (services.data ?? []).filter((s) => s.category === 'lab' && s.active);
  const total = tests.filter((t) => picked.includes(t.id)).reduce((n, t) => n + t.price, 0);
  const order = useAction(() => api.post(`/encounters/${visit.id}/orders`, { service_ids: picked, note, urgent }), {
    success: 'Sent to the laboratory and added to the bill',
    invalidate: [['encounter', visit.id], ['lab'], ['invoices']],
    onSuccess: () => {
      setOpen(false);
      setPicked([]);
    },
    quietError: true,
  });
  return (
    <>
      <Button onClick={() => setOpen(true)}>Order tests{active.length ? ` (${active.length})` : ''}</Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Order tests"
        description={active.length ? `Already ordered: ${active.join(', ')}` : undefined}
        footer={
          <>
            <b className="num" style={{ marginRight: 'auto', alignSelf: 'center' }}>
              {rupees(total)}
            </b>
            <Button onClick={() => setOpen(false)}>Close</Button>
            <Button variant="primary" disabled={!picked.length} busy={order.isPending} onClick={() => order.mutate()}>
              Send to laboratory
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <FormError error={order.error ? errorMessage(order.error) : undefined} />
          <div className="stack" style={{ gap: 10 }}>
            {tests.map((t) => (
              <Check
                key={t.id}
                disabled={active.includes(t.name)}
                checked={picked.includes(t.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                label={
                  <>
                    {t.name} <span className="muted num">{rupees(t.price)}</span>
                  </>
                }
              />
            ))}
          </div>
          <Field label="Note for the laboratory (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Fasting since 8 pm" />
          </Field>
          <Check label="Urgent" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
        </div>
      </Dialog>
    </>
  );
}
