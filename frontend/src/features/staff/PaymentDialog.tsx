import { useState } from 'react';
import { Button, Dialog, Field, FormError, Input, Segmented } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { rupees, toPaise } from '../../lib/format';
import { useAction, useInvoice } from '../../lib/queries';
import type { Invoice } from '../../lib/types';
import { REFRESH } from './refresh';

export function PaymentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useInvoice(id);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<'upi' | 'cash' | 'card' | 'insurance'>('upi');
  const [reference, setReference] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const text = amount ?? (data ? String(data.balance / 100) : '');
  const paise = toPaise(text);
  const problem =
    paise === null
      ? 'Enter an amount, like 500 or 500.50.'
      : data && paise > data.balance
        ? `Only ${rupees(data.balance)} is owed.`
        : undefined;
  const pay = useAction(
    () => api.post<Invoice>(`/invoices/${id}/payments`, { amount: paise, method, reference, key }),
    {
      success: (i) => (i.balance ? `Recorded. ${rupees(i.balance)} still owed.` : 'Paid in full'),
      invalidate: [...REFRESH, ['invoice', id], ['patient']],
      onSuccess: onClose,
      quietError: true,
    },
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Take payment"
      description={
        data ? `${data.patient?.name} · ${data.number} · ${data.items.map((i) => i.name).join(', ')}` : 'Loading…'
      }
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            busy={pay.isPending}
            disabled={!data || !!problem || !paise}
            onClick={() => pay.mutate()}
          >
            Record {paise && !problem ? rupees(paise) : 'payment'}
          </Button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          if (data && paise && !problem) pay.mutate();
        }}
      >
        <FormError error={pay.error ? errorMessage(pay.error) : undefined} />
        <Field label="Amount received (₹)" error={text ? problem : undefined}>
          <Input
            inputMode="decimal"
            className="num"
            value={text}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
            style={{ fontSize: '1.5rem' }}
          />
        </Field>
        <Segmented
          label="Paid by"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'upi', label: 'UPI' },
            { value: 'cash', label: 'Cash' },
            { value: 'card', label: 'Card' },
            { value: 'insurance', label: 'Insurance' },
          ]}
        />
        {method !== 'cash' ? (
          <Field label="Reference (optional)">
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={
                method === 'upi' ? 'UPI transaction ID' : method === 'card' ? 'Approval code' : 'Claim number'
              }
            />
          </Field>
        ) : null}
        <p className="xs muted">
          Record payments after they have been received. No charge is made to the patient’s card or account.
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
