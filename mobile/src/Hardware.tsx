import React, { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Card, Txt, Choices, Btn } from './ui';
export const PAPER_KEY = 'nyumba.receipt.paper';
export default function Hardware() {
  const [paper, setPaper] = useState('A4'),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    SecureStore.getItemAsync(PAPER_KEY)
      .then((v) => {
        if (v && ['A4', '58mm', '80mm'].includes(v)) setPaper(v);
      })
      .catch(() => setMessage('Choose your paper size before printing.'));
  }, []);
  const test = async (share = false) => {
    setBusy(true);
    setMessage('');
    try {
      const width = paper === '58mm' ? 164.4 : paper === '80mm' ? 226.8 : 595.28;
      const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><style>@page{margin:0}body{font-family:Arial,sans-serif;margin:${paper === 'A4' ? '17mm' : paper === '58mm' ? '5mm' : '4mm'};color:black}h1{font-size:16pt}p{font-size:10pt;line-height:1.5}.box{width:20mm;height:20mm;border:1pt solid black}</style></head><body><h1>NYUMBA PRINTER TEST</h1><p><strong>NOT A RENT RECEIPT</strong></p><p>Paper: ${paper}</p><p>ABCDEFGHIJKLMNOPQRSTUVWXYZ<br/>0123456789</p><div class="box"></div><p>Square: 20 mm x 20 mm at actual size.<br/>Check alignment, readable text and paper width.</p><p>No rent record has been created.</p></body></html>`;
      const pdf = await Print.printToFileAsync({
        html,
        width,
        height: paper === 'A4' ? 841.89 : 400,
      });
      if (share) {
        if (!(await Sharing.isAvailableAsync())) throw Error('File sharing is unavailable.');
        await Sharing.shareAsync(pdf.uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Open the printer test PDF in your printer app',
        });
      } else {
        await Print.printAsync({ uri: pdf.uri });
        setMessage(
          'Print dialog opened. Select a compatible printer and the matching paper size. Opening the dialog does not confirm that paper was printed.',
        );
      }
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Txt big>Printer and receipt setup</Txt>
      <Choices
        label="Default receipt paper"
        value={paper}
        options={['A4', '58mm', '80mm'].map((v) => ({ value: v, label: v }))}
        onChange={async (v: string) => {
          try {
            await SecureStore.setItemAsync(PAPER_KEY, v);
            setPaper(v);
            setMessage('Default paper size saved on this phone.');
          } catch {
            setMessage('Could not save the paper size.');
          }
        }}
      />
      <Txt>
        Print through Android’s printer dialog. Connect your USB or Wi-Fi printer, or pair your
        Bluetooth printer in the phone settings, and enable the manufacturer’s compatible print
        service.
      </Txt>
      <Txt muted>
        Some Bluetooth thermal printers require their own printer app and cannot appear in Android’s
        print dialog. Share the PDF to that app where supported. Direct Bluetooth/USB device drivers
        depend on the printer model.
      </Txt>
      <Btn disabled={busy} onPress={() => test(false)}>
        Print a test page
      </Btn>
      <Btn secondary disabled={busy} onPress={() => test(true)}>
        Share test PDF to a printer app
      </Btn>
      {!!message && <Txt>{message}</Txt>}
      <Txt muted>
        Printer detection and physical print results must be checked with your actual printer. The
        test page does not create a cash record.
      </Txt>
    </Card>
  );
}
