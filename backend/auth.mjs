import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { hash, text } from './ledger.mjs';
import { brevoMailer } from './integrations.mjs';

export function configuredMailer(env = process.env, fetcher = fetch) {
  return brevoMailer(env, fetcher) || smtpMailer(env);
}

const derive = promisify(scrypt);
const WINDOW_MS = 15 * 60 * 1000;
const SESSION_MS = 8 * 60 * 60 * 1000;
const dummyHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw fail('Use a password between 12 and 128 characters');
  }
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}

export async function verifyPassword(password, encoded = dummyHash) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [salt, key] = encoded.split(':');
  const expected = Buffer.from(key || '', 'hex');
  const actual = await derive(password, salt || 'invalid', 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function smtpMailer(env = process.env) {
  if (!env.SMTP_HOST || !env.MAIL_FROM || !env.PUBLIC_ORIGIN) return null;
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true',
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
  return async (message) => {
    try {
      const result = await transport.sendMail({ from: env.MAIL_FROM, ...message });
      if (!result.accepted?.length)
        throw fail('Email provider did not accept the message. Try again later.', 503);
    } catch {
      throw fail(
        'Email service is unavailable. Please try again later or contact the system operator.',
        503,
      );
    }
  };
}

export class Accounts {
  constructor(ledger, options = {}) {
    this.ledger = ledger;
    this.origin = options.origin || '';
    this.secureCookies = Boolean(options.secureCookies);
    this.requireVerification = Boolean(options.requireEmailVerification);
    this.sendMail = options.sendMail || null;
    ledger.db.exec(
      ledger.schemas?.security ||
        readFileSync(new URL('./security-schema.sql', import.meta.url), 'utf8'),
    );
    const columns = ledger.all('PRAGMA table_info(landlords)');
    if (!columns.some((column) => column.name === 'email_verified')) {
      ledger.db.exec('ALTER TABLE landlords ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
    }
    ledger.db.exec(`CREATE TABLE IF NOT EXISTS account_access (
      owner_id TEXT PRIMARY KEY REFERENCES landlords(id),
      status TEXT NOT NULL CHECK(status IN ('active','suspended')),
      reason TEXT NOT NULL, updated_by TEXT NOT NULL REFERENCES landlords(id), updated_at TEXT NOT NULL);`);
  }

  cookie(token, clear = false) {
    return `nyumba_session=${clear ? '' : token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : SESSION_MS / 1000}${this.secureCookies ? '; Secure' : ''}`;
  }

  limit(action, ip, email = '') {
    const now = Date.now();
    const keys = [
      [`${action}:ip:${ip}`, 30],
      ...(email ? [[`${action}:email:${email.toLowerCase()}`, 15]] : []),
    ];
    this.ledger.transaction(() => {
      this.ledger.run('DELETE FROM auth_limits WHERE window_start < ?', now - WINDOW_MS * 2);
      for (const [raw, maximum] of keys) {
        const key = hash(raw);
        const previous = this.ledger.one('SELECT * FROM auth_limits WHERE key_hash=?', key);
        const active = previous && previous.window_start > now - WINDOW_MS;
        const attempts = active ? previous.attempts + 1 : 1;
        if (attempts > maximum) throw fail('Too many attempts. Try again in 15 minutes.', 429);
        this.ledger.run(
          'INSERT INTO auth_limits VALUES (?,?,?) ON CONFLICT(key_hash) DO UPDATE SET window_start=excluded.window_start,attempts=excluded.attempts',
          key,
          active ? previous.window_start : now,
          attempts,
        );
      }
    });
  }

  email(value) {
    const email = text(value, 'Email', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail('Enter a valid email address');
    return email;
  }

  publicProfile(owner) {
    return this.ledger.one(
      'SELECT l.id,l.email,l.name,l.phone,l.email_verified,COALESCE(e.estate_name,l.name) estate_name FROM landlords l LEFT JOIN estate_profiles e ON e.owner_id=l.id WHERE l.id=?',
      owner,
    );
  }

  createSession(owner) {
    if (this.isSuspended(owner))
      throw fail('This account is suspended. Contact the system administrator.', 403);
    const token = randomBytes(32).toString('hex');
    this.ledger.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    this.ledger.run(
      'INSERT INTO sessions VALUES (?,?,?)',
      hash(token),
      owner,
      Date.now() + SESSION_MS,
    );
    return token;
  }

  session(cookie = '') {
    const token = cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('nyumba_session='))
      ?.slice(15);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const saved = this.ledger.one(
      'SELECT * FROM sessions WHERE token_hash=? AND expires_at>?',
      hash(token),
      Date.now(),
    );
    return saved && !this.isSuspended(saved.owner_id) ? { ...saved, tokenHash: hash(token) } : null;
  }

  isSuspended(owner) {
    return (
      this.ledger.one('SELECT status FROM account_access WHERE owner_id=?', owner)?.status ===
      'suspended'
    );
  }

  issueToken(owner, purpose) {
    const token =
      purpose === 'reset'
        ? String(randomInt(10000000, 100000000))
        : randomBytes(32).toString('hex');
    const identity =
      purpose === 'reset'
        ? this.ledger.one('SELECT email FROM landlords WHERE id=?', owner).email + ':' + token
        : token;
    this.ledger.transaction(() => {
      this.ledger.run(
        'DELETE FROM account_tokens WHERE expires_at < ? OR (owner_id=? AND purpose=?)',
        Date.now(),
        owner,
        purpose,
      );
      this.ledger.run(
        'INSERT INTO account_tokens VALUES (?,?,?,?,?)',
        hash(identity),
        owner,
        purpose,
        Date.now() + (purpose === 'verify' ? 24 * 60 * 60 * 1000 : 30 * 60 * 1000),
        new Date().toISOString(),
      );
    });
    return token;
  }

  async register(body, ip) {
    const email = this.email(body.email);
    this.limit('register', ip, email);
    if (this.requireVerification && !this.sendMail)
      throw fail('Account email verification is not configured. Contact the system operator.', 503);
    if (this.ledger.one('SELECT id FROM landlords WHERE email=?', email))
      throw fail('Unable to register with these details');
    const encoded = await passwordHash(body.password);
    const user = {
      id: randomUUID(),
      email,
      name: text(body.name, 'Name'),
      phone: text(body.phone, 'Telephone', 30),
      estate_name: text(body.estate_name || body.name, 'Estate name', 160),
    };
    this.ledger.transaction(() => {
      this.ledger.run(
        'INSERT INTO landlords(id,email,name,phone,password_hash,created_at,email_verified) VALUES (?,?,?,?,?,?,?)',
        user.id,
        email,
        user.name,
        user.phone,
        encoded,
        new Date().toISOString(),
        this.requireVerification ? 0 : 1,
      );
      this.ledger.run(
        'INSERT INTO estate_profiles(owner_id,estate_name) VALUES (?,?)',
        user.id,
        user.estate_name,
      );
      this.ledger.audit(user.id, 'account.register', user.id);
    });
    if (this.requireVerification) {
      await this.sendVerification(user);
      return {
        profile: {
          verification_required: true,
          email,
          message: 'Check your email to verify your account, then sign in.',
        },
      };
    }
    return { profile: this.publicProfile(user.id), token: this.createSession(user.id) };
  }

  async login(body, ip) {
    const email = this.email(body.email);
    this.limit('login', ip, email);
    const user = this.ledger.one('SELECT * FROM landlords WHERE email=?', email);
    if (!(await verifyPassword(body.password, user?.password_hash)) || !user)
      throw fail('Email or password is incorrect', 401);
    if (this.isSuspended(user.id))
      throw fail('This account is suspended. Contact the system administrator.', 403);
    if (this.requireVerification && !user.email_verified)
      throw fail(
        'Verify your email before signing in. You can request another verification email.',
        403,
      );
    this.ledger.audit(user.id, 'account.login', user.id);
    return { profile: this.publicProfile(user.id), token: this.createSession(user.id) };
  }

  async sendVerification(user) {
    const token = this.issueToken(user.id, 'verify');
    await this.sendMail({
      to: user.email,
      subject: 'Verify your Nyumba account',
      text: `Verify your Nyumba account using this link within 24 hours:\n${this.origin}/?verify_token=${token}\n\nIf you did not request an account, ignore this email.`,
    });
  }

  async requestVerification(body, ip) {
    if (!this.sendMail)
      throw fail('Email verification is not configured. Contact the system operator.', 503);
    const email = this.email(body.email);
    this.limit('verify', ip, email);
    const user = this.ledger.one('SELECT * FROM landlords WHERE email=?', email);
    if (user && !user.email_verified) await this.sendVerification(user);
    return {
      message: 'If an unverified account exists, verification instructions have been sent.',
    };
  }

  verifyEmail(token) {
    const saved = this.ledger.one(
      "SELECT * FROM account_tokens WHERE token_hash=? AND purpose='verify' AND expires_at>?",
      hash(text(token, 'Verification token', 100)),
      Date.now(),
    );
    if (!saved) throw fail('This verification link is invalid or expired');
    this.ledger.transaction(() => {
      this.ledger.run('UPDATE landlords SET email_verified=1 WHERE id=?', saved.owner_id);
      this.ledger.run('DELETE FROM account_tokens WHERE token_hash=?', saved.token_hash);
      this.ledger.audit(saved.owner_id, 'account.email_verified', saved.owner_id);
    });
    return { ok: true, message: 'Email verified. You can now sign in.' };
  }

  async requestRecovery(body, ip) {
    if (!this.sendMail)
      throw fail('Password recovery email is not configured. Contact the system operator.', 503);
    const email = this.email(body.email);
    this.limit('recovery', ip, email);
    const user = this.ledger.one('SELECT * FROM landlords WHERE email=?', email);
    if (user) {
      const token = this.issueToken(user.id, 'reset');
      await this.sendMail({
        to: user.email,
        subject: 'Reset your Nyumba password',
        text: `Your Nyumba reset code is: ${token}\n\nEnter this code in the app or website within 30 minutes. You can also use this link:\n${this.origin}/?reset_token=${token}&email=${encodeURIComponent(user.email)}\n\nIf you did not request a reset, ignore this email.`,
      });
      this.ledger.audit(user.id, 'account.recovery_requested', user.id);
    }
    return { message: 'If an account exists, recovery instructions have been sent.' };
  }

  async resetPassword(body, ip = 'unknown') {
    const email = body.code || /^\d{8}$/.test(String(body.token)) ? this.email(body.email) : '';
    this.limit('reset-attempt', ip, email);
    if (body.code && !/^\d{8}$/.test(String(body.code)))
      throw fail('Enter the 8-digit reset code from your email');
    const identity = body.code ? email + ':' + body.code : text(body.token, 'Recovery token', 100);
    // New email links carry the email-bound code; older 64-character links remain usable.
    const tokenIdentity =
      !body.code && /^\d{8}$/.test(String(body.token))
        ? this.email(body.email) + ':' + body.token
        : identity;
    const saved = this.ledger.one(
      "SELECT * FROM account_tokens WHERE token_hash=? AND purpose='reset' AND expires_at>?",
      hash(tokenIdentity),
      Date.now(),
    );
    if (!saved) throw fail('This reset code or link is invalid or expired');
    const encoded = await passwordHash(body.new_password || body.password);
    this.ledger.transaction(() => {
      // Recheck after asynchronous hashing so two requests cannot consume one token.
      const valid = this.ledger.one(
        'SELECT token_hash FROM account_tokens WHERE token_hash=? AND expires_at>?',
        saved.token_hash,
        Date.now(),
      );
      if (!valid) throw fail('This reset code or link is invalid or expired');
      this.ledger.run(
        'UPDATE landlords SET password_hash=?,email_verified=1 WHERE id=?',
        encoded,
        saved.owner_id,
      );
      this.ledger.run('DELETE FROM sessions WHERE owner_id=?', saved.owner_id);
      this.ledger.run('DELETE FROM account_tokens WHERE owner_id=?', saved.owner_id);
      this.ledger.audit(saved.owner_id, 'account.password_reset', saved.owner_id);
    });
    return { ok: true, message: 'Password updated. Sign in with your new password.' };
  }

  async deleteProperty(owner, id, body, ip) {
    this.limit('property-delete', ip, owner);
    this.ledger.owned('properties', id, owner);
    const user = this.ledger.one('SELECT password_hash FROM landlords WHERE id=?', owner);
    if (!(await verifyPassword(body.password, user?.password_hash)))
      throw fail('Password is incorrect. Property was not deleted.', 403);
    return this.ledger.transaction(() => {
      if (
        this.ledger.one('SELECT password_hash FROM landlords WHERE id=?', owner)?.password_hash !==
        user.password_hash
      )
        throw fail('Your password changed. Sign in again before deleting.', 409);
      return this.ledger.deleteProperty(owner, id);
    });
  }
  async changePassword(owner, body) {
    const user = this.ledger.one('SELECT password_hash FROM landlords WHERE id=?', owner);
    if (!(await verifyPassword(body.current_password, user?.password_hash)))
      throw fail('Current password is incorrect', 403);
    const encoded = await passwordHash(body.new_password || body.password);
    this.ledger.transaction(() => {
      const updated = this.ledger.run(
        'UPDATE landlords SET password_hash=? WHERE id=? AND password_hash=?',
        encoded,
        owner,
        user.password_hash,
      );
      if (!updated.changes)
        throw fail('Your password changed during this request. Sign in again and retry.', 409);
      this.ledger.run('DELETE FROM sessions WHERE owner_id=?', owner);
      this.ledger.run('DELETE FROM account_tokens WHERE owner_id=?', owner);
      this.ledger.audit(owner, 'account.password_changed', owner);
    });
    return { ok: true };
  }

  updateProfile(owner, body) {
    const name = text(body.name, 'Name');
    const phone = text(body.phone, 'Telephone', 30);
    this.ledger.transaction(() => {
      this.ledger.run('UPDATE landlords SET name=?,phone=? WHERE id=?', name, phone, owner);
      if (body.estate_name !== undefined)
        this.ledger.run(
          'INSERT INTO estate_profiles(owner_id,estate_name) VALUES (?,?) ON CONFLICT(owner_id) DO UPDATE SET estate_name=excluded.estate_name',
          owner,
          text(body.estate_name, 'Estate name', 160),
        );
      this.ledger.audit(owner, 'account.profile_updated', owner);
    });
    return this.publicProfile(owner);
  }
}
