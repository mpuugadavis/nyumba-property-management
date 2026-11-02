import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { b2Store } from '../cloud/b2.mjs';

// Synthetic credentials and in-memory responses only: no network or tenant data.
const env = {
  B2_ACCESS_KEY_ID: 'synthetic-access-key',
  B2_SECRET_ACCESS_KEY: 'synthetic-secret-key',
};
const bucket = 'nyumba-private-backups-mpuugadavis67';
const key = 'nyumba/2026-11-01/manifest.enc';
const mockStore = (send) => b2Store(env, { client: { send }, timeoutMs: 1000 });

test('B2 uses signed fixed-endpoint requests, private encryption and one-day immutable retention', async () => {
  const calls = [];
  const payload = Buffer.from('encrypted synthetic backup');
  const store = b2Store(env, {
    fetcher: async (request) => {
      calls.push({
        url: new URL(request.url),
        method: request.method,
        headers: request.headers,
        body: Buffer.from(await request.arrayBuffer()),
      });
      return new Response('', { status: 200, headers: { 'x-amz-version-id': 'version-1' } });
    },
  });
  assert.deepEqual(await store.put(key, payload), { ok: true, versionId: 'version-1' });
  const request = calls[0];
  assert.equal(request.url.origin, 'https://s3.us-east-005.backblazeb2.com');
  assert.equal(request.url.pathname, `/${bucket}/${key}`);
  assert.equal(request.method, 'PUT');
  assert.deepEqual(request.body, payload);
  assert.match(
    request.headers.get('authorization'),
    /^AWS4-HMAC-SHA256 Credential=synthetic-access-key\//,
  );
  assert.equal(
    request.headers.get('content-md5'),
    createHash('md5').update(payload).digest('base64'),
  );
  assert.equal(request.headers.get('x-amz-server-side-encryption'), 'AES256');
  assert.equal(request.headers.get('x-amz-object-lock-mode'), 'COMPLIANCE');
  assert.ok(
    Math.abs(
      new Date(request.headers.get('x-amz-object-lock-retain-until-date')).getTime() -
        Date.now() -
        86400000,
    ) < 60000,
  );
  assert.equal(request.headers.get('cache-control'), 'private,no-store');
  assert.equal(request.headers.get('x-amz-acl'), null);
  await store.put('nyumba/verification.enc', payload, { retentionDays: 0 });
  assert.equal(calls[1].headers.get('x-amz-object-lock-mode'), null);
});

test('B2 validates scope, credentials, object sizes and retention before any provider request', async () => {
  let calls = 0;
  const store = mockStore(async () => {
    calls++;
    return {};
  });
  assert.throws(() => b2Store({}), { code: 'backup_storage_unconfigured' });
  for (const candidate of [
    'other/key',
    'nyumba/../secret',
    'nyumba/./file',
    'nyumba/',
    'nyumba/a?public=true',
    'nyumba/a\\b',
  ]) {
    await assert.rejects(store.get(candidate), { code: 'backup_key_invalid' });
    await assert.rejects(store.put(candidate, Buffer.from('x')), { code: 'backup_key_invalid' });
    await assert.rejects(store.remove([candidate]), { code: 'backup_key_invalid' });
  }
  await assert.rejects(store.list('../'), { code: 'backup_key_invalid' });
  await assert.rejects(store.put(key, Buffer.alloc(4 * 1024 * 1024 + 1)), {
    code: 'backup_object_too_large',
  });
  await assert.rejects(store.put(key, Buffer.alloc(0)), { code: 'backup_object_too_large' });
  await assert.rejects(store.put(key, Buffer.from('x'), { retentionDays: 365 }), {
    code: 'backup_retention_invalid',
  });
  assert.deepEqual(await store.remove([]), { removed: 0 });
  assert.equal(calls, 0);
});

test('B2 SDK decodes binary downloads and XML object listings through its Worker fetch transport', async () => {
  const urls = [];
  const store = b2Store(env, {
    fetcher: async (request) => {
      const url = new URL(request.url);
      urls.push(url);
      if (url.searchParams.has('list-type'))
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated><Contents><Key>${key}</Key><LastModified>2026-11-01T00:00:00.000Z</LastModified><Size>3</Size></Contents></ListBucketResult>`,
          { headers: { 'content-type': 'application/xml' } },
        );
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } });
    },
  });
  assert.deepEqual(await store.get(key), Buffer.from([1, 2, 3]));
  assert.deepEqual(await store.list('nyumba/'), [
    { key, size: 3, lastModified: '2026-11-01T00:00:00.000Z' },
  ]);
  assert.equal(urls[1].searchParams.get('prefix'), 'nyumba/');
});

test('B2 bounded reads cancel oversized streams and return bytes for valid objects', async () => {
  const good = mockStore(async () => ({
    ContentLength: 3,
    Body: new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array([1, 2, 3]));
        c.close();
      },
    }),
  }));
  assert.deepEqual(await good.get(key), Buffer.from([1, 2, 3]));
  let cancelled = false;
  const oversized = mockStore(async () => ({
    ContentLength: 4 * 1024 * 1024 + 1,
    Body: new ReadableStream({
      cancel() {
        cancelled = true;
      },
    }),
  }));
  await assert.rejects(oversized.get(key), { code: 'backup_object_too_large' });
  assert.equal(cancelled, true);
  cancelled = false;
  const streamed = mockStore(async () => ({
    Body: new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(4 * 1024 * 1024));
        c.enqueue(new Uint8Array([1]));
      },
      cancel() {
        cancelled = true;
      },
    }),
  }));
  await assert.rejects(streamed.get(key), { code: 'backup_object_too_large' });
  assert.equal(cancelled, true);
});

test('B2 latest listing follows cursors and version listing includes delete markers', async () => {
  const calls = [];
  const store = mockStore(async (command) => {
    calls.push(command);
    if (command.constructor.name === 'ListObjectsV2Command')
      return command.input.ContinuationToken
        ? { Contents: [{ Key: 'nyumba/b.enc', Size: 9 }], IsTruncated: false }
        : {
            Contents: [{ Key: 'nyumba/a.enc', Size: 7, LastModified: new Date('2026-11-01') }],
            IsTruncated: true,
            NextContinuationToken: 'next',
          };
    return {
      Versions: [{ Key: key, Size: 20, VersionId: 'v1' }],
      DeleteMarkers: [{ Key: key, VersionId: 'marker' }],
    };
  });
  assert.deepEqual(await store.list('nyumba/'), [
    { key: 'nyumba/a.enc', size: 7, lastModified: '2026-11-01T00:00:00.000Z' },
    { key: 'nyumba/b.enc', size: 9, lastModified: null },
  ]);
  assert.equal(calls[1].input.ContinuationToken, 'next');
  assert.deepEqual(await store.listVersions('nyumba/'), [
    { key, size: 20, lastModified: null, versionId: 'v1', isDeleteMarker: false },
    { key, size: 0, lastModified: null, versionId: 'marker', isDeleteMarker: true },
  ]);
  for (const command of calls) {
    assert.equal(command.input.Bucket, bucket);
    assert.equal(command.input.Prefix, 'nyumba/');
  }
});

test('B2 listings fail closed on invalid, looping or over-budget responses', async () => {
  await assert.rejects(
    mockStore(async () => ({ Contents: [{ Key: 'outside/key', Size: 1 }] })).list('nyumba/'),
    { code: 'backup_key_invalid' },
  );
  await assert.rejects(
    mockStore(async () => ({ Contents: [{ Key: key, Size: -1 }] })).list('nyumba/'),
    { code: 'backup_listing_invalid' },
  );
  await assert.rejects(
    mockStore(async () => ({ Versions: [{ Key: key, Size: 1 }] })).listVersions('nyumba/'),
    { code: 'backup_listing_invalid' },
  );
  await assert.rejects(
    mockStore(async () => ({
      Contents: [],
      IsTruncated: true,
      NextContinuationToken: 'same',
    })).list('nyumba/'),
    { code: 'backup_listing_invalid' },
  );
  await assert.rejects(
    mockStore(async () => ({
      Versions: Array.from({ length: 4001 }, (_, i) => ({ Key: key, Size: 1, VersionId: `v${i}` })),
    })).remove([key]),
    { code: 'backup_listing_limit' },
  );
});

test('B2 deletion specifies exact versions, excludes unrelated keys and preserves Object Lock', async () => {
  const commands = [];
  const store = mockStore(async (command) => {
    commands.push(command);
    if (command.constructor.name === 'ListObjectVersionsCommand')
      return {
        Versions: [
          { Key: key, Size: 1, VersionId: 'v1' },
          { Key: key, Size: 2, VersionId: 'v2' },
          { Key: 'nyumba/keep.enc', Size: 3, VersionId: 'keep' },
        ],
        DeleteMarkers: [{ Key: key, VersionId: 'marker' }],
      };
    return { Deleted: command.input.Delete.Objects };
  });
  assert.deepEqual(await store.remove([key]), { removed: 3 });
  assert.deepEqual(commands[1].input.Delete.Objects, [
    { Key: key, VersionId: 'v1' },
    { Key: key, VersionId: 'v2' },
    { Key: key, VersionId: 'marker' },
  ]);
  assert.equal(commands[1].input.BypassGovernanceRetention, undefined);
  const locked = mockStore(async (command) =>
    command.constructor.name === 'ListObjectVersionsCommand'
      ? { Versions: [{ Key: key, Size: 1, VersionId: 'locked' }] }
      : { Errors: [{ Code: 'AccessDenied', Message: 'sensitive-provider-diagnostic' }] },
  );
  await assert.rejects(
    locked.remove([key]),
    (error) => error.code === 'backup_deletion_rejected' && !error.message.includes('sensitive'),
  );
});

test('B2 timeouts abort requests and provider errors never reveal connection details', async () => {
  let signal;
  const slow = b2Store(env, {
    timeoutMs: 15,
    client: {
      send: async (command, options) => {
        signal = options.abortSignal;
        return new Promise(() => {});
      },
    },
  });
  await assert.rejects(slow.get(key), { code: 'backup_storage_timeout' });
  assert.equal(signal.aborted, true);
  await assert.rejects(
    mockStore(async () => {
      throw new Error('synthetic-secret-key private provider trace');
    }).get(key),
    (error) =>
      error.code === 'backup_storage_failed' &&
      !error.message.includes('synthetic-secret-key') &&
      !error.message.includes('trace'),
  );
});
