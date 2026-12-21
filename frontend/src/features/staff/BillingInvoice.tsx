import { useState } from 'react';
import { useParams } from 'react-router';
import { Button, Dialog, ErrorState, Field, FormError, Input, Skeleton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useUser } from '../../lib/auth';
import { rupees, toPaise } from '../../lib/format';
import { useAction, useInvoice } from '../../lib/queries';
import type { Invoice } from '../../lib/types';
import { InvoicePaper, PrintBar } from '../shared/Documents';
import { PaymentDialog } from './PaymentDialog';
import { REFRESH } from './refresh';

export function BillingInvoice() {
  const { iid = '' } = useParams();
  const user = useUser();
  const { data, isPending, error, refetch } = useInvoice(iid);
  const [open, setOpen] = useState<'pay' | 'discount' | 'refund' | 'void' | null>(null);
  if (isPending) return <Skeleton lines={8} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  const live = data.status !== 'void';
  return (
    <div className="paper-page">
      <PrintBar back="/billing" backLabel="Billing" />
      <InvoicePaper invoice={data} />
      <div className="cluster no-print" style={{ marginTop: 20 }}>
        {live && data.balance > 0 ? (
          <Button variant="primary" onClick={() => setOpen('pay')}>
            Take payment
          </Button>
        ) : null}
        {live && data.balance > 0 ? <Button onClick={() => setOpen('discount')}>Discount</Button> : null}
        {live && user.is_admin && data.paid > 0 ? <Button onClick={() => setOpen('refund')}>Refund</Button> : null}
        {live && user.is_admin && data.paid === 0 ? (
          <Button variant="danger" onClick={() => setOpen('void')}>
            Void
          </Button>
        ) : null}
      </div>
      {open === 'pay' ? <PaymentDialog id={iid} onClose={() => setOpen(null)} /> : null}
      {open === 'discount' || open === 'refund' || open === 'void' ? (
        <AdjustDialog invoice={data} kind={open} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}

function AdjustDialog({
  invoice,
  kind,
  onClose,
}: {
  invoice: Invoice;
  kind: 'discount' | 'refund' | 'void';
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(
    kind === 'refund' ? String(invoice.paid / 100) : invoice.discount ? String(invoice.discount / 100) : '',
  );
  const [reason, setReason] = useState('');
  const paise = kind === 'void' ? 0 : toPaise(amount);
  const save = useAction(
    () => api.post(`/invoices/${invoice.id}/${kind}`, kind === 'void' ? { reason } : { amount: paise, reason }),
    {
      success: { discount: 'Discount applied', refund: 'Refund recorded', void: 'Invoice voided' }[kind],
      invalidate: [...REFRESH, ['invoice', invoice.id]],
      onSuccess: onClose,
      quietError: true,
    },
  );
  const text = {
    discount: ['Discount', `Deducted from the subtotal of ${rupees(invoice.subtotal)}.`, 'Apply discount'],
    refund: ['Refund', 'Record the refund after the money has been returned to the patient.', 'Record refund'],
    void: [
      'Void invoice',
      'The invoice stays on record and is excluded from totals. This cannot be undone.',
      'Void invoice',
    ],
  }[kind];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={text[0]}
      description={text[1]}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant={kind === 'void' ? 'danger' : 'primary'}
            busy={save.isPending}
            disabled={paise === null || reason.trim().length < 3}
            onClick={() => save.mutate()}
          >
            {text[2]}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <FormError error={save.error ? errorMessage(save.error) : undefined} />
        {kind !== 'void' ? (
          <Field label="Amount (₹)" error={amount && paise === null ? 'Enter an amount, like 100.' : undefined}>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
        ) : null}
        <Field label="Reason">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={kind === 'discount' ? 'Senior citizen' : ''}
          />
        </Field>
      </div>
    </Dialog>
  );
}
