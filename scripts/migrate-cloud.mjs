import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { cloudSnapshot } from './cloud-snapshot.mjs';
import { createBackup } from '../backend/backup.mjs';

const desktop = resolve(process.argv[2] || '');
if (!process.argv[2]) throw new Error('Provide the authoritative Desktop Nyumba folder');
const configuration = JSON.parse(
  readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
);
const origin = configuration.vars.PUBLIC_ORIGIN;
if (!/^https:\/\/[^/]+\.workers\.dev$/.test(origin))
  throw new Error('Check the explicitly configured Cloudflare destination');
const secrets = JSON.parse(
  readFileSync(new URL('../work/cloud-secrets.json', import.meta.url), 'utf8'),
);
if (!secrets.MIGRATION_TOKEN) throw new Error('A temporary migration secret is required');
const request = async (path, body) => {
  const response = await fetch(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + secrets.MIGRATION_TOKEN,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || 'Migration request failed (' + response.status + ')');
  return result;
};
const health = await fetch(origin + '/api/health', {
  redirect: 'error',
  signal: AbortSignal.timeout(30000),
});
if (!health.ok || (await health.json()).service !== 'Nyumba')
  throw new Error('Destination did not identify itself as Nyumba');
const db = new DatabaseSync(join(desktop, 'data', 'nyumba.sqlite'), { readOnly: true });
try {
  const backup = await createBackup(
    db,
    join(desktop, 'backups', 'before-cloud-migration-' + Date.now() + '.nyb'),
    readFileSync(join(desktop, 'data', '.backup-key'), 'utf8').trim(),
  );
  let snapshot, source;
  db.exec('BEGIN');
  try {
    snapshot = cloudSnapshot(db);
    source = {
      landlords: db.prepare('SELECT COUNT(*) n FROM landlords').get().n,
      payments: db.prepare('SELECT COUNT(*) n FROM payments').get().n,
      receipts: db.prepare('SELECT COUNT(*) n FROM receipts').get().n,
      receipt_hash: createHash('sha256')
        .update(JSON.stringify(db.prepare('SELECT id,snapshot FROM receipts ORDER BY id').all()))
        .digest('hex'),
    };
    const documents = db
      .prepare("SELECT COUNT(*) n FROM tenant_documents WHERE status='active'")
      .get().n;
    if (documents)
      throw new Error('Existing private documents need a separate file migration before cutover');
  } finally {
    db.exec('ROLLBACK');
  }
  const existing = await request('/_migration/status');
  if (!existing.landlords) await request('/_migration/import', snapshot);
  const target = await request('/_migration/status');
  for (const field of ['landlords', 'payments', 'receipts', 'receipt_hash'])
    if (target[field] !== source[field])
      throw new Error('Hosted data verification mismatch: ' + field + '. Do not cut over.');
  console.log(
    JSON.stringify({
      migrated: true,
      destination: origin,
      backup: backup.path,
      counts: { landlords: target.landlords, payments: target.payments, receipts: target.receipts },
      immutable_receipts_verified: true,
    }),
  );
} finally {
  db.close();
}
