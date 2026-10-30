// Synthetic fixtures only, for visual receipt QA. No landlord database is opened.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { receiptPdf } from '../backend/pdf.mjs';

const target = resolve(process.argv[2] || 'work/pdf-qa');
await mkdir(target, { recursive: true });
const receipt = {
  number: 'NY-QA-EXAMPLE-001',
  issued: '2026-10-30T12:00:00Z',
  payment_date: '2026-10-30',
  landlord: 'Example Landlord',
  landlord_phone: '+256 700 000 000',
  property: 'Example Court',
  address: 'Example Road',
  district: 'Wakiso',
  tenant_name: 'Synthetic Tenant With A Long Name For Layout Verification',
  unit: 'A1',
  amount: 100000,
  amount_words: 'One hundred thousand Ugandan shillings only',
  period_start: '2026-11-30',
  period_end: '2026-12-30',
  remaining: 200000,
  portfolio_remaining: 200000,
  credit: 0,
  allocations: [],
  notes:
    'SYNTHETIC EXAMPLE ONLY. This receipt tests wrapping, dates, balances and the blank handwritten landlord signature area.',
};
for (const paper of ['A4', '58mm', '80mm']) {
  const output = join(target, `receipt-${paper}.pdf`);
  await writeFile(output, await receiptPdf(receipt, paper));
  console.log(output);
}
