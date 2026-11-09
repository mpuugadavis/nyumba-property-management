import { randomUUID, createHash } from 'node:crypto';
import { integrationError as fail, integrationSchema } from './integrations.mjs';
import { storageUsage, R2_FREE_BYTES } from './storage-policy.mjs';

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export function storageConfigured(env = process.env) {
  return Boolean(
    env.R2_ACCOUNT_ID &&
    /^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID) &&
    env.R2_BUCKET &&
    env.R2_ACCESS_KEY_ID &&
    env.R2_SECRET_ACCESS_KEY,
  );
}
export function r2Storage(env = process.env) {
  if (!storageConfigured(env)) return null;
  let adapter;
  const load = async () => {
    if (!adapter) {
      const sdk = await import('@aws-sdk/client-s3');
      const client = new sdk.S3Client({
        region: 'auto',
        endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
        maxAttempts: 2,
      });
      adapter = { sdk, client };
    }
    return adapter;
  };
  return {
    async put(key, bytes, type) {
      const { sdk, client } = await load();
      await client.send(
        new sdk.PutObjectCommand({
          Bucket: env.R2_BUCKET,
          Key: key,
          Body: bytes,
          ContentType: type,
        }),
      );
    },
    async get(key) {
      const { sdk, client } = await load();
      const object = await client.send(
        new sdk.GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }),
      );
      if (Number(object.ContentLength) > MAX_DOCUMENT_BYTES)
        throw fail('Stored document exceeds the permitted size', 502);
      const chunks = [];
      let size = 0;
      for await (const chunk of object.Body) {
        size += chunk.length;
        if (size > MAX_DOCUMENT_BYTES)
          throw fail('Stored document exceeds the permitted size', 502);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    },
    async delete(key) {
      const { sdk, client } = await load();
      await client.send(new sdk.DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
    },
  };
}
export function validateDocument(body) {
  if (body.consent !== true)
    throw fail(
      'Confirm that the tenant agreed to storing this document for tenancy administration',
    );
  if (
    typeof body.name !== 'string' ||
    !body.name.trim() ||
    body.name.length > 160 ||
    /[\x00-\x1f\x7f/\\]/.test(body.name)
  )
    throw fail('Use a valid document file name');
  if (!['id_front', 'id_back', 'tenant_photo', 'tenancy_document'].includes(body.kind))
    throw fail('Choose a document purpose');
  if (
    typeof body.content_base64 !== 'string' ||
    body.content_base64.length > Math.ceil(MAX_DOCUMENT_BYTES / 3) * 4 ||
    body.content_base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(body.content_base64)
  )
    throw fail('Invalid document data or document exceeds 5 MB');
  const bytes = Buffer.from(body.content_base64, 'base64');
  if (bytes.toString('base64') !== body.content_base64) throw fail('Invalid document encoding');
  if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES)
    throw fail('Documents must be between 1 byte and 5 MB');
  const signatures = {
    'image/jpeg': bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    'image/png': bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'application/pdf': bytes.subarray(0, 5).toString() === '%PDF-',
  };
  if (!signatures[body.content_type])
    throw fail('Only genuine JPG, PNG or PDF documents are accepted');
  return { bytes, name: body.name.trim(), type: body.content_type, kind: body.kind };
}
export class TenantDocuments {
  constructor(ledger, { storage = r2Storage() } = {}) {
    integrationSchema(ledger);
    this.ledger = ledger;
    this.storage = storage;
    this.available = Boolean(storage);
  }
  requireStorage() {
    if (!this.available)
      throw fail('Private document storage has not been configured by the operator.', 503);
  }
  publicRecord(row) {
    return {
      id: row.id,
      tenant_id: row.tenant_id,
      name: row.name,
      content_type: row.content_type,
      size: row.size,
      kind: row.kind,
      status: row.status,
      created_at: row.created_at,
    };
  }
  owned(owner, id) {
    const row = this.ledger.one(
      "SELECT * FROM tenant_documents WHERE id=? AND owner_id=? AND status!='deleted'",
      id,
      owner,
    );
    if (!row) throw fail('Document not found', 404);
    return row;
  }
  list(owner, tenant) {
    this.ledger.owned('tenants', tenant, owner);
    return this.ledger
      .all(
        "SELECT * FROM tenant_documents WHERE owner_id=? AND tenant_id=? AND status!='deleted' ORDER BY created_at DESC",
        owner,
        tenant,
      )
      .map((row) => this.publicRecord(row));
  }
  usage(owner) {
    return storageUsage(this.ledger, owner, this.storage?.kind || 'private-storage');
  }
  async upload(owner, tenant, body) {
    this.requireStorage();
    this.ledger.owned('tenants', tenant, owner);
    const file = validateDocument(body);
    const id = randomUUID(),
      key = `${this.storage.prefix || ''}tenant-documents/${createHash('sha256').update(owner).digest('hex')}/${tenant}/${id}`;
    this.ledger.transaction(() => {
      const quota = this.usage(owner);
      if (file.bytes.length > quota.remaining)
        throw fail(
          'This upload exceeds your document storage allowance. Delete unneeded documents before uploading.',
          409,
        );
      const total = this.ledger.one(
        "SELECT COALESCE(SUM(size),0) n FROM tenant_documents WHERE status!='deleted'",
      ).n;
      if (total + file.bytes.length > R2_FREE_BYTES)
        throw fail('Shared free storage capacity is full. Contact support.', 409);
      this.ledger.run(
        'INSERT INTO tenant_documents(id,owner_id,tenant_id,name,content_type,size,object_key,kind,status,consent_notice) VALUES(?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        tenant,
        file.name,
        file.type,
        file.bytes.length,
        key,
        file.kind,
        'uploading',
        'Tenant consent confirmed by landlord for tenancy administration',
      );
    });
    try {
      await this.storage.put(key, file.bytes, file.type);
      this.ledger.run("UPDATE tenant_documents SET status='active' WHERE id=?", id);
    } catch {
      this.ledger.run("UPDATE tenant_documents SET status='deletion_pending' WHERE id=?", id);
      try {
        await this.storage.delete(key);
        this.ledger.run(
          "UPDATE tenant_documents SET status='deleted',deleted_at=datetime('now') WHERE id=?",
          id,
        );
      } catch {}
      throw fail('Document upload failed. Any unfinished upload is marked for cleanup.', 503);
    }
    this.ledger.audit(owner, 'tenant.document.upload', tenant, {
      document_id: id,
      kind: file.kind,
    });
    return this.publicRecord(this.owned(owner, id));
  }
  async download(owner, id) {
    this.requireStorage();
    const row = this.owned(owner, id);
    if (row.status !== 'active') throw fail('Document is not available', 409);
    let bytes;
    try {
      bytes = await this.storage.get(row.object_key);
    } catch {
      throw fail('Document storage is temporarily unavailable', 503);
    }
    if (bytes.length !== row.size)
      throw fail('Stored document size does not match its verified record. Contact support.', 503);
    this.ledger.audit(owner, 'tenant.document.download', row.tenant_id, { document_id: id });
    return { bytes, name: row.name, type: row.content_type };
  }
  async delete(owner, id) {
    this.requireStorage();
    const row = this.owned(owner, id);
    this.ledger.run("UPDATE tenant_documents SET status='deletion_pending' WHERE id=?", id);
    this.ledger.audit(owner, 'tenant.document.delete_requested', row.tenant_id, {
      document_id: id,
    });
    try {
      await this.storage.delete(row.object_key);
    } catch {
      throw fail(
        'Storage deletion failed. The document remains marked for deletion; retry to finish.',
        503,
      );
    }
    this.ledger.run(
      "UPDATE tenant_documents SET status='deleted',deleted_at=datetime('now') WHERE id=?",
      id,
    );
    this.ledger.audit(owner, 'tenant.document.deleted', row.tenant_id, { document_id: id });
    return { ok: true };
  }
}
