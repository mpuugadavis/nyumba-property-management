import './load-env.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { backupKey } from '../backend/backup.mjs';

const checks = [];
const check = (name, passed) => checks.push({ name, passed: Boolean(passed) });
check('Built frontend', existsSync(resolve('dist/index.html')));
check('HTTPS PUBLIC_ORIGIN', /^https:\/\/[^/]+$/.test(process.env.PUBLIC_ORIGIN || ''));
check('Persistent data directory configured', process.env.NYUMBA_DATA_DIR);
check('Off-device or separately mounted backup directory configured', process.env.BACKUP_DIR);
try {
  backupKey(process.env.BACKUP_KEY);
  check('Valid backup encryption key', true);
} catch {
  check('Valid backup encryption key', false);
}
check(
  'Brevo API or SMTP server and sender configured',
  (process.env.BREVO_API_KEY || process.env.SMTP_HOST) && process.env.MAIL_FROM,
);
if (
  [
    'WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_GRAPH_VERSION',
    'WHATSAPP_TEMPLATE_NAME',
    'WHATSAPP_APP_SECRET',
    'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
  ].some((key) => process.env[key])
) {
  const { whatsappConfig } = await import('../backend/integrations.mjs');
  check(
    'Complete WhatsApp template, version and webhook configuration',
    whatsappConfig(process.env).available,
  );
}
if (
  ['R2_BUCKET', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].some(
    (key) => process.env[key],
  )
) {
  const { storageConfigured } = await import('../backend/documents.mjs');
  check('Complete private R2 storage configuration', storageConfigured(process.env));
}
console.log(JSON.stringify({ ready: checks.every((item) => item.passed), checks }, null, 2));
if (checks.some((item) => !item.passed)) process.exitCode = 1;
