import { Link } from 'react-router';
import { SITE_LINKS } from './links';

/** The small row of links under the sign-in form and in Settings. */
export function SiteLinks({ label = 'About this site' }: { label?: string }) {
  return (
    <nav className="site-links" aria-label={label}>
      {SITE_LINKS.map((l) => (
        <Link key={l.to} to={l.to}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
