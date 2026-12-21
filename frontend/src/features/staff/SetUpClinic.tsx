import { Link } from 'react-router';
import { Empty } from '../../components/ui';
import { useUser } from '../../lib/auth';
import type { ClinicSetup, SetupStep } from '../../lib/types';

const STEP: Record<SetupStep, { title: string; why: string; to: string; action: string }> = {
  details: {
    title: 'Address and phone',
    why: 'Printed at the top of visit summaries and invoices.',
    to: '/clinic/details',
    action: 'Add details',
  },
  prices: {
    title: 'Prices',
    why: 'Starter prices are filled in. Change them to your own before the first invoice.',
    to: '/prices',
    action: 'Review prices',
  },
  staff: {
    title: 'Staff',
    why: 'Invite the front desk, nurses, laboratory and doctors. Each person has their own login.',
    to: '/staff',
    action: 'Invite staff',
  },
  hours: {
    title: 'Opening hours',
    why: 'Patients can book once a doctor has set their hours.',
    to: '/schedule',
    action: 'Set hours',
  },
};

/** What a new clinic still has to fill in, shown until its first visit. */
export function SetUpClinic({ setup }: { setup: ClinicSetup }) {
  const doctor = useUser().role === 'clinician';
  const left = setup.steps.filter((s) => !s.done).length;
  if (!left)
    return (
      <Empty
        title="Ready for the first patient"
        action={
          <Link to="/desk" className="btn btn-primary">
            Open the front desk
          </Link>
        }
      >
        Visits, waiting times and payments will appear here once patients are checked in.
      </Empty>
    );
  return (
    <section className="setup">
      <div className="section-head">
        <h2>Set up your clinic</h2>
        <span className="small muted">{left} left</span>
      </div>
      <ul className="list">
        {setup.steps.map(({ key, done }) => {
          const step = STEP[key];
          return (
            <li key={key} className="setup-step">
              <i className={done ? 'fill-done' : 'fill-none'} aria-hidden="true" />
              <div>
                <h3 className="strong">
                  {step.title}
                  {done ? <span className="visually-hidden"> (done)</span> : null}
                </h3>
                <p className="small muted">{step.why}</p>
              </div>
              {done ? (
                <span className="small muted">Done</span>
              ) : key === 'hours' && !doctor ? (
                <span className="small muted">Set by each doctor</span>
              ) : (
                <Link to={step.to} className="btn btn-sm">
                  {step.action}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
