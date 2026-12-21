import { deviceName } from '@web/lib/device';
import { ago, plural } from '@web/lib/format';
import { api } from '@/lib/api';
import { keys, useAction, useSessions } from '@/lib/queries';
import { Button, Grow, LinkText, List, Row, Section, Text, space } from '@/ui';

export function Devices() {
  const { data } = useSessions();
  const stale = [keys.sessions];
  const end = useAction((id: string) => api.del(`/me/sessions/${id}`), {
    success: 'Signed out of that device',
    stale,
  });
  const endOthers = useAction(() => api.post<{ ended: number }>('/me/sessions/revoke-others'), {
    success: (r) => `Signed out of ${plural(r.ended, 'other device')}`,
    stale,
  });
  const others = (data ?? []).some((s) => !s.current);
  return (
    <Section title="Signed-in devices">
      <List items={data ?? []} keyOf={(s) => s.id}>
        {(s) => (
          <Row apart style={{ paddingVertical: space.md }}>
            <Grow>
              <Text strong>{deviceName(s.user_agent)}</Text>
              <Text v="small" tone="mute">
                {s.current ? 'This device' : `Active ${ago(s.last_seen_at)}`} · signed in {ago(s.created_at)}
              </Text>
            </Grow>
            {s.current ? null : (
              <LinkText
                title="Sign out"
                accessibilityLabel={`Sign out of ${deviceName(s.user_agent)}`}
                onPress={() => end.mutate(s.id)}
              />
            )}
          </Row>
        )}
      </List>
      {others ? (
        <Button
          small
          title="Sign out other devices"
          busy={endOthers.isPending}
          onPress={() => endOthers.mutate()}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Section>
  );
}
