import { PasswordInput } from './password-input';
import React, { useState } from 'react';
import { AdminDashboard } from './admin';
async function post(path: string, body: Record<string, string>) {
  const r = await fetch('/api/admin/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const p = await r.json();
  if (!r.ok) throw Error(p.error || 'Unable to complete request');
  return p;
}
export function AdminWorkspace({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="admin-only-shell">
      <a className="workspace-skip" href="#admin-content">
        Skip to content
      </a>
      <header className="topbar">
        <strong>Nyumba · Administration</strong>
        <button className="secondary" onClick={onLogout}>
          Sign out
        </button>
      </header>
      <main className="admin-main" id="admin-content" tabIndex={-1}>
        <div className="page-heading">
          <div>
            <span className="eyebrow">SYSTEM ADMINISTRATION</span>
            <h1>Your system, at a glance.</h1>
            <p className="muted">Manage accounts, service health and recovery.</p>
          </div>
        </div>
        <AdminDashboard onSessionExpired={onLogout} />
      </main>
    </div>
  );
}
export function AdminOfflineRecovery({ onVerified }: { onVerified: () => Promise<void> }) {
  const [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <details style={{ marginTop: 24 }}>
      <summary>Lost access to your email? Use a saved recovery code</summary>
      <p className="muted">
        Enter one unused offline recovery code and your account password. Each code works once.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await post('recovery/use', { password, code });
            setPassword('');
            setCode('');
            await onVerified();
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <label>
          Account password
          <PasswordInput
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <label>
          Offline recovery code
          <input
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
        </label>
        <button className="primary" disabled={busy}>
          Recover administrator access
        </button>
      </form>
    </details>
  );
}
export function AdminRecoverySettings() {
  const [password, setPassword] = useState(''),
    [email, setEmail] = useState(''),
    [code, setCode] = useState(''),
    [codes, setCodes] = useState<string[]>([]),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false);
  async function run(path: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await post(path, { password, email, code });
      if (result.codes) {
        setCodes(result.codes);
        setNotice('Save these codes now. Replacing them invalidates every previous code.');
      }
      if (path === 'email/request') {
        setSent(true);
        setNotice(
          'A verification code was sent to the new email. Your current email remains until confirmation.',
        );
      }
      if (result.sign_in_required) {
        setPassword('');
        window.location.reload();
      } else setPassword('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          'Nyumba administrator recovery codes\nKeep private and store outside your email. Each code works once with your password.\n\n' +
            codes.join('\n'),
        ],
        { type: 'text/plain' },
      ),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nyumba-admin-recovery-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="panel admin-section" style={{ marginBottom: 24 }}>
      <h2>Account recovery and email</h2>
      <p className="muted">
        Create offline codes before losing access to your email. Keep them in a secure place outside
        that email account. Your password is also required. If both the password and email are lost,
        these codes alone cannot sign you in.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <label>
        Current administrator password
        <PasswordInput
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button
        className="secondary"
        disabled={busy || !password}
        onClick={() => void run('recovery/codes')}
      >
        Create or replace offline recovery codes
      </button>
      {codes.length > 0 && (
        <div>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{codes.join('\n')}</pre>
          <button className="secondary" onClick={download}>
            Download recovery codes
          </button>
          <button className="link" onClick={() => setCodes([])}>
            Hide codes
          </button>
        </div>
      )}
      <h3>Change administrator email</h3>
      <p className="muted">
        Verify the new address before it replaces your current address. You will then sign in again
        using the new email.
      </p>
      <label>
        New email address
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button
        className="secondary"
        disabled={busy || !password || !email}
        onClick={() => void run('email/request')}
      >
        Send code to new email
      </button>
      {sent && (
        <>
          <label>
            8-digit email-change code
            <input
              inputMode="numeric"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={busy || !password || code.length !== 8}
            onClick={() => void run('email/confirm')}
          >
            Confirm new email and sign out
          </button>
        </>
      )}
    </section>
  );
}
