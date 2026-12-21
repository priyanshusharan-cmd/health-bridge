import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ErrorState, Notice, Skeleton, Tag } from '../../components/ui';
import { useUser } from '../../lib/auth';
import { TIMING, ago, day, person, rupees, time } from '../../lib/format';
import { useEncounter, useInvoice } from '../../lib/queries';
import type { ClinicAddress, Encounter, Invoice, LabOrder, PatientIdentity } from '../../lib/types';
import { DoseStrip } from './Medications';
import { kindLabel, readingText } from './vitals';

/** Letterhead shared by everything the clinic hands to a patient. Prints on its own, without the app around it. */
function Paper({
  clinic,
  patient,
  title,
  meta,
  children,
}: {
  clinic?: ClinicAddress;
  patient?: PatientIdentity;
  title: string;
  meta: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="paper">
      <header className="paper-head">
        <div>
          <div className="display" style={{ fontSize: '1.5rem' }}>
            {clinic?.name}
          </div>
          <div className="xs muted">{[clinic?.address || clinic?.city, clinic?.phone].filter(Boolean).join(' · ')}</div>
          {clinic?.registration_no ? <div className="xs muted">Reg. {clinic.registration_no}</div> : null}
        </div>
        <div style={{ textAlign: 'right' }}>
          <h2 className="label">{title}</h2>
          <div className="small">{meta}</div>
        </div>
      </header>
      {patient ? (
        <div className="paper-patient small">
          <span className="strong">{patient.name}</span>
          <span>{person(patient)}</span>
          <span className="num">{patient.mrn}</span>
          <span>{patient.phone}</span>
        </div>
      ) : null}
      {children}
    </article>
  );
}

const ORDER_WORD: Record<LabOrder['status'], string> = {
  ordered: 'Sample not taken yet',
  collected: 'In the laboratory',
  resulted: 'Being checked',
  released: 'Ready',
  cancelled: 'Cancelled',
};

export function VisitPaper({ visit }: { visit: Encounter }) {
  const user = useUser();
  const { note } = visit;
  const clinical = user.role === 'clinician';
  const recordLink = (id: string) => (clinical ? `/patients/${visit.patient_id}/records/${id}` : `/records/${id}`);
  const block = (label: string, text: string) =>
    text.trim() ? (
      <div className="paper-row">
        <span className="label muted">{label}</span>
        <p className="prose" dir="auto">
          {text}
        </p>
      </div>
    ) : null;
  return (
    <Paper
      clinic={visit.clinic}
      patient={visit.patient}
      title="Visit summary"
      meta={
        <>
          {day(visit.day, { year: true, weekday: true })} · Token {visit.token}
        </>
      }
    >
      {note.diagnoses.length ? (
        <div className="paper-row">
          <span className="label muted">Diagnosis</span>
          <div>
            {note.diagnoses.map((d) => (
              <p key={d.text} className="strong">
                {d.text}
                {d.code ? <span className="muted"> {d.code}</span> : null}
                {d.provisional ? <span className="muted"> (provisional)</span> : null}
              </p>
            ))}
          </div>
        </div>
      ) : null}
      {block('Came in with', note.complaint || visit.complaint)}
      {clinical ? block('History', note.history) : null}
      {clinical ? block('Examination', note.examination) : null}
      {visit.vitals.length ? (
        <div className="paper-row">
          <span className="label muted">Measured</span>
          <p className="cluster num" style={{ gap: '4px 20px' }}>
            {visit.vitals.map((v) => (
              <span key={v.id}>
                {kindLabel(v.type)} <b>{readingText(v)}</b> {v.unit}
              </span>
            ))}
          </p>
        </div>
      ) : null}
      {clinical ? block('Assessment', note.assessment) : null}
      {clinical ? block('Plan', note.plan) : null}
      {note.prescription.length ? (
        <div className="paper-row">
          <span className="label muted">Prescription</span>
          <ul className="list">
            {note.prescription.map((m) => (
              <li key={m.name} className="spread" style={{ padding: '10px 0', flexWrap: 'wrap' }}>
                <span>
                  <b>{m.name}</b> {m.dose}
                  <span className="small muted" style={{ display: 'block' }}>
                    {[TIMING[m.timing], m.days ? `${m.days} days` : '', m.notes].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <DoseStrip schedule={m.schedule} asNeeded={m.as_needed} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {clinical && visit.allergy_override ? (
        <div className="paper-row">
          <span className="label muted">Allergy check</span>
          <p>
            Signed despite a possible match with{' '}
            {visit.allergy_override.matches.map((m) => `${m.allergy} (${m.medicine})`).join(', ')}:{' '}
            {visit.allergy_override.reason}
          </p>
        </div>
      ) : null}
      {visit.orders.length ? (
        <div className="paper-row">
          <span className="label muted">Tests</span>
          <ul className="list">
            {visit.orders.map((o) => (
              <li key={o.id} className="spread" style={{ padding: '8px 0' }}>
                <span className="strong">{o.name}</span>
                {o.record_id ? (
                  <Link to={recordLink(o.record_id)}>Open the report</Link>
                ) : (
                  <span className="small muted">{ORDER_WORD[o.status]}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {block('Advice', note.advice)}
      {note.follow_up_on ? block('Come back on', day(note.follow_up_on, { year: true, weekday: true })) : null}
      {visit.addenda.map((a) => (
        <div key={a.at} className="paper-row">
          <span className="label muted">Added {day(a.at)}</span>
          <p>
            {a.text} <span className="muted">— {a.by.name}</span>
          </p>
        </div>
      ))}
      <footer className="paper-sign small">
        {visit.signed_by ? (
          <>
            <b>{visit.signed_by.name}</b>
            <span className="muted">
              Signed electronically {day(visit.signed_at!, { year: true })}, {time(visit.signed_at!)}
            </span>
          </>
        ) : (
          <span className="muted">Not signed yet</span>
        )}
      </footer>
    </Paper>
  );
}

export function PrintBar({ back, backLabel }: { back: string; backLabel: string }) {
  return (
    <div className="spread no-print" style={{ marginBottom: 20 }}>
      <Link to={back}>← {backLabel}</Link>
      <Button size="sm" onClick={() => window.print()}>
        Print or save as PDF
      </Button>
    </div>
  );
}

export function VisitSummaryPage() {
  const { eid = '' } = useParams();
  const user = useUser();
  const { data, isPending, error, refetch } = useEncounter(eid);
  if (isPending) return <Skeleton lines={10} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  return (
    <div className="paper-page">
      <PrintBar back={user.role === 'patient' ? '/visits' : `/patients/${data.patient_id}/visits`} backLabel="Visits" />
      <VisitPaper visit={data} />
      {user.role === 'patient' ? (
        <p className="small muted no-print" style={{ marginTop: 16 }}>
          Something unclear? <Link to="/messages">Ask your care team</Link>.
        </p>
      ) : null}
    </div>
  );
}

export function invoiceTag(i: { status: Invoice['status']; balance: number }) {
  if (i.status === 'paid') return <Tag tone="solid">Paid</Tag>;
  if (i.status === 'void') return <Tag>Void</Tag>;
  return <Tag tone="ink">{i.status === 'part_paid' ? 'Part paid' : 'Due'}</Tag>;
}

const METHOD: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  insurance: 'Insurance',
  other: 'Other',
  refund: 'Refund',
};

export function InvoicePaper({ invoice }: { invoice: Invoice }) {
  return (
    <Paper
      clinic={invoice.clinic}
      patient={invoice.patient}
      title="Invoice"
      meta={
        <span className="num">
          {invoice.number} · {day(invoice.created_at, { year: true })}
        </span>
      }
    >
      {invoice.void ? (
        <Notice tone="quiet" title="This invoice was voided">
          {invoice.void.reason}
        </Notice>
      ) : null}
      <table className="table" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th>Service</th>
            <th style={{ textAlign: 'right' }}>Quantity</th>
            <th style={{ textAlign: 'right' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((i) => (
            <tr key={i.id}>
              <td>{i.name}</td>
              <td className="num" style={{ textAlign: 'right' }}>
                {i.quantity}
              </td>
              <td className="num" style={{ textAlign: 'right' }}>
                {rupees(i.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="totals num">
        {invoice.discount ? (
          <>
            <dt>Subtotal</dt>
            <dd>{rupees(invoice.subtotal)}</dd>
            <dt>Discount{invoice.discount_reason ? `, ${invoice.discount_reason.toLowerCase()}` : ''}</dt>
            <dd>−{rupees(invoice.discount)}</dd>
          </>
        ) : null}
        <dt>Total</dt>
        <dd>{rupees(invoice.total)}</dd>
        <dt>Paid</dt>
        <dd>{rupees(invoice.paid)}</dd>
        <dt className="strong">Balance due</dt>
        <dd className="totals-due">{rupees(invoice.balance)}</dd>
      </dl>
      {invoice.payments.length ? (
        <div className="paper-row">
          <span className="label muted">Payments</span>
          <ul className="list small">
            {invoice.payments.map((p) => (
              <li key={p.id} className="spread" style={{ padding: '6px 0' }}>
                <span>
                  {METHOD[p.method] ?? p.method} {p.reference ? <span className="muted">· {p.reference}</span> : null}
                  <span className="muted">
                    {' '}
                    · {day(p.at)} · {p.receipt}
                  </span>
                </span>
                <span className="num">{rupees(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Paper>
  );
}

export function InvoicePage() {
  const { iid = '' } = useParams();
  const { data, isPending, error, refetch } = useInvoice(iid);
  if (isPending) return <Skeleton lines={8} />;
  if (error) return <ErrorState error={error} retry={refetch} />;
  return (
    <div className="paper-page">
      <PrintBar back="/bills" backLabel="Bills" />
      <InvoicePaper invoice={data} />
      {data.balance > 0 && data.status !== 'void' ? (
        <p className="small muted no-print" style={{ marginTop: 16 }}>
          Please pay at the clinic’s front desk by cash, UPI or card. Online payment is not available.
        </p>
      ) : null}
    </div>
  );
}

export function VisitList({
  rows,
  to,
}: {
  rows: {
    id: string;
    day: string;
    status: string;
    clinician: { name: string };
    complaint: string;
    diagnoses: { text: string }[];
    medicines: string[];
    signed_at: string | null;
  }[];
  to: (id: string) => string;
}) {
  return (
    <ul className="list">
      {rows.map((v) => (
        <li key={v.id}>
          <Link to={to(v.id)} className="row-link spread">
            <span style={{ minWidth: 0 }}>
              <span className="strong">{v.diagnoses.map((d) => d.text).join(', ') || v.complaint || 'Visit'}</span>
              <span className="small muted" style={{ display: 'block' }}>
                {v.clinician.name}
                {v.medicines.length ? ` · ${v.medicines.join(', ')}` : ''}
              </span>
            </span>
            <span className="small muted num" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              {day(v.day, { year: true })}
              {v.status !== 'completed' ? (
                <span style={{ display: 'block' }}>{v.status === 'left' ? 'Left before being seen' : 'Open now'}</span>
              ) : v.signed_at ? (
                <span className="xs" style={{ display: 'block' }}>
                  signed {ago(v.signed_at)}
                </span>
              ) : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
