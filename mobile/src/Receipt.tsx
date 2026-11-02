import React, { useState, useEffect } from 'react';
import * as SecureStore from 'expo-secure-store';
import { PAPER_KEY } from './Hardware';
import { client, Row, money } from './api';
import { Card, Txt, Btn, Choices, Ui, useUi } from './ui';
import { light } from './theme';
export default function Receipt({ receipt }: { receipt: Row }) {
  const { p } = useUi();
  const allocations = receipt.allocations || [];
  const periodStart = receipt.period_start || allocations[0]?.period_start;
  const periodEnd = receipt.period_end || allocations[allocations.length - 1]?.period_end;
  const [paper, setPaper] = useState('A4'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    SecureStore.getItemAsync(PAPER_KEY)
      .then((v) => {
        if (v && ['A4', '58mm', '80mm'].includes(v)) setPaper(v);
      })
      .catch(() => {});
  }, []);
  const share = async (print = false) => {
    setBusy(true);
    setError('');
    try {
      await client.file(
        '/api/receipts/' + receipt.id + '/pdf?paper=' + paper,
        'nyumba-' + receipt.number + '.pdf',
        'application/pdf',
        print,
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Ui.Provider value={{ p: light, t: (s) => s }}>
      <Card>
        <Txt big style={{ fontWeight: '800', textAlign: 'center' }}>
          {receipt.estate_name || receipt.landlord}
        </Txt>
        <Txt style={{ fontWeight: '700', textAlign: 'center' }}>CASH RENT RECEIPT</Txt>
        <Txt muted>Receipt No. {receipt.number}</Txt>
        {receipt.correction && <Txt>Corrected original: {receipt.correction.reason}</Txt>}
        <Txt muted>Cash received from</Txt>
        <Txt style={{ fontWeight: '700' }}>{receipt.tenant_name}</Txt>
        <Txt muted>Property / rental unit</Txt>
        <Txt>
          {receipt.property} / {receipt.unit}
        </Txt>
        <Txt muted>Amount received</Txt>
        <Txt big>{money(receipt.amount)}</Txt>
        <Txt muted>Amount in words</Txt>
        <Txt>{receipt.amount_words}</Txt>
        <Txt muted>Payment date</Txt>
        <Txt>{receipt.payment_date}</Txt>
        <Txt muted>Rental period</Txt>
        <Txt>
          {periodStart && periodEnd
            ? periodStart + ' to ' + periodEnd
            : 'Advance rent credit - no rental period allocated'}
        </Txt>
        <Txt muted>Coverage end date</Txt>
        <Txt>{periodEnd || 'Not allocated to a rental period'}</Txt>
        {receipt.months_covered != null && (
          <Txt>
            {receipt.rate_schedule
              ? receipt.months_covered + ' month(s); scheduled rent rates apply'
              : receipt.months_covered +
                ' month(s) at ' +
                money(receipt.monthly_rate) +
                ' per month'}
          </Txt>
        )}
        <Txt style={{ fontWeight: '700' }}>
          Balance for this period: {receipt.remaining === 0 ? 'Nil' : money(receipt.remaining)}
        </Txt>
        {receipt.credit > 0 && <Txt>Advance rent credit: {money(receipt.credit)}</Txt>}
        {!!receipt.notes && <Txt>Notes: {receipt.notes}</Txt>}
        <Txt style={{ marginTop: 28 }}>Landlord’s signature: __________________</Txt>
        <Txt>Signing date: __________________</Txt>
        <Txt muted>
          Issued by {receipt.landlord} · {receipt.landlord_phone}
        </Txt>
        <Txt muted>Powered by Nyumba</Txt>
      </Card>
      <Card>
        <Choices
          label="PDF paper size"
          value={paper}
          onChange={(v: string) => {
            setPaper(v);
            void SecureStore.setItemAsync(PAPER_KEY, v).catch(() => {});
          }}
          options={['A4', '58mm', '80mm'].map((value) => ({ value, label: value }))}
        />
        <Btn disabled={busy} onPress={() => share()}>
          Share PDF on WhatsApp
        </Btn>
        <Btn secondary disabled={busy} onPress={() => share(true)}>
          Print PDF
        </Btn>
        <Txt muted>
          Choose WhatsApp, select the tenant and press Send. No API messages or automatic
          forwarding. Normal internet/data costs apply. Closing the share dialog is not proof of
          delivery.
        </Txt>
        {!!error && <Txt style={{ color: p.danger }}>{error}</Txt>}
      </Card>
    </Ui.Provider>
  );
}
