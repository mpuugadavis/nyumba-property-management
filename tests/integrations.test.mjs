import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { Ledger } from '../backend/ledger.mjs';
import { brevoMailer, WhatsAppReceipts } from '../backend/integrations.mjs';
import { TenantDocuments, validateDocument } from '../backend/documents.mjs';
import { receiptPdf } from '../backend/pdf.mjs';

const env = {
  WHATSAPP_ACCESS_TOKEN: 'test-token',
  WHATSAPP_PHONE_NUMBER_ID: '123',
  WHATSAPP_GRAPH_VERSION: 'v99.0',
  WHATSAPP_TEMPLATE_NAME: 'rent_receipt',
  WHATSAPP_TEMPLATE_LANGUAGE: 'en',
  WHATSAPP_APP_SECRET: 'test-secret',
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify',
};
function setup() {
  const l = new Ledger();
  l.run(
    'INSERT INTO landlords(id,email,name,phone,password_hash,created_at) VALUES(?,?,?,?,?,?)',
    'owner',
    'owner@example.test',
    'Landlord',
    '+256700000000',
    'unused',
    new Date().toISOString(),
  );
  const tenant = l.create('owner', 'tenants', { name: 'Tenant', phone: '+256700000001' }).id;
  return { l, tenant };
}
test('Brevo uses private API key and only accepts an actual provider message id', async () => {
  const calls = [];
  const mail = brevoMailer(
    {
      BREVO_API_KEY: 'secret',
      MAIL_FROM: 'sender@example.test',
      PUBLIC_ORIGIN: 'https://example.test',
    },
    async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => ({ messageId: 'abc' }) };
    },
  );
  assert.equal(
    (await mail({ to: 'recipient@example.test', subject: 'Subject', text: 'Body' })).status,
    'submitted',
  );
  assert.equal(calls[0].options.headers['api-key'], 'secret');
  assert.equal(JSON.parse(calls[0].options.body).textContent, 'Body');
  const rejected = brevoMailer(
    {
      BREVO_API_KEY: 'secret',
      MAIL_FROM: 'sender@example.test',
      PUBLIC_ORIGIN: 'https://example.test',
    },
    async () => ({ ok: true, json: async () => ({}) }),
  );
  await assert.rejects(
    () => rejected({ to: 'recipient@example.test', text: 'Body' }),
    /unavailable/,
  );
});
test('WhatsApp uploads PDF bytes then sends document template once per stable request, signed webhook tracks delivery', async () => {
  const { l } = setup();
  const calls = [];
  const receipt = { id: 'receipt', number: 'A001', issued: new Date().toISOString(), remaining: 0 };
  const expectedPdf = await receiptPdf(receipt);
  l.receipt = () => receipt;
  const whatsapp = new WhatsAppReceipts(l, {
    env,
    pdf: async () => expectedPdf,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () =>
          url.endsWith('/media') ? { id: 'media-id' } : { messages: [{ id: 'wamid.1' }] },
      };
    },
  });
  const body = { to: '+256700000001', consent: true, request_key: randomUUID() };
  const result = await whatsapp.send('owner', 'receipt', body);
  assert.equal(result.status, 'submitted');
  assert.deepEqual(Buffer.from(await calls[0].options.body.get('file').arrayBuffer()), expectedPdf);
  assert.equal(
    JSON.parse(calls[1].options.body).template.components[0].parameters[0].document.id,
    'media-id',
  );
  await whatsapp.send('owner', 'receipt', body);
  assert.equal(calls.length, 2);
  await assert.rejects(
    () => whatsapp.send('owner', 'receipt', { ...body, to: '+256700000002' }),
    /another receipt or number/,
  );
  const raw = Buffer.from(
    JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '123' },
                statuses: [{ id: 'wamid.1', status: 'delivered', timestamp: '1' }],
              },
            },
          ],
        },
      ],
    }),
  );
  assert.throws(() => whatsapp.webhook(raw, 'sha256=' + '0'.repeat(64)), /signature/);
  const signature =
    'sha256=' + createHmac('sha256', env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  whatsapp.webhook(raw, signature);
  whatsapp.webhook(raw, signature);
  assert.equal(l.one('SELECT status FROM whatsapp_outbox').status, 'delivered');
  assert.equal(l.one('SELECT COUNT(*) AS n FROM whatsapp_events').n, 1);
  l.db.close();
});
test('unknown WhatsApp submission is never automatically retried', async () => {
  const { l } = setup();
  l.receipt = () => ({ id: 'r', number: 'A001' });
  let calls = 0;
  const whatsapp = new WhatsAppReceipts(l, {
    env,
    pdf: async () => Buffer.from('%PDF-test'),
    fetcher: async (url) => {
      calls++;
      if (url.endsWith('/media')) return { ok: true, json: async () => ({ id: 'm' }) };
      throw Error('Connection lost');
    },
  });
  const body = { to: '+256700000001', consent: true, request_key: randomUUID() };
  await assert.rejects(() => whatsapp.send('owner', 'r', body), /unknown/);
  assert.equal((await whatsapp.send('owner', 'r', body)).status, 'unknown');
  assert.equal(calls, 2);
  l.db.close();
});
test('private documents validate signatures, isolate owners, audit access and retain deletion failures', async () => {
  const { l, tenant } = setup();
  const objects = new Map();
  let deletionFails = false;
  const storage = {
    put: async (k, b) => objects.set(k, b),
    get: async (k) => objects.get(k),
    delete: async (k) => {
      if (deletionFails) throw Error('offline');
      objects.delete(k);
    },
  };
  const docs = new TenantDocuments(l, { storage });
  const body = {
    name: 'id.pdf',
    content_type: 'application/pdf',
    kind: 'id_front',
    consent: true,
    content_base64: Buffer.from('%PDF-1.7\nidentity').toString('base64'),
  };
  assert.throws(() => validateDocument({ ...body, content_type: 'image/png' }), /genuine/);
  assert.throws(() => validateDocument({ ...body, name: '../id.pdf' }), /file name/);
  const result = await docs.upload('owner', tenant, body);
  assert.equal(result.status, 'active');
  assert.equal('object_key' in result, false);
  await assert.rejects(() => docs.download('other-owner', result.id), /not found/);
  assert.equal((await docs.download('owner', result.id)).bytes.toString(), '%PDF-1.7\nidentity');
  deletionFails = true;
  await assert.rejects(() => docs.delete('owner', result.id), /deletion failed/);
  assert.equal(docs.list('owner', tenant)[0].status, 'deletion_pending');
  await assert.rejects(() => docs.download('owner', result.id), /not available/);
  deletionFails = false;
  await docs.delete('owner', result.id);
  assert.equal(docs.list('owner', tenant).length, 0);
  assert.equal(objects.size, 0);
  l.db.close();
});
