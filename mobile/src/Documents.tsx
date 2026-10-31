import React, { useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { client, Row } from './api';
import { Card, Txt, Btn, Toggle, Choices } from './ui';
export default function Documents({ tenant, available }: { tenant: Row; available: boolean }) {
  const [documents, setDocuments] = useState<Row[]>([]),
    [consent, setConsent] = useState(false),
    [kind, setKind] = useState('id_front'),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e: any) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  };
  const load = async () =>
    setDocuments(await client.request('/api/tenants/' + tenant.id + '/documents'));
  return (
    <>
      <Card>
        <Txt big>{tenant.name}</Txt>
        <Txt muted>
          Collect identification only with the tenant’s informed permission. Documents are private
          and never appear on rent receipts.
        </Txt>
        {available ? (
          <>
            <Choices
              label="Document type"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'id_front', label: 'ID front' },
                { value: 'id_back', label: 'ID back' },
                { value: 'tenant_photo', label: 'Tenant photo' },
                { value: 'tenancy_document', label: 'Tenancy document' },
              ]}
            />
            <Toggle
              label="The tenant agrees to this document being stored for tenancy administration"
              value={consent}
              onChange={setConsent}
            />
            <Btn
              disabled={!consent || busy}
              onPress={() =>
                act(async () => {
                  const result = await DocumentPicker.getDocumentAsync({
                    type: ['image/jpeg', 'image/png', 'application/pdf'],
                    multiple: false,
                    copyToCacheDirectory: true,
                  });
                  if (result.canceled) return;
                  const file = result.assets[0];
                  if ((file.size || 0) > 5 * 1024 * 1024)
                    throw Error('Choose a file no larger than 5 MB.');
                  const bytes = await FileSystem.readAsStringAsync(file.uri, {
                    encoding: FileSystem.EncodingType.Base64,
                  });
                  await client.request('/api/tenants/' + tenant.id + '/documents', {
                    name: file.name,
                    content_type: file.mimeType,
                    content_base64: bytes,
                    kind,
                    consent: true,
                  });
                  setConsent(false);
                  await load();
                  setMessage('Document stored privately.');
                })
              }
            >
              Upload document
            </Btn>
            <Btn secondary disabled={busy} onPress={() => act(load)}>
              Refresh documents
            </Btn>
          </>
        ) : (
          <Txt>Private online storage is not configured by the operator yet.</Txt>
        )}
      </Card>
      {documents.map((document) => (
        <Card key={document.id}>
          <Txt style={{ fontWeight: '700' }}>{document.name}</Txt>
          <Txt muted>
            {document.kind} · {document.status}
          </Txt>
          <Btn
            secondary
            disabled={busy || document.status !== 'active'}
            onPress={() =>
              act(() =>
                client.file(
                  '/api/documents/' + document.id,
                  'nyumba-document-' +
                    document.id +
                    (document.content_type === 'application/pdf'
                      ? '.pdf'
                      : document.content_type === 'image/png'
                        ? '.png'
                        : '.jpg'),
                  document.content_type,
                ),
              )
            }
          >
            Open or save document
          </Btn>
          <Btn
            danger
            disabled={busy}
            onPress={() =>
              Alert.alert(
                'Delete private document?',
                'This removes it from Nyumba and requests deletion from storage.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () =>
                      act(async () => {
                        await client.request('/api/documents/' + document.id, {}, 'DELETE');
                        await load();
                      }),
                  },
                ],
              )
            }
          >
            Delete document
          </Btn>
        </Card>
      ))}
      {!!message && (
        <Card>
          <Txt>{message}</Txt>
        </Card>
      )}
    </>
  );
}
