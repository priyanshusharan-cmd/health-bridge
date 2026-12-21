import { useState } from 'react';
import { Button, Empty, ErrorState, PageHead, Segmented, Skeleton, Tag, cx } from '../../components/ui';
import { api } from '../../lib/api';
import { ago, person, plural } from '../../lib/format';
import { useAction, useLabOrders } from '../../lib/queries';
import type { LabOrder } from '../../lib/types';
import { ResultsDialog, ReleaseDialog, CancelTest } from './LabDialogs';

const STEP: Record<LabOrder['status'], { word: string; fill: string }> = {
  ordered: { word: 'Take the sample', fill: 'fill-none' },
  collected: { word: 'Enter results', fill: 'fill-you' },
  resulted: { word: 'Check and release', fill: 'fill-wait' },
  released: { word: 'Released', fill: 'fill-done' },
  cancelled: { word: 'Cancelled', fill: 'fill-stale' },
};

export function LabBench() {
  const [view, setView] = useState<'open' | 'released' | 'cancelled'>('open');
  const { data, isPending, error, refetch } = useLabOrders(view);
  const [entering, setEntering] = useState<LabOrder | null>(null);
  const [checking, setChecking] = useState<LabOrder | null>(null);
  const [cancelling, setCancelling] = useState<LabOrder | null>(null);
  const collect = useAction((o: LabOrder) => api.post(`/lab/orders/${o.id}/collect`), {
    success: (_, o) => `Sample ${o.accession} taken`,
    invalidate: [['lab']],
  });
  return (
    <div className="stack-lg" style={{ gap: 20 }}>
      <PageHead
        title="Laboratory"
        sub={
          view === 'open' && data
            ? data.length
              ? `${plural(data.length, 'test')} in progress`
              : 'Nothing in progress'
            : undefined
        }
        actions={
          <Segmented
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'open', label: 'In progress' },
              { value: 'released', label: 'Released' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Skeleton lines={5} height={34} /> : null}
      {data && !data.length ? (
        <Empty
          title={
            view === 'open' ? 'No tests in progress' : view === 'released' ? 'No released tests' : 'No cancelled tests'
          }
        >
          {view === 'open' ? 'New orders appear here as soon as a doctor places them.' : null}
        </Empty>
      ) : null}
      {data?.length ? (
        <table className="table table-stack">
          <thead>
            <tr>
              <th>Sample</th>
              <th>Test</th>
              <th>Patient</th>
              <th className="hide-sm">Asked by</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
              <tr key={o.id}>
                <td className="num">
                  <i className={cx('mark', STEP[o.status].fill)} aria-hidden="true" style={{ marginRight: 8 }} />
                  {o.accession}
                </td>
                <td>
                  <span className="strong">{o.name}</span> {o.urgent ? <Tag tone="clash">Urgent</Tag> : null}
                  {o.note ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      {o.note}
                    </span>
                  ) : null}
                  {o.cancelled ? (
                    <span className="xs muted" style={{ display: 'block' }}>
                      {o.cancelled.reason}
                    </span>
                  ) : null}
                </td>
                <td>
                  {o.patient?.name}
                  <span className="xs muted num" style={{ display: 'block' }}>
                    {[o.patient ? person(o.patient) : '', o.patient?.mrn].filter(Boolean).join(' · ')}
                  </span>
                </td>
                <td className="small muted hide-sm">
                  {o.ordered_by.name}
                  <span className="xs" style={{ display: 'block' }}>
                    {ago(o.ordered_at)}
                  </span>
                </td>
                <td>
                  <div className="cluster" style={{ justifyContent: 'flex-end' }}>
                    {o.status === 'ordered' ? (
                      <Button
                        size="sm"
                        variant="primary"
                        busy={collect.isPending && collect.variables?.id === o.id}
                        onClick={() => collect.mutate(o)}
                      >
                        Sample taken
                      </Button>
                    ) : null}
                    {o.status === 'collected' ? (
                      <Button size="sm" variant="primary" onClick={() => setEntering(o)}>
                        Enter results
                      </Button>
                    ) : null}
                    {o.status === 'resulted' ? (
                      <Button size="sm" variant="primary" onClick={() => setChecking(o)}>
                        Check and release
                      </Button>
                    ) : null}
                    {o.status === 'released' ? (
                      <Button size="sm" variant="ghost" onClick={() => setChecking(o)}>
                        View
                      </Button>
                    ) : null}
                    {o.status === 'ordered' || o.status === 'collected' ? (
                      <Button size="sm" variant="ghost" onClick={() => setCancelling(o)}>
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {entering ? <ResultsDialog order={entering} onClose={() => setEntering(null)} /> : null}
      {checking ? (
        <ReleaseDialog
          order={checking}
          onClose={() => setChecking(null)}
          onEdit={() => {
            setEntering(checking);
            setChecking(null);
          }}
        />
      ) : null}
      {cancelling ? <CancelTest order={cancelling} onClose={() => setCancelling(null)} /> : null}
    </div>
  );
}
