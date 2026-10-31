import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { receiptPdf } from './pdf.mjs';

export const integrationError = (message, status = 400) =>
  Object.assign(new Error(message), { status });
const digest = (value) => createHash('sha256').update(value).digest('hex');
export function integrationSchema(ledger) {
  ledger.db.exec(
    ledger.schemas?.integration ||
      readFileSync(new URL('./integration-schema.sql', import.meta.url), 'utf8'),
  );
}
export function brevoMailer(env = process.env, fetcher = fetch) {
  if (!env.BREVO_API_KEY || !env.MAIL_FROM || !env.PUBLIC_ORIGIN) return null;
  return async ({ to, subject, text, html }) => {
    try {
      const response = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          'api-key': env.BREVO_API_KEY,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { email: env.MAIL_FROM, name: env.MAIL_FROM_NAME || 'Nyumba' },
          to: [{ email: to }],
          subject,
          ...(html ? { htmlContent: html } : { textContent: text }),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.messageId) throw new Error('Not accepted');
      return { status: 'submitted', id: result.messageId };
    } catch {
      throw integrationError(
        'Email service is unavailable. Please try again later or contact the system operator.',
        503,
      );
    }
  };
}
export function whatsappConfig(env = process.env) {
  const available = Boolean(
    env.WHATSAPP_ACCESS_TOKEN &&
    /^\d+$/.test(env.WHATSAPP_PHONE_NUMBER_ID || '') &&
    /^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_VERSION || '') &&
    /^[a-z0-9_]+$/.test(env.WHATSAPP_TEMPLATE_NAME || '') &&
    /^en(?:_US|_GB)?$/.test(env.WHATSAPP_TEMPLATE_LANGUAGE || '') &&
    env.WHATSAPP_APP_SECRET &&
    env.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
  );
  return { available };
}
export function whatsappNumber(value) {
  const phone = String(value || '').replace(/[ ()-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(phone))
    throw integrationError('Enter an international WhatsApp number, for example +256700000000');
  return phone;
}
export class WhatsAppReceipts {
  constructor(ledger, { env = process.env, fetcher = fetch, pdf = receiptPdf } = {}) {
    integrationSchema(ledger);
    this.ledger = ledger;
    this.env = env;
    this.fetcher = fetcher;
    this.pdf = pdf;
    this.available = whatsappConfig(env).available;
  }
  publicRecord(row) {
    return {
      id: row.id,
      request_key: row.request_key,
      status: row.status,
      to: row.recipient,
      error_code: row.error_code,
    };
  }
  async send(owner, receiptId, body) {
    if (!this.available)
      throw integrationError(
        'WhatsApp receipt sending has not been configured by the operator.',
        503,
      );
    if (body.consent !== true)
      throw integrationError('Confirm the tenant agreed to receive this receipt on WhatsApp');
    const to = whatsappNumber(body.to);
    if (!/^[\w-]{16,100}$/.test(body.request_key || ''))
      throw integrationError('A stable receipt sending request key is required');
    const receipt = this.ledger.receipt(owner, receiptId);
    const payloadHash = digest(JSON.stringify([receiptId, to]));
    const existing = this.ledger.one(
      'SELECT * FROM whatsapp_outbox WHERE owner_id=? AND request_key=?',
      owner,
      body.request_key,
    );
    if (existing) {
      if (existing.payload_hash !== payloadHash)
        throw integrationError('This sending request belongs to another receipt or number', 409);
      return this.publicRecord(existing);
    }
    const id = randomUUID();
    this.ledger.run(
      'INSERT INTO whatsapp_outbox(id,owner_id,receipt_id,request_key,payload_hash,recipient,status) VALUES(?,?,?,?,?,?,?)',
      id,
      owner,
      receiptId,
      body.request_key,
      payloadHash,
      to,
      'preparing',
    );
    const set = (status, providerId = null, errorCode = null) =>
      this.ledger.run(
        "UPDATE whatsapp_outbox SET status=?,provider_id=?,error_code=?,updated_at=datetime('now') WHERE id=?",
        status,
        providerId,
        errorCode,
        id,
      );
    const endpoint = `https://graph.facebook.com/${this.env.WHATSAPP_GRAPH_VERSION}/${this.env.WHATSAPP_PHONE_NUMBER_ID}`;
    const headers = { Authorization: `Bearer ${this.env.WHATSAPP_ACCESS_TOKEN}` };
    let submitting = false;
    try {
      const bytes = await this.pdf(receipt);
      const filename = `Nyumba-${String(receipt.number).replace(/[^a-zA-Z0-9-]/g, '')}.pdf`;
      const form = new FormData();
      form.set('messaging_product', 'whatsapp');
      form.set('type', 'application/pdf');
      form.set('file', new Blob([bytes], { type: 'application/pdf' }), filename);
      const upload = await this.fetcher(`${endpoint}/media`, {
        method: 'POST',
        headers,
        body: form,
        signal: AbortSignal.timeout(30000),
      });
      const media = await upload.json();
      if (!upload.ok || !media.id) {
        set('failed', null, 'media_upload_failed');
        throw integrationError('WhatsApp could not accept the PDF upload', 503);
      }
      set('submitting');
      submitting = true;
      const response = await this.fetcher(`${endpoint}/messages`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: to.slice(1),
          type: 'template',
          template: {
            name: this.env.WHATSAPP_TEMPLATE_NAME,
            language: { code: this.env.WHATSAPP_TEMPLATE_LANGUAGE },
            components: [
              {
                type: 'header',
                parameters: [{ type: 'document', document: { id: media.id, filename } }],
              },
            ],
          },
          biz_opaque_callback_data: id,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        set('failed', null, 'provider_rejected');
        submitting = false;
        throw integrationError(
          'WhatsApp rejected this receipt. Ask the operator to check the template and number.',
          503,
        );
      }
      if (!result.messages?.[0]?.id) throw new Error('Unknown response');
      set('submitted', result.messages[0].id);
      submitting = false;
      this.ledger.audit(owner, 'receipt.whatsapp.submitted', receiptId, { outbox_id: id });
    } catch (error) {
      if (submitting) set('unknown', null, 'submission_outcome_unknown');
      else if (!error.status) set('failed', null, 'provider_unavailable');
      if (error.status) throw error;
      throw integrationError(
        submitting
          ? 'The sending outcome is unknown. Do not resend; ask the operator to reconcile the request.'
          : 'WhatsApp is temporarily unavailable.',
        503,
      );
    }
    return this.publicRecord(this.ledger.one('SELECT * FROM whatsapp_outbox WHERE id=?', id));
  }
  verifyChallenge(url) {
    if (
      !this.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ||
      url.searchParams.get('hub.mode') !== 'subscribe' ||
      url.searchParams.get('hub.verify_token') !== this.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN
    )
      throw integrationError('Webhook verification denied', 403);
    return url.searchParams.get('hub.challenge') || '';
  }
  webhook(raw, signature) {
    if (!this.env.WHATSAPP_APP_SECRET || !/^sha256=[a-f0-9]{64}$/.test(signature || ''))
      throw integrationError('Invalid webhook signature', 403);
    const expected = createHmac('sha256', this.env.WHATSAPP_APP_SECRET).update(raw).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex')))
      throw integrationError('Invalid webhook signature', 403);
    const body = JSON.parse(raw);
    this.ledger.transaction(() => {
      for (const entry of body.entry || [])
        for (const change of entry.changes || []) {
          if (String(change.value?.metadata?.phone_number_id) !== this.env.WHATSAPP_PHONE_NUMBER_ID)
            continue;
          for (const status of change.value?.statuses || []) {
            if (!['sent', 'delivered', 'read', 'failed'].includes(status.status)) continue;
            const eventId = digest(JSON.stringify([status.id, status.status, status.timestamp]));
            if (this.ledger.one('SELECT id FROM whatsapp_events WHERE id=?', eventId)) continue;
            this.ledger.run('INSERT INTO whatsapp_events(id) VALUES(?)', eventId);
            const row = this.ledger.one(
              "SELECT * FROM whatsapp_outbox WHERE provider_id=? OR (id=? AND status IN ('submitting','unknown'))",
              status.id,
              status.biz_opaque_callback_data || '',
            );
            if (!row) continue;
            const ranks = {
              preparing: 0,
              submitting: 0,
              unknown: 0,
              submitted: 1,
              sent: 2,
              failed: 2,
              delivered: 3,
              read: 4,
            };
            if ((ranks[status.status] || 0) >= (ranks[row.status] || 0)) {
              this.ledger.run(
                "UPDATE whatsapp_outbox SET status=?,provider_id=?,error_code=?,updated_at=datetime('now') WHERE id=?",
                status.status,
                status.id,
                status.status === 'failed' ? 'delivery_failed' : null,
                row.id,
              );
              this.ledger.audit(row.owner_id, 'receipt.whatsapp.status', row.receipt_id, {
                outbox_id: row.id,
                status: status.status,
              });
            }
          }
        }
    });
    return { ok: true };
  }
}
