import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, ErrorState, PageHead, Segmented, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { day, plural, rupees } from '../../lib/format';
import type { Invoice } from '../../lib/types';
import { invoiceTag } from '../shared/Documents';
import { PaymentDialog } from './PaymentDialog';

type Filter = 'due' | 'paid' | 'void' | 'all';

export function Billing() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('show') as Filter) || 'due';
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['invoices', status],
    queryFn: () =>
      api.get<{ invoices: Invoice[]; taken_today: Record<string, number>; due: { amount: number; count: number } }>(
        `/invoices?status=${status}`,
      ),
  });
  const [paying, setPaying] = useState<string | null>(null);
  const taken = Object.entries(data?.taken_today ?? {});
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Billing"
        sub={
          data
            ? `${rupees(taken.reduce((n, [, a]) => n + a, 0))} taken today · ${rupees(data.due.amount)} owed on ${plural(data.due.count, 'invoice')}`
            : undefined
        }
        actions={
          <Segmented
            label="Show"
            value={status}
            onChange={(v) => setParams({ show: v }, { replace: true })}
            options={[
              { value: 'due', label: 'To collect' },
              { value: 'paid', label: 'Paid' },
              { value: 'void', label: 'Void' },
              { value: 'all', label: 'All' },
            ]}
          />
        }
      />
      {taken.length ? (
        <p className="small muted num">
          Today:{' '}
          {taken.map(([m, a]) => `${m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1)} ${rupees(a)}`).join(' · ')}
        </p>
      ) : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={6} height={26} /> : null}
      {data && !data.invoices.length ? (
        <Empty title={status === 'due' ? 'Nothing left to collect' : 'No invoices here'}>
          Every check-in starts an invoice with the doctor’s fee. Tests are added as they are ordered.
        </Empty>
      ) : null}
      {data?.invoices.length ? (
        <table className="table table-stack">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Patient</th>
              <th className="hide-sm">For</th>
              <th style={{ textAlign: 'right' }}>{status === 'due' ? 'Owed' : 'Total'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.invoices.map((i) => (
              <tr key={i.id}>
                <td className="num">
                  <Link to={`/billing/${i.id}`}>{i.number}</Link>
                  <span className="xs muted" style={{ display: 'block' }}>
                    {day(i.created_at)}
                  </span>
                </td>
                <td>
                  <Link to={`/directory/${i.patient_id}`} className="strong">
                    {i.patient?.name}
                  </Link>
                </td>
                <td className="small muted hide-sm">{i.items.map((x) => x.name).join(', ')}</td>
                <td className="num" style={{ textAlign: 'right' }}>
                  {rupees(status === 'due' ? i.balance : i.total)}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {i.balance > 0 && i.status !== 'void' ? (
                    <Button size="sm" onClick={() => setPaying(i.id)}>
                      Take payment
                    </Button>
                  ) : (
                    invoiceTag(i)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {paying ? <PaymentDialog id={paying} onClose={() => setPaying(null)} /> : null}
    </div>
  );
}
