export function cloudSnapshot(db) {
  const excluded = new Set(['sessions', 'account_tokens', 'auth_limits']);
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)
    .filter((n) => /^[a-z][a-z0-9_]*$/i.test(n) && !excluded.has(n) && !n.startsWith('cloud_'));
  const selected = new Set(names),
    visiting = new Set(),
    done = new Set(),
    order = [];
  function visit(name) {
    if (done.has(name)) return;
    if (visiting.has(name)) throw new Error('Cyclic migration dependencies');
    visiting.add(name);
    for (const row of db.prepare(`PRAGMA foreign_key_list(${name})`).all())
      if (selected.has(row.table)) visit(row.table);
    visiting.delete(name);
    done.add(name);
    order.push(name);
  }
  for (const name of names) visit(name);
  return {
    version: 1,
    tables: order.map((name) => {
      const columns = db
        .prepare(`PRAGMA table_info(${name})`)
        .all()
        .map((r) => r.name);
      return {
        name,
        columns,
        rows: db
          .prepare(`SELECT * FROM ${name}`)
          .all()
          .map((row) => columns.map((c) => row[c])),
      };
    }),
  };
}
