import React, { useState } from 'react';
import { client, Row, money } from './api';
import { Card, Txt, Btn, Choices, Ui, useUi } from './ui';
import { light } from './theme';
export default function Receipt({ receipt }: { receipt: Row }) {
  const { p } = useUi();
  const [paper, setPaper] = useState('A4'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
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
        <Txt big style={{ fontWeight: '800' }}>
          Nyumba
        </Txt>
        <Txt muted>Your Properties. Your Peace of Mind.</Txt>
        <Txt style={{ fontWeight: '700' }}>RENT RECEIPT</Txt>
        {receipt.correction && (
          <Txt style={{ color: p.danger }}>CORRECTED RECORD: {receipt.correction.reason}</Txt>
        )}
        <Txt>
          {receipt.landlord} · {receipt.landlord_phone}
        </Txt>
        <Txt>
          {receipt.property} · {receipt.address}, {receipt.district}
        </Txt>
        <Txt>Receipt number: {receipt.number}</Txt>
        <Txt>Tenant name: {receipt.tenant_name}</Txt>
        <Txt>Room / unit: {receipt.unit}</Txt>
        <Txt>Payment date: {receipt.payment_date}</Txt>
        <Txt big style={{ fontWeight: '700' }}>
          Amount paid: {money(receipt.amount)}
        </Txt>
        <Txt>{receipt.amount_words}</Txt>
        {receipt.months_covered != null && (
          <Txt>
            Rent: {receipt.months_covered} month(s) at {money(receipt.monthly_rate)} per month
          </Txt>
        )}
        <Txt>
          Period paid for: {receipt.period_start} to {receipt.period_end}
        </Txt>
        <Txt style={{ fontWeight: '700' }}>
          Balance: {receipt.remaining === 0 ? 'Nil' : money(receipt.remaining)}
        </Txt>
        <Txt muted>Total outstanding for this rental: {money(receipt.portfolio_remaining)}</Txt>
        <Txt>Advance credit: {money(receipt.credit)}</Txt>
        {!!receipt.notes && <Txt>Notes: {receipt.notes}</Txt>}
        <Txt style={{ marginTop: 30 }}>________________________________</Txt>
        <Txt>Landlord’s signature</Txt>
        <Txt>Signing date: _____________________</Txt>
        <Txt muted>Manually recorded after money was received outside Nyumba.</Txt>
      </Card>
      <Card>
        <Choices
          label="PDF paper size"
          value={paper}
          onChange={setPaper}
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
