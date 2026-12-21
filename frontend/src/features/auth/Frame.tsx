import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Glyph } from '../../components/ui';
import { SiteLinks } from '../site/SiteLinks';

const STEPS: { label: string; who: string; fill: string; len: number }[] = [
  { label: 'Visit details', who: 'Patient, in their words', fill: 'fill-done', len: 54 },
  { label: 'Records', who: 'Reports, scans, prescriptions', fill: 'fill-done', len: 84 },
  { label: 'Brief', who: 'Every line cites its source', fill: 'fill-you', len: 66 },
  { label: 'Review', who: 'Clinician confirms conflicts', fill: 'fill-clash', len: 44 },
  { label: 'Instructions', who: 'Back to the patient, versioned', fill: 'fill-wait', len: 72 },
];

function ScoreArt() {
  return (
    <div
      className="score-art"
      aria-hidden="true"
      style={{
        position: 'relative',
        alignSelf: 'flex-end',
        marginTop: 8,
        height: 470,
        width: 300,
        flex: 'none',
        gap: 22,
      }}
    >
      <div style={{ position: 'relative', width: 26, borderInline: '1.2px solid var(--ink)' }}>
        {STEPS.map((s, i) => {
          const top = STEPS.slice(0, i).reduce((n, x) => n + x.len + 26, 30);
          return (
            <i
              key={s.label}
              className={s.fill}
              style={{
                position: 'absolute',
                left: 4,
                right: 4,
                top,
                height: s.len,
                border: `1.2px solid ${s.fill === 'fill-clash' ? 'var(--clash)' : 'var(--ink)'}`,
              }}
            />
          );
        })}
        <div
          style={{
            position: 'absolute',
            left: -36,
            width: 330,
            top: 326,
            height: 22,
            background: 'var(--band)',
            zIndex: -1,
          }}
        />
      </div>
      <div style={{ position: 'relative', flex: 1 }}>
        {STEPS.map((s, i) => {
          const top = STEPS.slice(0, i).reduce((n, x) => n + x.len + 26, 30);
          return (
            <div key={s.label} style={{ position: 'absolute', top, left: 0 }}>
              <div className="label">{s.label}</div>
              <div className="xs muted">{s.who}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-score">
        <Link to="/signin" className="wordmark" style={{ padding: 0 }}>
          <Glyph />
          <b>HEALTHBRIDGE</b>
        </Link>
        <ScoreArt />
        <h1 className="auth-title">
          A clearer <br />
          path to care.
        </h1>
        <p className="auth-lede">
          Your story, your reports and your questions reach the clinician as one brief, with every line traced to its
          source. What they decide comes back to you, in your language.
        </p>
      </section>
      <section className="auth-form">
        {children}
        <SiteLinks />
      </section>
    </div>
  );
}
