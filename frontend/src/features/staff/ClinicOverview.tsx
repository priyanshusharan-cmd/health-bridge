import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Empty, ErrorState, PageHead, Segmented, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { day, plural, rupees } from '../../lib/format';
import type { ClinicSetup, Report } from '../../lib/types';
import { SetUpClinic } from './SetUpClinic';

export function ClinicOverview() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['reports', days],
    queryFn: () => api.get<Report>(`/reports?days=${days}`),
    placeholderData: (d) => d,
  });
  const quiet = !!data && !data.visits.total && !data.money.collected;
  const setup = useQuery({
    queryKey: ['clinic', 'setup'],
    queryFn: () => api.get<ClinicSetup>('/clinic/setup'),
    enabled: quiet,
  });
  const isNew = quiet && setup.data?.opened === false;
  return (
    <div className="stack-lg">
      <PageHead
        title="Clinic"
        sub={data && !isNew ? `${day(data.from)} to ${day(data.to, { year: true })}` : undefined}
        actions={
          isNew ? undefined : (
            <Segmented
              label="Period"
              value={days}
              onChange={setDays}
              options={[
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: '90', label: '90 days' },
              ]}
            />
          )
        }
      />
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending || (quiet && setup.isPending) ? <Skeleton lines={8} height={28} /> : null}
      {isNew && setup.data ? <SetUpClinic setup={setup.data} /> : null}
      {quiet && setup.data?.opened ? (
        <Empty title="No visits in this period">Choose a longer period to see earlier visits and payments.</Empty>
      ) : null}
      {data && !quiet ? <Summary data={data} /> : null}
    </div>
  );
}

function Summary({ data }: { data: Report }) {
  return (
    <>
      <p className="lede num">
        <b>{plural(data.visits.seen, 'visit')}</b> seen
        {data.median_wait !== null ? (
          <>
            , with a typical wait of <b>{plural(data.median_wait, 'minute')}</b>
          </>
        ) : null}
        . <b>{rupees(data.money.collected)}</b> collected
        {data.money.due ? (
          <>
            ; <Link to="/billing">{rupees(data.money.due)} is still owed</Link>
          </>
        ) : null}
        .
      </p>
      <DayBars report={data} />
      <div className="cols cols-2">
        <section>
          <div className="section-head">
            <h2>Doctors</h2>
          </div>
          <Bars
            rows={data.doctors.map((d) => ({
              name: d.name,
              value: d.seen,
              text: `${d.seen} seen${d.median_wait !== null ? `, ${d.median_wait} min wait` : ''}`,
            }))}
            empty="No visits in this period."
          />
          <div className="section-head" style={{ marginTop: 36 }}>
            <h2>What was billed</h2>
          </div>
          <Bars
            rows={data.services.map((s) => ({
              name: s.name,
              value: s.amount,
              text: `${rupees(s.amount)} · ${s.count}`,
            }))}
            empty="Nothing billed in this period."
          />
        </section>
        <aside className="stack-lg">
          <section>
            <div className="section-head">
              <h2>How people paid</h2>
            </div>
            <Bars
              rows={data.money.by_method
                .filter((m) => m.amount > 0)
                .sort((a, b) => b.amount - a.amount)
                .map((m) => ({
                  name: m.key === 'upi' ? 'UPI' : m.key[0].toUpperCase() + m.key.slice(1),
                  value: m.amount,
                  text: rupees(m.amount),
                }))}
              empty="No payments in this period."
            />
          </section>
          <section>
            <div className="section-head">
              <h2>Also</h2>
            </div>
            <dl className="kv num">
              <dt>Walk-ins</dt>
              <dd>
                {data.visits.walk_in} of {data.visits.total}
              </dd>
              <dt>Left unseen</dt>
              <dd>{data.visits.left}</dd>
              <dt>Missed bookings</dt>
              <dd>{data.visits.no_show}</dd>
              <dt>Time with doctor</dt>
              <dd>{data.median_consult === null ? '—' : `${data.median_consult} min, typically`}</dd>
              <dt>Registered</dt>
              <dd>
                {data.patients} people, {data.new_patients} new
              </dd>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}

/** Visits and money share one time axis but never one scale. */
function DayBars({ report }: { report: Report }) {
  const [at, setAt] = useState<number | null>(null);
  const rows = report.visits.by_day.map((d) => ({
    ...d,
    money: report.money.by_day.find((m) => m.key === d.day)?.amount ?? 0,
  }));
  const most = Math.max(1, ...rows.map((r) => r.seen + r.left));
  const top = Math.max(1, ...rows.map((r) => r.money));
  const shown = at !== null ? rows[at] : null;
  const label = (i: number) =>
    rows.length <= 7 ||
    i === 0 ||
    i === rows.length - 1 ||
    (rows.length <= 31 ? i % 7 === 0 && rows.length - 1 - i > 3 : i % 15 === 0 && rows.length - 1 - i > 7)
      ? day(rows[i].day)
      : '';
  return (
    <figure className="daybars" onMouseLeave={() => setAt(null)}>
      <div className="spread" style={{ minHeight: 24 }}>
        <span className="legend label muted">
          <span>
            <i className="fill-done" />
            Seen
          </span>
          <span>
            <i className="fill-stale" />
            Left unseen
          </span>
        </span>
        <span className="small num" aria-live="polite">
          {shown
            ? `${day(shown.day, { weekday: true })}: ${shown.seen} seen${shown.left ? `, ${shown.left} left` : ''}, ${rupees(shown.money)} collected`
            : ''}
        </span>
      </div>
      {(['visits', 'money'] as const).map((kind) => (
        <div key={kind} className="daybars-plot">
          <span className="xs muted num daybars-max">
            {kind === 'visits' ? `${most} a day` : `${rupees(top)} a day`}
          </span>
          <div
            className="daybars-row"
            style={{ height: kind === 'visits' ? 130 : 80 }}
            role="img"
            aria-label={
              kind === 'visits'
                ? `Visits per day, ${report.visits.seen} seen in total`
                : `Money collected per day, ${rupees(report.money.collected)} in total`
            }
          >
            {rows.map((r, i) => (
              <span key={r.day} className="daybars-col" data-on={at === i || undefined} onMouseEnter={() => setAt(i)}>
                {kind === 'visits' ? (
                  <>
                    {r.left ? <i className="fill-stale" style={{ height: `${(r.left / most) * 100}%` }} /> : null}
                    <i className="fill-done" style={{ height: `${(r.seen / most) * 100}%` }} />
                  </>
                ) : (
                  <i className="fill-you" style={{ height: `${(Math.max(0, r.money) / top) * 100}%` }} />
                )}
              </span>
            ))}
          </div>
          <span className="label muted">{kind === 'visits' ? 'Visits' : 'Collected'}</span>
        </div>
      ))}
      <div className="daybars-axis xs muted num" aria-hidden="true">
        {rows.map((r, i) => (
          <span key={r.day}>{label(i)}</span>
        ))}
      </div>
      <details>
        <summary className="small muted" style={{ cursor: 'pointer' }}>
          Show as a table
        </summary>
        <table className="table" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Day</th>
              <th>Seen</th>
              <th>Left</th>
              <th>Collected</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.day} className="num">
                <td>{day(r.day, { weekday: true })}</td>
                <td>{r.seen}</td>
                <td>{r.left}</td>
                <td>{rupees(r.money)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Bars({ rows, empty }: { rows: { name: string; value: number; text: string }[]; empty: string }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.name}>
          <span className="small">{r.name}</span>
          <span className="small num muted">{r.text}</span>
          <i className="fill-done" style={{ width: `${Math.max(1, (r.value / top) * 100)}%` }} aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
}
