import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Glyph } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useSite } from '../../lib/site';
import { SITE_LINKS } from './links';
import { SiteLinks } from './SiteLinks';

const HEADER = SITE_LINKS.filter((l) => ['/about', '/help', '/contact'].includes(l.to));

/** Open at the top, or at the section named in the address once the page has it. */
function useScrollToSection() {
  const { pathname, hash } = useLocation();
  const { isSuccess } = useSite();
  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash, isSuccess]);
}

/** The frame around the public pages. They open the same way signed in or out. */
export function SiteLayout() {
  const { user } = useAuth();
  const { data } = useSite();
  useScrollToSection();
  return (
    <div className="site">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-head">
        <Link to="/" className="wordmark">
          <Glyph />
          <b>HEALTHBRIDGE</b>
        </Link>
        <nav aria-label="Main">
          {HEADER.map((l) => (
            <NavLink key={l.to} to={l.to}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <Link className="btn btn-sm btn-primary" to={user ? '/' : '/signin'}>
          {user ? 'Open app' : 'Sign in'}
        </Link>
      </header>
      <main id="main" className="site-main">
        <Outlet />
      </main>
      <footer className="site-foot">
        <span className="small muted">
          © {new Date().getFullYear()} {data?.operator ?? 'HealthBridge'}
        </span>
        <SiteLinks label="Footer" />
      </footer>
    </div>
  );
}
