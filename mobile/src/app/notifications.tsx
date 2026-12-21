import { Pressable } from 'react-native';
import { ago } from '@web/lib/format';
import type { Notification } from '@web/lib/types';
import { api } from '@/lib/api';
import { keys, useAction, useNotifications, useRefresh } from '@/lib/queries';
import { go } from '@/navigation/go';
import { Button, Empty, ErrorState, Grow, List, Loading, Pattern, Row, Screen, Text, space } from '@/ui';

export default function Notifications() {
  const { data, isPending, error, refetch } = useNotifications();
  const refresh = useRefresh(keys.notifications);
  const markRead = useAction((ids: string[]) => api.post('/notifications/read', ids.length ? { ids } : {}), {
    stale: [keys.notifications],
  });
  const open = (n: Notification) => {
    if (!n.read_at) markRead.mutate([n.id]);
    if (n.link) go(n.link);
  };
  return (
    <Screen
      back
      title="Notifications"
      actions={data?.unread ? <Button small title="Mark all as read" onPress={() => markRead.mutate([])} /> : undefined}
      onRefresh={refresh}
    >
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !data.items.length ? (
        <Empty title="Nothing new">Messages, new records and instructions appear here.</Empty>
      ) : null}
      <List items={data?.items ?? []} keyOf={(n) => n.id}>
        {(n) => (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${n.read_at ? '' : 'New: '}${n.title}. ${n.body}`}
            onPress={() => open(n)}
            style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
          >
            <Row top>
              <Pattern fill={n.read_at ? 'none' : 'done'} style={{ width: 10, height: 10, marginTop: 7 }} />
              <Grow>
                <Text strong={!n.read_at}>{n.title}</Text>
                {n.body ? (
                  <Text v="small" tone="mute">
                    {n.body}
                  </Text>
                ) : null}
              </Grow>
              <Text v="tiny" tone="mute">
                {ago(n.created_at)}
              </Text>
            </Row>
          </Pressable>
        )}
      </List>
    </Screen>
  );
}
