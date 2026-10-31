// The deployed ledger receives durable storage explicitly. Local Node keeps node:sqlite.
export class DatabaseSync {
  constructor() {
    throw new Error('Use the durable SQLite adapter in hosted mode');
  }
}
export function backup() {
  throw new Error('Use hosted export/recovery for the cloud database');
}
