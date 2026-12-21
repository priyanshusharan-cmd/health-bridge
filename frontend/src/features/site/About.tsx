import { Link } from 'react-router';
import { useTitle } from '../../lib/useTitle';

const PEOPLE = ['Patient', 'Front desk', 'Nurse', 'Doctor', 'Laboratory'] as const;

/** One visit, in order. Each step sits in the column of the person who acts; its height is its share of the time. */
const VISIT: { who: (typeof PEOPLE)[number]; title: string; text: string; height: number }[] = [
  { who: 'Patient', title: 'Prepares', text: 'Describes the problem and adds past reports.', height: 72 },
  { who: 'Front desk', title: 'Checks in', text: 'Confirms the booking and issues a token.', height: 40 },
  { who: 'Nurse', title: 'Measures', text: 'Records blood pressure, weight and other readings.', height: 52 },
  { who: 'Doctor', title: 'Consults', text: 'Reads the brief, writes the note and prescribes.', height: 96 },
  { who: 'Laboratory', title: 'Tests', text: 'Processes samples and releases checked results.', height: 80 },
  { who: 'Front desk', title: 'Bills', text: 'Takes the payment and prints a receipt.', height: 40 },
  { who: 'Patient', title: 'Follows up', text: 'Reads the summary and instructions at home.', height: 72 },
];

const FILL: Record<(typeof PEOPLE)[number], string> = {
  Patient: 'fill-wait',
  'Front desk': 'fill-done',
  Nurse: 'fill-done',
  Doctor: 'fill-you',
  Laboratory: 'fill-done',
};

const PRINCIPLES = [
  {
    title: 'Every line has a source',
    text: 'The visit brief quotes the patient’s own words and documents, and links each line to the original. Conflicts and missing information are pointed out for the doctor to resolve.',
  },
  {
    title: 'People make the decisions',
    text: 'HealthBridge organises information. Diagnosis, prescriptions and instructions are always written and signed by a clinician.',
  },
  {
    title: 'Access follows the job',
    text: 'Each role sees only what its work requires, and patients can see which staff members opened their record.',
  },
];

export function About() {
  useTitle('About');
  return (
    <div className="about">
      <header className="site-title">
        <h1>One record, from booking to follow-up</h1>
        <p className="lede">
          HealthBridge connects a clinic and its patients. Patients arrive prepared, doctors start with the full
          picture, and everyone else has what they need to do their part.
        </p>
      </header>
      <section aria-labelledby="visit">
        <h2 id="visit">How a visit works</h2>
        <div className="visit-score">
          <div className="visit-people" aria-hidden="true">
            {PEOPLE.map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
          <ol>
            {VISIT.map((step, i) => (
              <li key={step.who + step.title} style={{ gridColumn: PEOPLE.indexOf(step.who) + 1, gridRow: i + 1 }}>
                <i className={FILL[step.who]} style={{ height: step.height }} aria-hidden="true" />
                <div>
                  <span className="visit-who">{step.who}</span>
                  <b>{step.title}</b>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section aria-labelledby="principles">
        <h2 id="principles">What we hold to</h2>
        <dl className="principles">
          {PRINCIPLES.map((p) => (
            <div key={p.title}>
              <dt>{p.title}</dt>
              <dd>{p.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="about-next">
        <h2>See it at work</h2>
        <p>The demo clinic is open in every role, from the front desk to the laboratory, with sample patients.</p>
        <div className="cluster">
          <Link className="btn btn-primary" to="/signin">
            Open the demo clinic
          </Link>
          <Link className="btn" to="/register">
            Create an account
          </Link>
        </div>
      </section>
    </div>
  );
}
