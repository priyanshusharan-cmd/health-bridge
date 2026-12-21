import { useState } from 'react';
import { Button, ErrorState, PageHead, Skeleton, Tag, cx } from '../../components/ui';
import { rupees } from '../../lib/format';
import { useDoctors, useServices } from '../../lib/queries';
import type { Service } from '../../lib/types';
import { CATEGORY, ServiceDialog } from './ServiceDialog';

export function PriceList() {
  const { data, isPending, error, refetch } = useServices();
  const doctors = useDoctors();
  const [editing, setEditing] = useState<Service | 'new' | null>(null);
  return (
    <div className="stack-lg">
      <PageHead
        title="Prices"
        sub="What the clinic offers and charges. Changes apply to new invoices only."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            Add service
          </Button>
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={8} height={22} /> : null}
      {(Object.keys(CATEGORY) as Service['category'][]).map((c) => {
        const rows = (data ?? []).filter((s) => s.category === c);
        return rows.length ? (
          <section key={c}>
            <div className="section-head">
              <h2>{CATEGORY[c]}</h2>
            </div>
            <ul className="list">
              {rows.map((s) => (
                <li key={s.id} className="spread" style={{ padding: '10px 0' }}>
                  <span style={{ minWidth: 0 }}>
                    <span className={cx(s.active ? 'strong' : 'muted')}>{s.name}</span>{' '}
                    {!s.active ? <Tag>Not offered</Tag> : null}
                    <span className="xs muted" style={{ display: 'block' }}>
                      {[
                        s.code,
                        s.clinician_id ? doctors.data?.find((d) => d.id === s.clinician_id)?.name : '',
                        s.analytes.map((a) => a.name).join(', '),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="cluster num" style={{ flexWrap: 'nowrap' }}>
                    {rupees(s.price)}{' '}
                    <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                      Change
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {editing ? <ServiceDialog service={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
