import React, { useState } from 'react';
import * as Updates from 'expo-updates';
import { Card, Txt, Btn } from './ui';

export default function AppUpdates() {
  const { isUpdatePending } = Updates.useUpdates();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    'Small updates download when you open Nyumba and apply on the next full launch.',
  );
  const check = async () => {
    setBusy(true);
    try {
      if (!Updates.isEnabled) {
        setMessage('Online updates are available in the installed release app.');
        return;
      }
      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable) {
        const result = await Updates.fetchUpdateAsync();
        setMessage(
          result.isNew
            ? 'Update downloaded. Finish your work, then close and reopen Nyumba to apply it.'
            : 'Your app is up to date.',
        );
      } else setMessage('Your app is up to date.');
    } catch {
      setMessage(
        'Could not check for updates. You can keep using your current app and try again when connected.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Txt big>App updates</Txt>
      <Txt>
        {isUpdatePending
          ? 'An update is ready. Finish your work, then close and reopen Nyumba to apply it.'
          : message}
      </Txt>
      <Txt muted>
        Major Android changes still require installing a new APK. Updates never restart a rent form
        while you are working.
      </Txt>
      <Btn secondary disabled={busy} onPress={check}>
        {busy ? 'Checking…' : 'Check for updates'}
      </Btn>
    </Card>
  );
}
