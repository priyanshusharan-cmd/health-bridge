import type { InvoiceStatus, LabOrder } from '../../lib/types';

/** What the stages of a test and of a bill are called, on paper and on every screen. */
export const ORDER_WORD: Record<LabOrder['status'], string> = {
  ordered: 'Sample not taken yet',
  collected: 'In the laboratory',
  resulted: 'Being checked',
  released: 'Ready',
  cancelled: 'Cancelled',
};

export const PAYMENT_METHOD: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  insurance: 'Insurance',
  other: 'Other',
  refund: 'Refund',
};

export const INVOICE_WORD: Record<InvoiceStatus, string> = {
  open: 'Due',
  part_paid: 'Part paid',
  paid: 'Paid',
  void: 'Void',
};
