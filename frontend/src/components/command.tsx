import * as RDialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { FileText, MessageSquare, User } from 'lucide-react';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useUser } from '../lib/auth';
import { day } from '../lib/format';
import { useSearch } from '../lib/queries';
import { Avatar } from './ui';

export function CommandPalette({
  open,
  onOpenChange,
  nav,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  nav: { to: string; label: string; icon: ReactNode }[];
}) {
  const user = useUser();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const deferred = useDeferredValue(q);
  const searchable = user.role === 'patient' || user.role === 'clinician';
  const { data, isFetching } = useSearch(searchable ? deferred : '');
  const go = (to: string) => {
    onOpenChange(false);
    setQ('');
    navigate(to);
  };
  const recordLink = (pid: string, rid: string) =>
    user.role === 'clinician' ? `/patients/${pid}/records/${rid}` : `/records/${rid}`;

  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content className="dialog cmdk" aria-label="Search">
          <RDialog.Title className="visually-hidden">Search</RDialog.Title>
          <RDialog.Description className="visually-hidden">
            Search patients, records and messages, or jump to a page.
          </RDialog.Description>
          <Command shouldFilter={false} label="Search">
            <Command.Input
              value={q}
              onValueChange={setQ}
              placeholder={
                user.role === 'clinician'
                  ? 'Find a patient, a record, a message…'
                  : searchable
                    ? 'Find a record or message…'
                    : 'Go to…'
              }
              autoFocus
            />
            <Command.List>
              {q.trim().length >= 2 &&
              !isFetching &&
              data &&
              !data.patients.length &&
              !data.records.length &&
              !data.messages.length ? (
                <Command.Empty>Nothing matches “{q}”.</Command.Empty>
              ) : null}
              {q.trim().length < 2 || !searchable ? (
                <Command.Group heading="Go to">
                  {nav
                    .filter((n) => searchable || n.label.toLowerCase().includes(q.trim().toLowerCase()))
                    .map((n) => (
                      <Command.Item key={n.to} value={n.to} onSelect={() => go(n.to)}>
                        {n.icon}
                        {n.label}
                      </Command.Item>
                    ))}
                  <Command.Item value="/settings" onSelect={() => go('/settings')}>
                    <User size={18} />
                    Settings
                  </Command.Item>
                </Command.Group>
              ) : null}
              {data?.patients.length ? (
                <Command.Group heading="Patients">
                  {data.patients.map((p) => (
                    <Command.Item key={p.id} value={`p-${p.id}`} onSelect={() => go(`/patients/${p.id}`)}>
                      <Avatar initials={p.initials} size={26} />
                      <span>{p.name}</span>
                      <span className="muted small truncate">{p.email}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              {data?.records.length ? (
                <Command.Group heading="Records">
                  {data.records.map((r) => (
                    <Command.Item key={r.id} value={`r-${r.id}`} onSelect={() => go(recordLink(r.patient_id, r.id))}>
                      <FileText size={18} />
                      <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                        <span>
                          {r.title}
                          {user.role === 'clinician' ? <span className="muted"> · {r.patient_name}</span> : null}
                        </span>
                        {r.snippet ? (
                          <span className="xs muted truncate">…{r.snippet}…</span>
                        ) : (
                          <span className="xs muted">
                            {r.kind}
                            {r.date ? ` · ${day(r.date)}` : ''}
                          </span>
                        )}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
              {data?.messages.length ? (
                <Command.Group heading="Messages">
                  {data.messages.map((m) => (
                    <Command.Item key={m.id} value={`m-${m.id}`} onSelect={() => go(`/messages/${m.conversation_id}`)}>
                      <MessageSquare size={18} />
                      <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                        <span className="truncate">{m.text}</span>
                        <span className="xs muted">
                          {m.author}
                          {user.role === 'clinician' ? ` · ${m.patient_name}` : ''}
                        </span>
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
          </Command>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
