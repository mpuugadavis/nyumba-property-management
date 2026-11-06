import PDFDocument from 'pdfkit';

const money = (value) =>
  `UGX ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(value || 0)}`;
const printable = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .slice(0, 5000);

function collect(document) {
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    document.on('data', (chunk) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
  });
  return result;
}

export async function receiptPdf(receipt, paper = 'A4') {
  if (!['A4', '58mm', '80mm'].includes(paper))
    throw Object.assign(new Error('Choose A4, 58mm or 80mm paper'), { status: 400 });
  const thermal = paper !== 'A4',
    compact = paper === 'A4' && Boolean(receipt.tenant_access),
    width = paper === '58mm' ? 164.4 : 226.8,
    margin = thermal ? (paper === '58mm' ? 14.2 : 12) : 48;
  const document = new PDFDocument({
    size: thermal ? [width, 1800] : 'A4',
    margin,
    bufferPages: true,
    info: {
      Title: 'Cash rent receipt ' + receipt.number,
      Author: receipt.estate_name || receipt.landlord || 'Nyumba',
    },
  });
  const result = collect(document),
    contentWidth = document.page.width - 2 * margin;
  const watermark = () => {
    const x = document.x,
      y = document.y,
      font = document._font?.name || 'Helvetica',
      fontSize = document._fontSize || 12;
    const centerX = document.page.width / 2;
    const centerY = thermal ? 260 : document.page.height / 2;
    const size = thermal ? 34 : 100;
    document.save();
    document.rotate(-30, { origin: [centerX, centerY] });
    document.font('Helvetica-Bold').fontSize(size).fillColor('#e6edeb');
    const textWidth = document.widthOfString('Nyumba');
    document.text('Nyumba', centerX - textWidth / 2, centerY - size / 2, { lineBreak: false });
    document.restore();
    // PDF save/restore does not restore PDFKit's text state during a page break.
    document.font(font).fontSize(fontSize);
    document.x = x;
    document.y = y;
  };
  watermark();
  document.on('pageAdded', watermark);
  const line = (value, size = thermal ? 9 : 11, bold = false, options = {}) => {
    document
      .fillColor('#183338')
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .text(printable(value), { width: contentWidth, lineGap: 3, ...options });
  };
  const field = (label, value, bold = false) => {
    document.moveDown(compact ? (receipt.rate_schedule ? 0.25 : 0.4) : 0.65);
    document
      .fillColor('#687b7c')
      .font('Helvetica-Bold')
      .fontSize(thermal ? 7 : 9)
      .text(printable(label), { width: contentWidth, lineGap: 2 });
    document.moveDown(0.25);
    line(value, thermal ? 9 : compact ? 11 : 12, bold);
  };
  line(receipt.estate_name || receipt.landlord || 'Nyumba', thermal ? 17 : 26, true, {
    align: 'center',
  });
  document.moveDown(0.5);
  line(
    receipt.opening_balance_settlement ? 'OPENING ARREARS RECEIPT' : 'CASH RENT RECEIPT',
    thermal ? 10 : 13,
    true,
    { align: 'center' },
  );
  document.moveDown(0.6);
  line('Receipt No. ' + receipt.number, thermal ? 8 : 10, false, { align: 'center' });
  document.moveDown(0.6);
  document
    .moveTo(margin, document.y)
    .lineTo(document.page.width - margin, document.y)
    .strokeColor('#dce4df')
    .stroke();
  if (receipt.correction)
    field('CORRECTED ORIGINAL', receipt.correction.reason + ' - see replacement receipt.');
  if (receipt.reversal) field('HISTORICAL RECORD', receipt.reversal.reason);
  field('Cash received from', receipt.tenant_name, true);
  field('Property / rental unit', receipt.property + ' / ' + receipt.unit);
  field('Amount received', money(receipt.amount), true);
  field('Amount in words', receipt.amount_words);
  field('Payment date', receipt.payment_date);
  const start = receipt.period_start || receipt.allocations?.[0]?.period_start,
    end = receipt.period_end || receipt.allocations?.at(-1)?.period_end;
  field(
    receipt.opening_balance_settlement ? 'Historical opening period' : 'Rental period',
    start && end ? start + ' to ' + end : 'Advance rent credit',
  );
  field(
    receipt.opening_balance_settlement
      ? 'Tracking starts (no coverage extension)'
      : 'Coverage end date',
    end || 'Not allocated to a rental period',
  );
  if (receipt.rate_schedule)
    field(
      'Applicable monthly rent',
      receipt.rate_schedule
        .map(
          (rate) =>
            rate.period_start +
            ' to ' +
            rate.period_end +
            ': ' +
            money(rate.monthly_rate) +
            ' per month',
        )
        .join('\n'),
    );
  field(
    receipt.opening_balance_settlement
      ? 'Remaining rent balance'
      : 'Balance for this rental period',
    receipt.remaining === 0 ? 'Nil' : money(receipt.remaining),
    true,
  );
  if (receipt.credit > 0) field('Advance rent credit', money(receipt.credit));
  if (receipt.notes) field('Notes', receipt.notes);
  if (receipt.tenant_access) {
    field('Tenant account reference', receipt.tenant_access.account_ref);
    if (receipt.tenant_access.code) {
      field('Private one-use setup code', receipt.tenant_access.code, true);
      field(
        'Set up tenant access',
        (receipt.tenant_access.url
          ? 'Open Nyumba or visit ' + receipt.tenant_access.url + '. '
          : 'Open Nyumba. ') +
          'Choose Tenant, enter this code and create your password. Keep this code private. Expires ' +
          receipt.tenant_access.expires_at.slice(0, 10) +
          '.',
      );
    } else
      field(
        'Tenant access',
        receipt.tenant_access.activated
          ? 'Account activated. Sign in with your account reference and password.'
          : 'Ask your landlord for a new setup code.',
      );
  }
  if (document.y + (thermal ? 90 : 120) > document.page.height - margin) document.addPage();
  document.moveDown(thermal ? 3 : compact ? 2.5 : 4);
  document
    .moveTo(margin, document.y)
    .lineTo(margin + Math.min(contentWidth, 260), document.y)
    .strokeColor('#687b7c')
    .stroke();
  document.moveDown(0.5);
  line("Landlord's signature", thermal ? 8 : 10);
  document.moveDown(0.8);
  line('Signing date: ____________________', thermal ? 8 : 10);
  document.moveDown(1.3);
  line('Issued by ' + receipt.landlord + ' | ' + receipt.landlord_phone, thermal ? 7 : 9, false, {
    align: 'center',
  });
  document.moveDown(0.4);
  line('Cash received and recorded. Keep this receipt for your records.', thermal ? 7 : 9, false, {
    align: 'center',
  });
  document.moveDown(0.4);
  line('Powered by Nyumba', thermal ? 7 : 8, false, { align: 'center' });
  if (thermal) {
    const used = Math.min(document.page.height, Math.max(300, document.y + margin));
    document.page.dictionary.data.MediaBox = [
      0,
      document.page.height - used,
      document.page.width,
      document.page.height,
    ];
  }
  document.end();
  return result;
}

export async function reportPdf(report, title = 'Nyumba rent report') {
  const document = new PDFDocument({
    size: 'A4',
    margin: 45,
    info: { Title: title, Author: 'Nyumba' },
  });
  const result = collect(document);
  document.font('Helvetica-Bold').fontSize(25).text('Nyumba');
  document.fontSize(17).text(title).moveDown();
  document
    .font('Helvetica')
    .fontSize(10)
    .text(`Period: ${report.from || 'All dates'} to ${report.to || 'Today'}`)
    .moveDown();
  for (const [key, value] of Object.entries(report.summary || {}))
    document
      .text(
        `${key === 'cash' ? 'Rent collected by payment date' : key.replaceAll('_', ' ')}: ${money(value)}`,
      )
      .moveDown(0.35);
  if (report.collection)
    document
      .text(
        `Rent records: ${report.collection.records} | Units with collections: ${report.collection.units}`,
      )
      .moveDown();
  document.moveDown().font('Helvetica-Bold').text('Manually recorded rent received').moveDown();
  for (const payment of report.payments || []) {
    const snapshot = payment.snapshot || payment;
    if (document.y > document.page.height - 100) document.addPage();
    document
      .font('Helvetica-Bold')
      .text(
        `${snapshot.payment_date || payment.payment_date} - ${printable(snapshot.tenant_name || '')} - ${money(snapshot.amount ?? payment.amount)}`,
      );
    document
      .font('Helvetica')
      .fontSize(9)
      .text(
        printable(
          `${snapshot.property || ''} / ${snapshot.unit || ''} | Receipt ${snapshot.number || payment.receipt_number || ''}`,
        ),
      );
    if (payment.reversed)
      document.text('Historical reversed record: excluded from valid cash totals.');
    if (payment.corrected)
      document.text('Corrected record: original retained and excluded from valid cash totals.');
    document.moveDown(0.6);
  }
  document
    .fontSize(9)
    .text(
      'Nyumba records money received outside the system; this report does not process payments.',
    );
  document.end();
  return result;
}

export async function printerTestPdf(paper = 'A4') {
  if (!['A4', '58mm', '80mm'].includes(paper))
    throw Object.assign(new Error('Choose A4, 58mm or 80mm paper'), { status: 400 });
  const thermal = paper !== 'A4',
    width = paper === '58mm' ? 164.4 : 226.8;
  const doc = new PDFDocument({
    size: thermal ? [width, 350] : 'A4',
    margin: thermal ? (paper === '58mm' ? 14.2 : 12) : 48,
  });
  const result = collect(doc);
  doc
    .font('Helvetica-Bold')
    .fontSize(thermal ? 12 : 20)
    .text('Nyumba printer alignment')
    .moveDown();
  doc
    .fontSize(thermal ? 9 : 13)
    .text('NOT A RENT RECEIPT')
    .moveDown();
  doc
    .font('Helvetica')
    .fontSize(thermal ? 8 : 11)
    .text('Paper: ' + paper)
    .moveDown()
    .text('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    .text('0123456789')
    .moveDown();
  doc.rect(doc.x, doc.y, (20 * 72) / 25.4, (20 * 72) / 25.4).stroke();
  doc.y += (20 * 72) / 25.4 + 12;
  doc
    .text('Square: 20 mm x 20 mm at actual size.')
    .moveDown()
    .text('Check alignment, text and paper width. No rent record has been created.');
  doc.end();
  return result;
}

// Software purchase receipts never include tenant, property or identity-document data.
export async function purchaseReceiptPdf(r) {
  const document = new PDFDocument({
    size: 'A4',
    margin: 52,
    info: { Title: 'Nyumba purchase receipt ' + r.number, Author: 'Nyumba' },
  });
  const result = collect(document);
  document.fillColor('#102e35').font('Helvetica-Bold').fontSize(27).text('Nyumba');
  document
    .moveDown(0.5)
    .fontSize(17)
    .text(
      r.mode === 'test' ? 'TEST PURCHASE RECEIPT — NO MONEY RECEIVED' : 'SOFTWARE PURCHASE RECEIPT',
    );
  document.moveDown().font('Helvetica').fontSize(10).fillColor('#526970').text(printable(r.number));
  document.moveDown(2);
  const fields = [
    ['Customer', r.buyer],
    ['Package', r.package],
    [
      'Purchase type',
      r.kind === 'lifetime'
        ? 'One-time Lifetime purchase'
        : r.kind === 'sms'
          ? 'SMS credits'
          : 'Subscription',
    ],
    ['Amount', money(r.amount)],
    ['Date', String(r.date).slice(0, 10)],
    ['Payment reference', r.reference],
    ['Status', r.current_status || r.status],
    ...(r.period_start ? [['Billing period', r.period_start + ' to ' + r.period_end]] : []),
    ...(r.founding ? [['Customer status', 'Founding Customer']] : []),
  ];
  for (const [label, value] of fields) {
    document.font('Helvetica-Bold').fillColor('#526970').text(label);
    document
      .moveDown(0.25)
      .font('Helvetica')
      .fontSize(12)
      .fillColor('#102e35')
      .text(printable(value));
    document.moveDown(1);
  }
  document
    .fontSize(10)
    .fillColor('#526970')
    .text(
      r.kind === 'lifetime'
        ? 'No recurring software subscription renewal. SMS top-ups are optional.'
        : 'This receipt covers Nyumba software or SMS credits. It is separate from tenant rent receipts.',
    );
  if (r.mode === 'test')
    document
      .moveDown()
      .text('This test transaction does not activate a real license or purchase real SMS credits.');
  document.end();
  return result;
}
