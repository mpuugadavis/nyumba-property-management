import React, { useState } from 'react';
import { View, ScrollView, Pressable } from 'react-native';
import { client, Row } from './api';
import { Card, Txt, Btn, Field, useUi } from './ui';
export default function Login({
  signed,
  notice,
}: {
  signed: (p: Row) => Promise<void>;
  notice: string;
}) {
  const { p } = useUi();
  const [mode, setMode] = useState('login'),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [code, setCode] = useState(''),
    [name, setName] = useState(''),
    [estateName, setEstateName] = useState(''),
    [phone, setPhone] = useState(''),
    [message, setMessage] = useState(notice),
    [busy, setBusy] = useState(false);
  const reset = mode === 'code',
    recovery = mode === 'recovery',
    register = mode === 'register';
  const change = (next: string) => {
    setMode(next);
    setMessage('');
    setPassword('');
    setConfirm('');
    setCode('');
  };
  const submit = async () => {
    setBusy(true);
    setMessage('');
    try {
      if (recovery) {
        await client.request('/api/recovery/request', { email });
        setMode('code');
        setMessage(
          'If this account exists, an eight-digit code has been emailed. Check your inbox and spam folder.',
        );
        return;
      }
      if (reset) {
        if (password !== confirm) throw Error('Passwords do not match.');
        await client.request('/api/recovery/reset', { email, code, new_password: password });
        change('login');
        setMessage('Password updated. Sign in with your new password.');
        return;
      }
      if (register && !estateName.trim()) throw Error('Enter your estate name.');
      const result = await client.request('/api/mobile/' + mode, {
        email,
        password,
        ...(register ? { name, phone, estate_name: estateName } : {}),
      });
      if (result.profile.verification_required) {
        change('login');
        setMessage(result.profile.message);
        return;
      }
      await client.setToken(result.token);
      setPassword('');
      await signed(result.profile);
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1, paddingBottom: 28, backgroundColor: p.card }}
    >
      <View
        style={{
          backgroundColor: p.card,
          paddingHorizontal: 26,
          paddingTop: 45,
          paddingBottom: 45,
        }}
      >
        <Txt
          style={{
            fontSize: 30,
            lineHeight: 39,
            fontWeight: '800',
            color: p.ink,
            letterSpacing: -1,
          }}
        >
          Nyumba
        </Txt>
        <Txt style={{ color: p.accent, fontSize: 10, letterSpacing: 1.6, marginTop: 10 }}>
          YOUR PROPERTIES. YOUR PEACE OF MIND.
        </Txt>
      </View>
      <View style={{ paddingHorizontal: 26 }}>
        <Txt
          style={{
            color: p.accent,
            fontWeight: '700',
            fontSize: 8,
            letterSpacing: 1.65,
            marginBottom: 14,
          }}
        >
          {reset
            ? 'CHECK YOUR EMAIL'
            : recovery
              ? 'ACCOUNT RECOVERY'
              : register
                ? 'MAKE YOURSELF AT HOME'
                : 'WELCOME BACK'}
        </Txt>
        <Txt
          big
          style={{
            fontSize: 30,
            lineHeight: 39,
            fontWeight: '700',
            letterSpacing: -1,
            marginBottom: 12,
          }}
        >
          {reset
            ? 'Enter your reset code'
            : recovery
              ? 'Forgot your password?'
              : register
                ? 'A simpler way to manage.'
                : 'Welcome home.'}
        </Txt>
        <Txt muted style={{ fontSize: 13, lineHeight: 21.45, marginBottom: 30 }}>
          {reset
            ? 'Use the code sent to ' + email + ' and choose a new password.'
            : recovery
              ? 'We’ll send a code to your registered email address.'
              : 'Look after your properties and tenants, all in one place.'}
        </Txt>
        <Card style={{ padding: 0, borderWidth: 0, gap: 0, marginBottom: 0 }}>
          {register && (
            <>
              <Field label="Your full name" value={name} onChange={setName} />
              <Field
                label="Estate name (receipt header)"
                value={estateName}
                onChange={setEstateName}
              />
              <Field label="Telephone" value={phone} onChange={setPhone} />
            </>
          )}
          {!reset && (
            <Field
              label="Email address"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
            />
          )}
          {reset && (
            <Field
              label="8-digit reset code"
              number
              value={code}
              onChange={(v: string) => setCode(v.replace(/\D/g, '').slice(0, 8))}
              placeholder="00000000"
            />
          )}
          {!recovery && (
            <Field
              label={reset ? 'New password' : 'Password'}
              secret
              value={password}
              onChange={setPassword}
            />
          )}
          {reset && (
            <Field label="Confirm new password" secret value={confirm} onChange={setConfirm} />
          )}
          {(register || reset) && (
            <Txt muted style={{ fontSize: 12 }}>
              Use at least 12 characters.
            </Txt>
          )}
          {!!message && (
            <View
              accessibilityLiveRegion="polite"
              style={{ backgroundColor: p.soft, borderRadius: 9, padding: 12 }}
            >
              <Txt style={{ fontSize: 13 }}>{message}</Txt>
            </View>
          )}
          <Btn disabled={busy} onPress={submit}>
            {busy
              ? 'Please wait…'
              : reset
                ? 'Save new password'
                : recovery
                  ? 'Send reset code'
                  : register
                    ? 'Create account'
                    : 'Sign in'}
          </Btn>
          {mode === 'login' && (
            <Btn secondary disabled={busy} onPress={() => change('recovery')}>
              Forgot password?
            </Btn>
          )}
          {(reset || recovery) && (
            <Btn secondary disabled={busy} onPress={() => change('login')}>
              Back to sign in
            </Btn>
          )}
          {reset && (
            <Btn secondary disabled={busy} onPress={() => change('recovery')}>
              Use another email or resend code
            </Btn>
          )}
        </Card>
        {!recovery && !reset && (
          <>
            <Btn secondary disabled={busy} onPress={() => change(register ? 'login' : 'register')}>
              {register ? 'Already have an account? Sign in' : 'New to Nyumba? Create account'}
            </Btn>
            {!register && (
              <Btn
                secondary
                disabled={busy}
                onPress={async () => {
                  setBusy(true);
                  try {
                    const r = await client.request('/api/verification/request', { email });
                    setMessage(r.message);
                  } catch (e: any) {
                    setMessage(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Resend verification email
              </Btn>
            )}
          </>
        )}
        <Txt muted style={{ fontSize: 11, textAlign: 'center', marginTop: 25 }}>
          Your records, carefully kept. Rent is recorded manually.
        </Txt>
      </View>
    </ScrollView>
  );
}
