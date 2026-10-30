import { DatabaseSync } from 'node:sqlite';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBackup } from '../backend/backup.mjs';

const data = resolve(process.env.NYUMBA_DATA_DIR || 'data');
const directory = process.env.BACKUP_DIR;
if (!directory || !process.env.BACKUP_KEY)
  throw new Error('Set BACKUP_DIR and BACKUP_KEY before creating an encrypted backup');
const db = new DatabaseSync(join(data, 'nyumba.sqlite'), { readOnly: true });
try {
  const output = join(
    resolve(directory),
    `nyumba-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}.nyb`,
  );
  const result = await createBackup(db, output, process.env.BACKUP_KEY);
  console.log(JSON.stringify(result, null, 2));
} finally {
  db.close();
}
