import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { Bell, CalendarDays, ClipboardList, FileText, HeartPulse, Home, LogOut, Mail, MessageSquare, Monitor, Moon, ReceiptText, Search, Settings, Stethoscope, Sun, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { useAuth, useUser } from '../lib/auth';
import { useLiveUpdates } from '../lib/events';
import { ago } from '../lib/format';
import { keys, useAction, useInbox, useNotifications, useToday } from '../lib/queries';
import { setTheme, storedTheme, type ThemeChoice } from '../lib/theme';
import { CommandPalette } from './command';
import { Avatar, Button, Glyph, cx } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  count?: number;
  end?: boolean;
  mobile?: boolean;
}

function useNav(): NavItem[] {
  const user = useUser();
  const inbox = useInbox('open');
  const unread = (inbox.data ?? []).reduce((n, c) => n + c.unread, 0);
  const today = useToday(user.role === 'clinician');
  if (user.role === 'clinician') {
    return [
      { to: '/', label: 'Today', icon: <Stethoscope size={18} />, end: true, count: today.data?.needs_you.length || undefined, mobile: true },
      { to: '/patients', label: 'Patients', icon: <Users size={18} />, mobile: true },
      { to: '/messages', label: 'Messages', icon: <MessageSquare size={18} />, count: unread || undefined, mobile: true },
      { to: '/schedule', label: 'Schedule', icon: <CalendarDays size={18} />, mobile: true },
      { to: '/invitations', label: 'Invitations', icon: <Mail size={18} /> },
    ];
  }
  return [
    { to: '/', label: 'Home', icon: <Home size={18} />, end: true, mobile: true },
    { to: '/visit', label: 'My visit', icon: <ClipboardList size={18} />, mobile: true },
    { to: '/records', label: 'Records', icon: <FileText size={18} />, mobile: true },
    { to: '/health', label: 'Health', icon: <HeartPulse size={18} />, mobile: true },
    { to: '/care-plan', label: 'Care plan', icon: <ClipboardList size={18} /> },
    { to: '/visits', label: 'Appointments', icon: <CalendarDays size={18} /> },
    { to: '/bills', label: 'Bills', icon: <ReceiptText size={18} /> },
    { to: '/messages', label: 'Messages', icon: <MessageSquare size={18} />, count: unread || undefined, mobile: true },
  ];
}

export function AppShell() {
  const user = useUser();
  const nav = useNav();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const location = useLocation();
  useLiveUpdates(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.querySelector('.content')?.scrollTo?.(0, 0);
  }, [location.pathname]);

  return (
    <div className="shell">
      <aside className="rail" aria-label="Main">
        <Link to="/" className="wordmark">
          <Glyph />
          <b>HEALTHBRIDGE</b>
        </Link>
        <nav>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="rail-link">
              <span>{item.label}</span>
              {item.count ? <span className="count">{item.count}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="rail-foot">
          {user.organization ? <div className="label faint" style={{ padding: '0 8px 6px' }}>{user.organization.name}</div> : null}
          <AccountMenu side="top">
            <button className="me-btn" type="button">
              <Avatar initials={user.initials} />
              <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                <span className="strong small truncate">{user.name}</span>
                <span className="xs muted truncate">{user.role === 'clinician' ? user.specialty || 'Clinician' : user.email}</span>
              </span>
            </button>
          </AccountMenu>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <Link to="/" className="mobile-mark" aria-label="HealthBridge home">
            <Glyph />
            <b className="display" style={{ fontSize: '0.95rem' }}>HealthBridge</b>
          </Link>
          <div className="cluster" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <button className="search-trigger" type="button" onClick={() => setPaletteOpen(true)} aria-label="Search">
              <span className="cluster" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <Search size={15} />
                <span className="truncate">{user.role === 'clinician' ? 'Search patients, records, messages' : 'Search your records and messages'}</span>
              </span>
              <span className="kbd">⌘K</span>
            </button>
            <NotificationsButton />
            <span className="mobile-only-account">
              <AccountMenu side="bottom">
                <button type="button" className="btn btn-icon" aria-label="Account">
                  <Avatar initials={user.initials} size={28} />
                </button>
              </AccountMenu>
            </span>
          </div>
        </header>
        <main className="content" id="main">
          <Outlet />
        </main>
      </div>
      <nav className="bottom-bar" aria-label="Main">
        {nav
          .filter((n) => n.mobile)
          .map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
      </nav>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} nav={nav} />
    </div>
  );
}

function NotificationsButton() {
  const navigate = useNavigate();
  const { data } = useNotifications();
  const [open, setOpen] = useState(false);
  const markAll = useAction(() => api.post('/notifications/read', {}), { invalidate: [keys.notifications] });
  const unread = data?.unread ?? 0;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="btn btn-icon" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} style={{ position: 'relative' }}>
          <Bell size={18} />
          {unread ? <span className="bell-dot" /> : null}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="pop" align="end" sideOffset={8} style={{ width: 380 }}>
          <div className="spread" style={{ padding: '14px 16px', borderBottom: '1px solid var(--rule)' }}>
            <span className="label">Notifications</span>
            {unread ? (
              <button className="link-btn small" type="button" onClick={() => markAll.mutate()}>
                Mark all read
              </button>
            ) : null}
          </div>
          <ul className="list" style={{ maxHeight: 420, overflow: 'auto' }}>
            {(data?.items ?? []).length === 0 ? (
              <li style={{ padding: 16 }} className="muted small">
                Nothing new. Messages, new records and instructions show up here.
              </li>
            ) : null}
            {(data?.items ?? []).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className="menu-item"
                  style={{ alignItems: 'flex-start', padding: '12px 16px' }}
                  onClick={() => {
                    setOpen(false);
                    if (!n.read_at) api.post('/notifications/read', { ids: [n.id] }).catch(() => {});
                    if (n.link) navigate(n.link);
                  }}
                >
                  <i className={cx('mark', n.read_at ? 'fill-none' : 'fill-done')} style={{ marginTop: 6 }} aria-hidden="true" />
                  <span className="stack" style={{ gap: 2, textAlign: 'left', minWidth: 0 }}>
                    <span className={cx('small', !n.read_at && 'strong')}>{n.title}</span>
                    {n.body ? <span className="xs muted clamp-2">{n.body}</span> : null}
                    <span className="xs faint">{ago(n.created_at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function AccountMenu({ children, side }: { children: ReactNode; side: 'top' | 'bottom' }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [theme, setThemeState] = useState<ThemeChoice>(storedTheme());
  const choose = (t: ThemeChoice) => {
    setTheme(t);
    setThemeState(t);
  };
  return (
    <Menu.Root>
      <Menu.Trigger asChild>{children}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="pop menu" side={side} align="start" sideOffset={8}>
          <Menu.Item className="menu-item" onSelect={() => navigate('/settings')}>
            <Settings size={16} /> Settings
          </Menu.Item>
          <Menu.Separator className="menu-sep" />
          <Menu.Label className="menu-label label muted">Appearance</Menu.Label>
          <Menu.RadioGroup value={theme} onValueChange={(v) => choose(v as ThemeChoice)}>
            {[
              ['light', 'Paper', <Sun key="s" size={16} />],
              ['dark', 'Ink', <Moon key="m" size={16} />],
              ['system', 'Match device', <Monitor key="d" size={16} />],
            ].map(([value, label, icon]) => (
              <Menu.RadioItem key={value as string} value={value as string} className="menu-item">
                {icon} {label}
                <Menu.ItemIndicator style={{ marginLeft: 'auto' }}>
                  <i className="mark fill-done" />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          <Menu.Separator className="menu-sep" />
          <Menu.Item
            className="menu-item"
            onSelect={async () => {
              await signOut();
              navigate('/signin');
            }}
          >
            <LogOut size={16} /> Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Loading() {
  return (
    <div className="content" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      <span className="staff staff-lg" aria-label="Loading">
        <i className="fill-busy" />
        <i className="fill-busy" />
        <i className="fill-busy" />
      </span>
    </div>
  );
}

export { Button };
