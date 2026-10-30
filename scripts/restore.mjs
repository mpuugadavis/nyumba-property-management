import { restoreBackup } from '../backend/backup.mjs';

const [source, destination] = process.argv.slice(2);
if (!source || !destination || !process.env.BACKUP_KEY) {
  throw new Error(
    'Usage: node scripts/restore.mjs backup.nyb NEW-database-path.sqlite (with BACKUP_KEY set). Stop the application before switching it to a restored database.',
  );
}
const result = await restoreBackup(source, destination, process.env.BACKUP_KEY);
console.log(JSON.stringify(result, null, 2));
