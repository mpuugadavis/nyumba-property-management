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
  const thermal = paper !== 'A4';
  const width = paper === '58mm' ? 164.4 : 226.8;
  const margin = thermal ? 10 : 48;
  const document = new PDFDocument({
    size: thermal ? [width, 1800] : 'A4',
    margin,
    info: {
      Title: `Nyumba rent receipt ${receipt.number}`,
      Author: 'Nyumba',
      Subject: 'Manually recorded rent received',
    },
    autoFirstPage: true,
    bufferPages: true,
  });
  const result = collect(document);
  const body = thermal ? 8 : 11;
  const line = (value, options = {}) => {
    document
      .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(options.size || body)
      .text(printable(value), { width: document.page.width - margin * 2, lineGap: 3, ...options });
    document.moveDown(0.4);
  };
  line('Nyumba', { bold: true, size: thermal ? 21 : 30, align: 'center' });
  line('Your Properties. Your Peace of Mind.', { size: thermal ? 7 : 10, align: 'center' });
  line('RENT RECEIPT', { bold: true, size: thermal ? 12 : 17, align: 'center' });
  if (receipt.reversal)
    line(`HISTORICAL REVERSED RECORD: ${receipt.reversal.reason}`, { bold: true });
  if (receipt.correction)
    line(
      `CORRECTED RECORD - ${receipt.correction.reason}. Replacement receipt: ${receipt.correction.replacement_receipt_id}`,
      { bold: true },
    );
  if (receipt.amendment || receipt.superseded)
    line('HISTORICAL RECORD - see the recorded amendment.', { bold: true });
  line(receipt.landlord, { bold: true });
  line(receipt.landlord_phone);
  line(`${receipt.property} - ${receipt.address}, ${receipt.district}`);
  line(`Receipt number: ${receipt.number}`);
  line(
    `Issued (Kampala): ${new Intl.DateTimeFormat('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(receipt.issued))}`,
  );
  line(`Actual payment date: ${receipt.payment_date}`);
  line(`Tenant name: ${receipt.tenant_name}`, { bold: true });
  line(`Property / room: ${receipt.property} / ${receipt.unit}`);
  line(`Amount paid: ${money(receipt.amount)}`, { bold: true, size: thermal ? 12 : 17 });
  line(receipt.amount_words);
  if (receipt.months_covered)
    line(
      `Rent period: ${receipt.months_covered} month(s) at ${money(receipt.monthly_rate)} per month`,
    );
  if (receipt.period_start && receipt.period_end) {
    line(`Period paid for: ${receipt.period_start} to ${receipt.period_end}`, { bold: true });
    line(`Period ends on: ${receipt.period_end}`);
  } else {
    for (const allocation of receipt.allocations || [])
      line(
        `Period: ${allocation.period_start} to ${allocation.period_end} - ${money(allocation.amount)}`,
      );
  }
  line('The period end is when the next rent period begins.', { size: thermal ? 7 : 9 });
  line(`Balance: ${receipt.remaining === 0 ? 'Nil' : money(receipt.remaining)}`, {
    bold: true,
    size: thermal ? 11 : 14,
  });
  if (receipt.portfolio_remaining !== undefined)
    line(`Total portfolio rent outstanding for this rental: ${money(receipt.portfolio_remaining)}`);
  line(`Advance credit: ${money(receipt.credit)}`);
  if (receipt.notes) line(`Notes: ${receipt.notes}`);
  line('Method: Cash. Manually recorded after receipt outside Nyumba.', { size: thermal ? 7 : 9 });
  // Deliberately reserve a physical handwritten signing area; no signature image.
  const blockHeight = thermal ? 95 : 125;
  if (document.y + blockHeight > document.page.height - margin) document.addPage();
  document.moveDown(thermal ? 3 : 4);
  const y = document.y;
  document
    .moveTo(margin, y)
    .lineTo(document.page.width - margin, y)
    .stroke();
  document.moveDown(0.7);
  line("Landlord's signature", { size: body });
  line('Signing date: ______________________', { size: body });
  line('Keep this receipt for your records.', { size: thermal ? 7 : 9, align: 'center' });
  if (thermal) {
    // Crop the final roll page to its used length while preserving PDFKit's
    // top-origin transform. Do not feed hundreds of millimetres of blank paper.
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
    document.text(`${key.replaceAll('_', ' ')}: ${money(value)}`).moveDown(0.35);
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
