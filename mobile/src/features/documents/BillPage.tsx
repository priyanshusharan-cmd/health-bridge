import { INVOICE_WORD, PAYMENT_METHOD } from '@web/features/shared/words';
import { day, rupees } from '@web/lib/format';
import type { Invoice } from '@web/lib/types';
import { useInvoice } from '@/lib/queries';
import { ErrorState, Grow, List, Loading, Notice, Row, Rule, Screen, Stack, Text, space } from '@/ui';
import { Letterhead, Part } from './Paper';

export function BillPage({ id }: { id: string }) {
  const { data, isPending, error, refetch } = useInvoice(id);
  return (
    <Screen
      back
      title="Bill"
      sub={
        data ? [data.number, day(data.created_at, { year: true }), INVOICE_WORD[data.status]].join(' · ') : undefined
      }
    >
      {isPending ? <Loading /> : null}
      {error ? <ErrorState error={error} retry={refetch} /> : null}
      {data ? <Bill bill={data} /> : null}
    </Screen>
  );
}

function Amount({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <Row apart>
      <Text strong={strong} tone={strong ? 'ink' : 'mute'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text v={strong ? 'number' : 'body'} style={{ fontVariant: ['tabular-nums'] }}>
        {rupees(paise)}
      </Text>
    </Row>
  );
}

function Bill({ bill }: { bill: Invoice }) {
  const due = bill.balance > 0 && bill.status !== 'void';
  return (
    <Stack gap="xl">
      <Letterhead clinic={bill.clinic} patient={bill.patient} />
      {bill.void ? <Notice title="This bill was cancelled">{bill.void.reason}</Notice> : null}
      <List items={bill.items} keyOf={(i) => i.id}>
        {(i) => (
          <Row apart top style={{ paddingVertical: space.md }}>
            <Grow>
              <Text>{i.name}</Text>
              {i.quantity > 1 ? (
                <Text v="small" tone="mute">
                  {i.quantity} × {rupees(i.unit_price)}
                </Text>
              ) : null}
            </Grow>
            <Text style={{ fontVariant: ['tabular-nums'] }}>{rupees(i.amount)}</Text>
          </Row>
        )}
      </List>
      <Rule strong />
      <Stack gap="sm">
        {bill.discount ? <Amount label="Discount" paise={-bill.discount} /> : null}
        <Amount label="Total" paise={bill.total} />
        <Amount label="Paid" paise={bill.paid} />
        <Amount label={due ? 'Balance due' : 'Balance'} paise={bill.balance} strong />
      </Stack>
      {due ? (
        <Text v="small" tone="mute">
          Please pay at the clinic’s front desk by cash, UPI or card. Online payment is not available.
        </Text>
      ) : null}
      {bill.payments.length ? (
        <Part label="Payments">
          {bill.payments
            .map((p) => `${rupees(p.amount)} · ${PAYMENT_METHOD[p.method] ?? p.method} · ${day(p.at)} · ${p.receipt}`)
            .join('\n')}
        </Part>
      ) : null}
    </Stack>
  );
}
