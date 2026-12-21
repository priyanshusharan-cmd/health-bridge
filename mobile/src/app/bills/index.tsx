import { Pressable } from 'react-native';
import { INVOICE_WORD } from '@web/features/shared/words';
import { day, rupees } from '@web/lib/format';
import { useUser } from '@/lib/auth';
import { keys, useInvoices, useRefresh } from '@/lib/queries';
import { go } from '@/navigation/go';
import { ErrorState, Grow, List, Loading, Row, Screen, Stack, Tag, Text, space } from '@/ui';

export default function Bills() {
  const { id } = useUser();
  const { data, isPending, error, refetch } = useInvoices(id);
  const refresh = useRefresh(keys.area(id, 'invoices'));
  const due = (data ?? []).filter((b) => b.status !== 'void').reduce((sum, b) => sum + b.balance, 0);
  return (
    <Screen
      back
      title="Bills"
      sub={due ? `${rupees(due)} to pay at the front desk` : data ? 'Nothing to pay' : undefined}
      onRefresh={refresh}
    >
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {isPending ? <Loading /> : null}
      {data && !data.length ? <Text tone="mute">Bills and receipts from your clinic appear here.</Text> : null}
      <List items={data ?? []} keyOf={(b) => b.id}>
        {(b) => (
          <Pressable
            accessibilityRole="link"
            onPress={() => go(`/bills/${b.id}`)}
            style={({ pressed }) => ({ paddingVertical: space.md, opacity: pressed ? 0.6 : 1 })}
          >
            <Row apart top>
              <Grow>
                <Text strong>{b.items.map((i) => i.name).join(', ')}</Text>
                <Text v="small" tone="mute">
                  {b.number} · {day(b.created_at, { year: true })}
                </Text>
              </Grow>
              <Stack gap="xs" style={{ alignItems: 'flex-end' }}>
                <Text strong>{rupees(b.balance || b.total)}</Text>
                <Tag
                  tone={b.status === 'paid' ? 'solid' : b.status === 'void' ? 'quiet' : 'ink'}
                  label={INVOICE_WORD[b.status]}
                />
              </Stack>
            </Row>
          </Pressable>
        )}
      </List>
    </Screen>
  );
}
