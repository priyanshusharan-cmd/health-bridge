import { Link } from 'react-router';
import { ErrorState, PageHead, Skeleton } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { day, rupees } from '../../lib/format';
import { usePatientInvoices } from '../../lib/queries';
import { invoiceTag } from '../shared/Documents';

export function Bills() {
  const user = useUser();
  const { data, isPending, error, refetch } = usePatientInvoices(user.id);
  const due = (data ?? []).filter((b) => b.status !== 'void').reduce((n, b) => n + b.balance, 0);
  return (
    <div className="stack-lg">
      <PageHead title="Bills" sub={due ? `${rupees(due)} to pay at the front desk` : 'Nothing to pay'} />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={4} height={24} /> : null}
      {data && !data.length ? <p className="muted">Invoices and receipts from your clinic appear here.</p> : null}
      <ul className="list">
        {(data ?? []).map((b) => (
          <li key={b.id}>
            <Link to={`/bills/${b.id}`} className="row-link spread">
              <span style={{ minWidth: 0 }}>
                <span className="strong">{b.items.map((i) => i.name).join(', ')}</span>
                <span className="small muted num" style={{ display: 'block' }}>
                  {b.number} · {day(b.created_at, { year: true })}
                </span>
              </span>
              <span className="cluster num" style={{ flexWrap: 'nowrap' }}>
                {rupees(b.balance || b.total)} {invoiceTag(b)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
