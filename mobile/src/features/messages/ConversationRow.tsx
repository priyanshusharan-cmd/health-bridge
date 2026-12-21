import { Pressable, View } from 'react-native';
import { ago } from '@web/lib/format';
import type { Conversation } from '@web/lib/types';
import { useUser } from '@/lib/auth';
import { go } from '@/navigation/go';
import { Grow, Pattern, Row, Text, space, useColors } from '@/ui';

export function ConversationRow({ conversation: c }: { conversation: Conversation }) {
  const user = useUser();
  const colors = useColors();
  const who = user.role === 'clinician' ? (c.patient?.name ?? 'Patient') : c.last_message.author.name;
  const mine = c.awaiting === user.role;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${c.subject}, ${who}${c.unread ? `, ${c.unread} new` : mine ? ', waiting for your reply' : ''}`}
      onPress={() => go(`/messages/${c.id}`)}
      style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      <Row top gap="lg">
        <Grow>
          <Text strong={c.unread > 0} numberOfLines={1}>
            {c.subject}
          </Text>
          <Text v="small" tone="mute" numberOfLines={2}>
            {who}: {c.last_message.text}
          </Text>
        </Grow>
        <View style={{ alignItems: 'flex-end', gap: space.sm }}>
          <Text v="tiny" tone="mute">
            {ago(c.last_message_at)}
          </Text>
          {c.unread ? (
            <View style={{ minWidth: 22, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.ink }}>
              <Text v="tiny" strong tone="onInk" center>
                {c.unread}
              </Text>
            </View>
          ) : mine ? (
            <Pattern fill="you" />
          ) : null}
        </View>
      </Row>
    </Pressable>
  );
}
