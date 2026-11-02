import { createHash } from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { FetchHttpHandler } from '@smithy/fetch-http-handler';

const BUCKET = 'nyumba-private-backups-mpuugadavis67';
const ENDPOINT = 'https://s3.us-east-005.backblazeb2.com';
const MAX_BYTES = 4 * 1024 * 1024,
  MAX_ENTRIES = 4000;
const failure = (code = 'backup_storage_failed') =>
  Object.assign(
    new Error('Private backup storage request failed. Retry or check the backup connection.'),
    { code, status: 503 },
  );
function validKey(key, prefix = false) {
  if (
    typeof key !== 'string' ||
    !key.startsWith('nyumba/') ||
    key.length > 512 ||
    !/^nyumba\/[A-Za-z0-9_./-]*$/.test(key) ||
    key.split('/').some((x) => x === '.' || x === '..') ||
    (!prefix && (key === 'nyumba/' || key.endsWith('/')))
  )
    throw failure('backup_key_invalid');
  return key;
}
async function bytes(body, signal) {
  if (!body) throw failure();
  let size = 0;
  const chunks = [];
  const append = (value) => {
    const chunk = Buffer.from(value);
    size += chunk.length;
    if (size > MAX_BYTES) throw failure('backup_object_too_large');
    chunks.push(chunk);
  };
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) append(body);
  else if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    const cancel = () => void reader.cancel().catch(() => {});
    signal.addEventListener('abort', cancel, { once: true });
    try {
      while (true) {
        if (signal.aborted) throw failure('backup_storage_timeout');
        const { done, value } = await reader.read();
        if (done) break;
        append(value);
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } else if (body[Symbol.asyncIterator]) {
    for await (const chunk of body) {
      if (signal.aborted) throw failure('backup_storage_timeout');
      append(chunk);
    }
  } else throw failure();
  return Buffer.concat(chunks, size);
}
// Credentials only enter the signed request to the fixed private backup endpoint.
export function b2Store(env, options = {}) {
  if (!env.B2_ACCESS_KEY_ID || !env.B2_SECRET_ACCESS_KEY)
    throw failure('backup_storage_unconfigured');
  const timeoutMs = options.timeoutMs ?? 20000;
  const client =
    options.client ||
    new S3Client({
      region: 'us-east-005',
      endpoint: ENDPOINT,
      forcePathStyle: true,
      maxAttempts: 1,
      credentials: { accessKeyId: env.B2_ACCESS_KEY_ID, secretAccessKey: env.B2_SECRET_ACCESS_KEY },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      // The enclosing abort deadline also covers streamed response bodies and avoids a second uncancelled SDK timer.
      requestHandler: new FetchHttpHandler({
        ...(options.fetcher ? { customFetch: options.fetcher } : {}),
      }),
    });
  async function run(task) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        task(controller.signal),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(failure('backup_storage_timeout'));
          }, timeoutMs);
        }),
      ]);
    } catch (error) {
      if (Number(error?.$metadata?.httpStatusCode) === 200)
        console.error(
          JSON.stringify({
            event: 'backup.provider_parse_failed',
            type: String(error?.name || 'unknown'),
            message: String(error?.message || '')
              .replaceAll(env.B2_SECRET_ACCESS_KEY, '[redacted]')
              .replaceAll(env.B2_ACCESS_KEY_ID, '[redacted]')
              .slice(0, 180),
          }),
        );
      throw failure(
        /^backup_[a-z_]+$/.test(error?.code || '') ? error.code : 'backup_storage_failed',
      );
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
  const send = (command, signal) => client.send(command, { abortSignal: signal });
  async function enumerate(prefix, versions) {
    validKey(prefix, true);
    return run(async (signal) => {
      const entries = [];
      let continuation, keyMarker, versionMarker;
      const seen = new Set();
      do {
        const result = await send(
          versions
            ? new ListObjectVersionsCommand({
                Bucket: BUCKET,
                Prefix: prefix,
                MaxKeys: 1000,
                KeyMarker: keyMarker,
                VersionIdMarker: versionMarker,
              })
            : new ListObjectsV2Command({
                Bucket: BUCKET,
                Prefix: prefix,
                MaxKeys: 1000,
                ContinuationToken: continuation,
              }),
          signal,
        );
        const rows = versions
          ? [
              ...(result.Versions || []),
              ...(result.DeleteMarkers || []).map((r) => ({ ...r, isDeleteMarker: true })),
            ]
          : result.Contents || [];
        for (const row of rows) {
          validKey(row.Key);
          if (!row.Key.startsWith(prefix)) throw failure('backup_listing_invalid');
          if (
            versions &&
            (typeof row.VersionId !== 'string' || !row.VersionId || row.VersionId.length > 1024)
          )
            throw failure('backup_listing_invalid');
          const size = Number(row.Size ?? 0);
          if (!Number.isSafeInteger(size) || size < 0) throw failure('backup_listing_invalid');
          entries.push({
            key: row.Key,
            size,
            lastModified: row.LastModified?.toISOString?.() || null,
            ...(versions
              ? { versionId: row.VersionId, isDeleteMarker: Boolean(row.isDeleteMarker) }
              : {}),
          });
          if (entries.length > MAX_ENTRIES) throw failure('backup_listing_limit');
        }
        if (!result.IsTruncated) break;
        continuation = result.NextContinuationToken;
        keyMarker = result.NextKeyMarker;
        versionMarker = result.NextVersionIdMarker;
        const cursor = versions ? keyMarker + '|' + versionMarker : continuation;
        if (!cursor || seen.has(cursor) || (versions && !keyMarker))
          throw failure('backup_listing_invalid');
        seen.add(cursor);
      } while (true);
      return entries;
    });
  }
  return {
    async put(key, data, { retentionDays = 1 } = {}) {
      validKey(key);
      const payload = Buffer.from(data);
      if (!payload.length || payload.length > MAX_BYTES) throw failure('backup_object_too_large');
      if (retentionDays !== 0 && retentionDays !== 1) throw failure('backup_retention_invalid');
      return run(async (signal) => {
        const result = await send(
          new PutObjectCommand({
            Bucket: BUCKET,
            Key: key,
            Body: payload,
            ContentLength: payload.length,
            ContentType: 'application/octet-stream',
            CacheControl: 'private,no-store',
            ServerSideEncryption: 'AES256',
            ContentMD5: createHash('md5').update(payload).digest('base64'),
            ...(retentionDays
              ? {
                  ObjectLockMode: 'COMPLIANCE',
                  ObjectLockRetainUntilDate: new Date(Date.now() + 86400000),
                }
              : {}),
          }),
          signal,
        );
        return { ok: true, versionId: result.VersionId || null };
      });
    },
    async get(key) {
      validKey(key);
      return run(async (signal) => {
        const result = await send(new GetObjectCommand({ Bucket: BUCKET, Key: key }), signal);
        if (Number(result.ContentLength) > MAX_BYTES) {
          await result.Body?.cancel?.();
          throw failure('backup_object_too_large');
        }
        return bytes(result.Body, signal);
      });
    },
    list: (prefix) => enumerate(prefix, false),
    listVersions: (prefix) => enumerate(prefix, true),
    async remove(keys) {
      if (!Array.isArray(keys) || keys.length > MAX_ENTRIES) throw failure('backup_deletion_limit');
      const requested = new Set(keys.map((k) => validKey(k)));
      if (!requested.size) return { removed: 0 };
      // Version IDs are essential: a key-only delete leaves billable B2 versions behind.
      const versions = (await enumerate('nyumba/', true)).filter((row) => requested.has(row.key));
      return run(async (signal) => {
        let removed = 0;
        for (let i = 0; i < versions.length; i += 1000) {
          const batch = versions.slice(i, i + 1000);
          const result = await send(
            new DeleteObjectsCommand({
              Bucket: BUCKET,
              Delete: {
                Quiet: false,
                Objects: batch.map((r) => ({ Key: r.key, VersionId: r.versionId })),
              },
            }),
            signal,
          );
          if (result.Errors?.length) throw failure('backup_deletion_rejected');
          removed += result.Deleted?.length || 0;
        }
        return { removed };
      });
    },
  };
}
