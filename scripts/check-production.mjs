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
check('Email server and sender configured', process.env.SMTP_HOST && process.env.MAIL_FROM);
console.log(JSON.stringify({ ready: checks.every((item) => item.passed), checks }, null, 2));
if (checks.some((item) => !item.passed)) process.exitCode = 1;
