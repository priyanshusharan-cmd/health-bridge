import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, SendHorizontal } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ago, day, time } from '@web/lib/format';
import type { Message, Thread } from '@web/lib/types';
import { api } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { keys, useAction, useThread } from '@/lib/queries';
import { go, leave } from '@/navigation/go';
import { ErrorState, HAIR, LinkText, Loading, Stack, TOUCH, Text, font, space, useColors } from '@/ui';

export function ThreadPage({ id }: { id: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { data, isPending, error, refetch } = useThread(id);
  const qc = useQueryClient();
  const count = data?.messages.length ?? 0;
  useEffect(() => {
    if (count) void qc.invalidateQueries({ queryKey: ['inbox'] }); // opening a conversation marks it read
  }, [count, qc]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top }}
    >
      <Head thread={data} />
      {isPending ? <Loading /> : null}
      {error && !data ? (
        <View style={{ padding: space.lg }}>
          <ErrorState error={error} retry={refetch} />
        </View>
      ) : null}
      {data ? (
        <>
          <Messages thread={data} />
          <Reply thread={data} />
        </>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Head({ thread }: { thread?: Thread }) {
  const c = useColors();
  const user = useUser();
  const stale = [keys.thread(thread?.id ?? ''), ['inbox']];
  const close = useAction(() => api.post(`/conversations/${thread?.id}/resolve`), {
    success: 'Conversation closed',
    stale,
  });
  const reopen = useAction(() => api.post(`/conversations/${thread?.id}/reopen`), { stale });
  const others = (thread?.participants ?? []).filter((p) => p.id !== user.id);
  const online = others.some((p) => p.online);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingRight: space.lg,
        paddingVertical: space.sm,
        borderBottomWidth: HAIR,
        borderColor: c.ink,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={leave}
        style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
      >
        <ChevronLeft size={26} color={c.ink} strokeWidth={1.6} />
      </Pressable>
      <Stack gap="xs" style={{ flex: 1 }}>
        <Text strong numberOfLines={1} accessibilityRole="header">
          {thread?.subject ?? 'Conversation'}
        </Text>
        <Text v="tiny" tone="mute" numberOfLines={1}>
          {others.map((p) => p.name).join(', ')}
          {online ? ' · online' : ''}
        </Text>
      </Stack>
      {user.role === 'clinician' && thread ? (
        <LinkText title="Chart" onPress={() => go(`/patients/${thread.patient_id}`)} />
      ) : null}
      {thread?.status === 'resolved' ? <LinkText title="Reopen" onPress={() => reopen.mutate()} /> : null}
      {user.role === 'clinician' && thread?.status === 'open' ? (
        <LinkText title="Close" onPress={() => close.mutate()} />
      ) : null}
    </View>
  );
}

function Messages({ thread }: { thread: Thread }) {
  const newestFirst = [...thread.messages].reverse(); // the list is drawn from the bottom up, so it opens at the end
  return (
    <FlatList
      inverted
      data={newestFirst}
      keyExtractor={(m) => m.id}
      keyboardDismissMode="interactive"
      contentContainerStyle={{ padding: space.lg, gap: space.lg }}
      ListHeaderComponent={
        thread.resolution ? (
          <Text v="small" tone="mute" center>
            Closed by {thread.resolution.by.name} {ago(thread.resolution.at)}
          </Text>
        ) : undefined
      }
      renderItem={({ item, index }) => {
        const before = newestFirst[index + 1];
        return <Bubble message={item} newDay={!before || day(before.created_at) !== day(item.created_at)} />;
      }}
    />
  );
}

function Bubble({ message, newDay }: { message: Message; newDay: boolean }) {
  const c = useColors();
  const mine = message.author.id === useUser().id;
  return (
    <Stack gap="lg">
      {newDay ? (
        <Text v="label" tone="mute" center>
          {day(message.created_at, { weekday: true })}
        </Text>
      ) : null}
      <Stack gap="xs" style={{ maxWidth: '86%', alignSelf: mine ? 'flex-end' : 'flex-start' }}>
        <Text v="tiny" tone="mute" style={{ textAlign: mine ? 'right' : 'left' }}>
          {mine ? 'You' : message.author.name} · {time(message.created_at)}
        </Text>
        <View
          style={{
            borderWidth: HAIR,
            borderColor: c.ink,
            backgroundColor: mine ? c.ink : c.paper,
            paddingHorizontal: space.md,
            paddingVertical: space.sm,
          }}
        >
          <Text tone={mine ? 'onInk' : 'ink'} selectable>
            {message.text}
          </Text>
        </View>
      </Stack>
    </Stack>
  );
}

function Reply({ thread }: { thread: Thread }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const send = useAction(() => api.post(`/conversations/${thread.id}/messages`, { text }), {
    stale: [keys.thread(thread.id), ['inbox']],
    onSuccess: () => setText(''),
  });
  const ready = !!text.trim() && !send.isPending;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        borderTopWidth: HAIR,
        borderColor: c.ink,
        paddingBottom: insets.bottom,
      }}
    >
      <TextInput
        accessibilityLabel="Reply"
        value={text}
        onChangeText={setText}
        placeholder={thread.status === 'resolved' ? 'Write to reopen this conversation' : 'Write a reply'}
        placeholderTextColor={c.faint}
        selectionColor={c.ink}
        multiline
        style={{
          flex: 1,
          minHeight: 56,
          maxHeight: 160,
          paddingHorizontal: space.lg,
          paddingVertical: space.lg,
          color: c.ink,
          fontFamily: font.text,
          fontSize: 16,
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: !ready, busy: send.isPending }}
        disabled={!ready}
        onPress={() => send.mutate()}
        style={{
          width: 56,
          height: 56,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: ready ? c.ink : 'transparent',
        }}
      >
        {send.isPending ? (
          <ActivityIndicator color={c.ink} />
        ) : (
          <SendHorizontal size={22} color={ready ? c.onInk : c.faint} strokeWidth={1.8} />
        )}
      </Pressable>
    </View>
  );
}
