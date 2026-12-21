import { screen } from '@testing-library/react-native';
import { BillPage } from '@/features/documents/BillPage';
import { asha, fakeApi, show } from '@/test/render';

test('a part-paid bill says what is left and where to pay it', async () => {
  fakeApi({
    'GET /me': asha,
    'GET /invoices/b1': {
      id: 'b1',
      number: 'GL-0012',
      status: 'part_paid',
      items: [{ id: 'i1', name: 'Consultation', quantity: 1, unit_price: 60000, amount: 60000 }],
      subtotal: 60000,
      discount: 0,
      total: 60000,
      paid: 20000,
      balance: 40000,
      payments: [{ id: 'y1', receipt: 'R-1', amount: 20000, method: 'upi', at: '2026-12-20T09:00:00Z' }],
      created_at: '2026-12-20T09:00:00Z',
    },
  });
  await show(<BillPage id="b1" />);
  expect(await screen.findByText('Balance due')).toBeTruthy();
  expect(screen.getByText('₹400')).toBeTruthy();
  expect(screen.getByText('₹200 · UPI · 20 Dec · R-1')).toBeTruthy();
  expect(screen.getByText(/front desk/)).toBeTruthy();
});
