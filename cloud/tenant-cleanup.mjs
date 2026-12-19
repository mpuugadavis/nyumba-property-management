const TARGET_EMAIL = 'hajaranal17@gmail.com';

export async function purgeTenantDataForTarget(ledger, files) {
  const marker = 'one-time-purge-hajaranal17-tenant-data-v1';
  ledger.db.exec(
    'CREATE TABLE IF NOT EXISTS maintenance_tasks(name TEXT PRIMARY KEY, completed_at TEXT NOT NULL, details TEXT NOT NULL)',
  );
  if (ledger.one('SELECT name FROM maintenance_tasks WHERE name=?', marker)) {
    return { skipped: true };
  }

  const owner = ledger.one(
    'SELECT id,email FROM landlords WHERE lower(email)=lower(?)',
    TARGET_EMAIL,
  );
  if (!owner) return { skipped: true, reason: 'target account not found' };

  const beforeProperties = ledger.one(
    'SELECT COUNT(*) n FROM properties WHERE owner_id=?',
    owner.id,
  ).n;
  const beforeUnits = ledger.one(
    'SELECT COUNT(*) n FROM units WHERE owner_id=?',
    owner.id,
  ).n;
  const tenants = ledger.all('SELECT id FROM tenants WHERE owner_id=?', owner.id);
  const tenantIds = tenants.map((row) => row.id);

  const documents = tenantIds.length
    ? ledger.all(
        \`SELECT id,object_key FROM tenant_documents WHERE owner_id=? AND tenant_id IN (\${tenantIds.map(() => '?').join(',')})\`,
        owner.id,
        ...tenantIds,
      )
    : [];

  for (const doc of documents) {
    try {
      await files.delete(doc.object_key);
    } catch {
      throw new Error('Tenant document cleanup failed; no database rows were deleted');
    }
  }

  ledger.transaction(() => {
    const tenancyIds = tenantIds.length
      ? ledger.all(
          \`SELECT id FROM tenancies WHERE owner_id=? AND tenant_id IN (\${tenantIds.map(() => '?').join(',')})\`,
          owner.id,
          ...tenantIds,
        ).map((row) => row.id)
      : [];

    const paymentIds = tenancyIds.length
      ? ledger.all(
          \`SELECT id FROM payments WHERE owner_id=? AND tenancy_id IN (\${tenancyIds.map(() => '?').join(',')})\`,
          owner.id,
          ...tenancyIds,
        ).map((row) => row.id)
      : [];

    const chargeIds = tenancyIds.length
      ? ledger.all(
          \`SELECT id FROM charges WHERE owner_id=? AND tenancy_id IN (\${tenancyIds.map(() => '?').join(',')})\`,
          owner.id,
          ...tenancyIds,
        ).map((row) => row.id)
      : [];

    if (paymentIds.length) {
      const qs = paymentIds.map(() => '?').join(',');
      ledger.run(`DELETE FROM reconciliation_issues WHERE payment_id IN (${qs})`, ...paymentIds);
      ledger.run(`DELETE FROM record_notes WHERE payment_id IN (${qs})`, ...paymentIds);
      ledger.run(`DELETE FROM payment_corrections WHERE original_payment_id IN (${qs}) OR replacement_payment_id IN (${qs})`, ...paymentIds);
      ledger.db.exec('DROP TRIGGER IF EXISTS immutable_payment_update; DROP TRIGGER IF EXISTS immutable_payment_delete; DROP TRIGGER IF EXISTS immutable_receipt_update; DROP TRIGGER IF EXISTS immutable_receipt_delete; DROP TRIGGER IF EXISTS immutable_allocation_update; DROP TRIGGER IF EXISTS immutable_allocation_delete; DROP TRIGGER IF EXISTS immutable_reversal_update; DROP TRIGGER IF EXISTS immutable_reversal_delete;');
      ledger.run(`DELETE FROM reversals WHERE payment_id IN (${qs})`, ...paymentIds);
      ledger.run(`DELETE FROM receipts WHERE payment_id IN (${qs})`, ...paymentIds);
      ledger.run(`DELETE FROM allocations WHERE payment_id IN (${qs})`, ...paymentIds);
      ledger.run(`DELETE FROM payments WHERE id IN (${qs})`, ...paymentIds);
      ledger.db.exec(`CREATE TRIGGER IF NOT EXISTS immutable_payment_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'Payments are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_payment_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'Payments are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_receipt_update BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT,'Receipts are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_receipt_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'Receipts are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_allocation_update BEFORE UPDATE ON allocations BEGIN SELECT RAISE(ABORT,'Allocations are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_allocation_delete BEFORE DELETE ON allocations BEGIN SELECT RAISE(ABORT,'Allocations are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_reversal_update BEFORE UPDATE ON reversals BEGIN SELECT RAISE(ABORT,'Reversals are immutable'); END;
        CREATE TRIGGER IF NOT EXISTS immutable_reversal_delete BEFORE DELETE ON reversals BEGIN SELECT RAISE(ABORT,'Reversals are immutable'); END;`);
    }

    if (chargeIds.length) {
      const qs = chargeIds.map(() => '?').join(',');
      ledger.run(\`DELETE FROM notifications WHERE charge_id IN (\${qs})\`, ...chargeIds);
      ledger.run(\`DELETE FROM opening_balances WHERE charge_id IN (\${qs})\`, ...chargeIds);
      ledger.run(\`DELETE FROM charge_voids WHERE charge_id IN (\${qs})\`, ...chargeIds);
      ledger.db.exec('DROP TRIGGER IF EXISTS immutable_charge_update; DROP TRIGGER IF EXISTS immutable_charge_delete;');
      ledger.run(\`DELETE FROM charges WHERE id IN (\${qs})\`, ...chargeIds);
      ledger.db.exec(
        \`CREATE TRIGGER IF NOT EXISTS immutable_charge_update BEFORE UPDATE ON charges BEGIN SELECT RAISE(ABORT,'Charges are immutable'); END;
         CREATE TRIGGER IF NOT EXISTS immutable_charge_delete BEFORE DELETE ON charges BEGIN SELECT RAISE(ABORT,'Charges are immutable'); END;\`,
      );
    }

    if (tenancyIds.length) {
      const qs = tenancyIds.map(() => '?').join(',');
      ledger.run(\`DELETE FROM deposit_deletions WHERE event_id IN (SELECT id FROM deposit_events WHERE tenancy_id IN (\${qs}))\`, ...tenancyIds);
      ledger.db.exec('DROP TRIGGER IF EXISTS immutable_deposit_update; DROP TRIGGER IF EXISTS immutable_deposit_delete;');
      ledger.run(\`DELETE FROM deposit_events WHERE tenancy_id IN (\${qs})\`, ...tenancyIds);
      ledger.db.exec(
        \`CREATE TRIGGER IF NOT EXISTS immutable_deposit_update BEFORE UPDATE ON deposit_events BEGIN SELECT RAISE(ABORT,'Deposit entries are immutable'); END;
         CREATE TRIGGER IF NOT EXISTS immutable_deposit_delete BEFORE DELETE ON deposit_events BEGIN SELECT RAISE(ABORT,'Deposit entries are immutable'); END;\`,
      );
      ledger.run(\`DELETE FROM opening_balances WHERE tenancy_id IN (\${qs})\`, ...tenancyIds);
      ledger.run(\`DELETE FROM rent_rates WHERE tenancy_id IN (\${qs})\`, ...tenancyIds);
      ledger.run(\`DELETE FROM tenancies WHERE id IN (\${qs})\`, ...tenancyIds);
    }

    if (tenantIds.length) {
      const qs = tenantIds.map(() => '?').join(',');
      ledger.run(\`DELETE FROM sms_batch_items WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM sms_optouts WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM sms_auto_attempts WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_sessions WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_invitations WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_accounts WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_delete_codes WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_lifecycle WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenant_documents WHERE tenant_id IN (\${qs})\`, ...tenantIds);
      ledger.run(\`DELETE FROM tenants WHERE id IN (\${qs}) AND owner_id=?\`, ...tenantIds, owner.id);
    }

    ledger.run('DELETE FROM whatsapp_outbox WHERE owner_id=?', owner.id);

    const afterProperties = ledger.one(
      'SELECT COUNT(*) n FROM properties WHERE owner_id=?',
      owner.id,
    ).n;
    const afterUnits = ledger.one(
      'SELECT COUNT(*) n FROM units WHERE owner_id=?',
      owner.id,
    ).n;
    if (afterProperties !== beforeProperties || afterUnits !== beforeUnits)
      throw new Error('Safety check failed: property or unit count changed');

    ledger.run(
      'INSERT INTO maintenance_tasks VALUES(?,?,?)',
      marker,
      new Date().toISOString(),
      JSON.stringify({
        owner_id: owner.id,
        tenant_count_removed: tenantIds.length,
        properties_preserved: beforeProperties,
        units_preserved: beforeUnits,
      }),
    );
  });

  return {
    completed: true,
    owner_id: owner.id,
    tenant_count_removed: tenantIds.length,
    properties_preserved: beforeProperties,
    units_preserved: beforeUnits,
  };
}
