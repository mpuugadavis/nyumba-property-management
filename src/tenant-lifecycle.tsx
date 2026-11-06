import React, { useState } from 'react';
export function TenantDeletion({
  tenant,
  request,
  refresh,
}: {
  tenant: Record<string, any>;
  request: (p: string, b?: Record<string, any>) => Promise<any>;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [code, setCode] = useState(''),
    [sent, setSent] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function run(action: string, body = {}) {
    setBusy(true);
    setError('');
    try {
      await request(`tenants/${tenant.id}/${action}`, body);
      if (action === 'deletion-request') setSent(true);
      else {
        setOpen(false);
        await refresh();
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={open ? 'tenant-deletion is-open' : 'tenant-deletion'}>
      <button
        className={tenant.lifecycle === 'active' ? 'link danger-text' : 'link'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {tenant.lifecycle === 'active'
          ? 'Delete tenant'
          : tenant.lifecycle === 'archived'
            ? 'Deleted tenant options'
            : 'Personal details removed'}
      </button>
      {open && tenant.lifecycle !== 'personal_details_removed' && (
        <div className="info" style={{ display: 'block' }}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {tenant.lifecycle === 'active' ? (
            <>
              <p>
                Remove this tenant from the active list? Their room assignments will end immediately
                and their rooms become vacant. All saved records will be kept. Their tenant portal
                remains accessible for three calendar months.
              </p>
              <button className="secondary" disabled={busy} onClick={() => void run('archive')}>
                Delete from active list
              </button>
            </>
          ) : (
            <>
              <p>
                The tenant is deleted from the active list.{' '}
                {tenant.portal_until
                  ? `Their portal remains accessible until ${tenant.portal_until}.`
                  : 'Their portal access has ended.'}{' '}
                Restoring them does not reopen their previous room assignments. Restore them, or
                confirm removal of contact details and ID uploads using a code sent to your email.
                Removing personal details also ends portal access immediately. Financial records,
                original receipts and audit history remain. Retained backups expire under the backup
                policy.
              </p>
              <button className="secondary" disabled={busy} onClick={() => void run('restore')}>
                Restore tenant
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void run('deletion-request')}
              >
                Send removal code to my email
              </button>
              {sent && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run('deletion-confirm', { code });
                  }}
                >
                  <label>
                    8-digit confirmation code
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{8}"
                      maxLength={8}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      required
                    />
                  </label>
                  <button className="primary" disabled={busy || code.length !== 8}>
                    Confirm personal-detail removal
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
