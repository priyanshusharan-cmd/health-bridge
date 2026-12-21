import { useState } from 'react';
import { Button, Dialog, Field, FormError, Input, Tag, Textarea } from '../../components/ui';
import { api, errorMessage, fieldError } from '../../lib/api';
import { ago } from '../../lib/format';
import { useAction } from '../../lib/queries';
import type { LabOrder } from '../../lib/types';

export function ResultsDialog({ order, onClose }: { order: LabOrder; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.results.map((r) => [r.name, r.value])),
  );
  const [comment, setComment] = useState(order.comment);
  const save = useAction(() => api.post(`/lab/orders/${order.id}/results`, { values, comment }), {
    success: 'Saved. Check it, then release it.',
    invalidate: [['lab']],
    onSuccess: onClose,
    quietError: true,
  });
  const missing = (order.analytes ?? []).some((a) => fieldError(save.error, a.name));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={order.name}
      description={`${order.patient?.name} · ${order.accession}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save results
          </Button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error && !missing ? errorMessage(save.error) : undefined} />
        {(order.analytes ?? []).map((a, i) => (
          <Field
            key={a.name}
            label={a.unit ? `${a.name} (${a.unit})` : a.name}
            hint={a.interval !== '—' ? `Reference ${a.interval}` : undefined}
            error={fieldError(save.error, a.name)}
          >
            <Input
              className="num"
              value={values[a.name] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [a.name]: e.target.value }))}
              autoFocus={i === 0}
            />
          </Field>
        ))}
        <Field label="Comment (optional)">
          <Textarea
            style={{ minHeight: 60 }}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Sample slightly haemolysed."
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function ReleaseDialog({
  order,
  onClose,
  onEdit,
}: {
  order: LabOrder;
  onClose: () => void;
  onEdit: () => void;
}) {
  const release = useAction(() => api.post(`/lab/orders/${order.id}/release`), {
    success: `${order.name} released to the doctor and patient`,
    invalidate: [['lab']],
    onSuccess: onClose,
  });
  const done = order.status === 'released';
  return (
    <Dialog
      wide
      open
      onOpenChange={(o) => !o && onClose()}
      title={order.name}
      description={
        done
          ? `${order.patient?.name} · ${order.accession} · released by ${order.released?.by.name} ${ago(order.released!.at)}`
          : `${order.patient?.name} · ${order.accession}. Once released, the report joins the patient’s record and cannot be changed.`
      }
      footer={
        done ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onEdit}>Change a value</Button>
            <Button variant="primary" busy={release.isPending} onClick={() => release.mutate()}>
              Release report
            </Button>
          </>
        )
      }
    >
      <table className="table">
        <thead>
          <tr>
            <th>Measurement</th>
            <th>Result</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {order.results.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className="num">
                <b className={r.flag ? 'clash-text' : undefined}>{r.value}</b> {r.unit}{' '}
                {r.flag ? <Tag tone="clash">{r.flag === 'H' ? 'High' : 'Low'}</Tag> : null}
              </td>
              <td className="num muted">{r.interval}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.comment ? <p style={{ marginTop: 14 }}>{order.comment}</p> : null}
      <p className="xs muted" style={{ marginTop: 14 }}>
        Entered by {order.resulted?.by.name}. High and low come from comparing each value with the reference interval in
        the price list.
      </p>
    </Dialog>
  );
}

export function CancelTest({ order, onClose }: { order: LabOrder; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useAction(() => api.post(`/lab/orders/${order.id}/cancel`, { reason }), {
    success: 'Test cancelled and taken off the bill',
    invalidate: [['lab'], ['encounter'], ['invoices']],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Cancel this test?"
      description={`${order.name} for ${order.patient?.name}. It is also taken off the invoice.`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button
            variant="danger"
            busy={cancel.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => cancel.mutate()}
          >
            Cancel test
          </Button>
        </>
      }
    >
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Patient declined" autoFocus />
      </Field>
    </Dialog>
  );
}
