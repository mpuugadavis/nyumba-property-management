export type OfflineData = {
  owner: string;
  profile: any;
  portfolio: any;
  contexts: Record<string, string>;
  unit_contexts: Record<string, string>;
  rent_contexts: Record<string, any>;
  captured_at: string;
  queue: any[];
  accepted: any[];
  aliases: Record<string, string>;
};
const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export async function deriveKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 210000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function encrypt(data: any, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(JSON.stringify(data)),
  );
  // Chunking avoids an argument-limit failure for large landlord snapshots.
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.slice(i, i + 8192));
  return { iv: encode(iv), cipher: btoa(binary) };
}
export async function decrypt(value: any, key: CryptoKey) {
  const buffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(value.iv) },
    key,
    decode(value.cipher),
  );
  return JSON.parse(new TextDecoder().decode(buffer));
}
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nyumba-offline-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('vault');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function readEnvelope(): Promise<any> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('vault').objectStore('vault').get('active');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
export class OfflineVault {
  public data: OfflineData;
  private key: CryptoKey;
  private salt: string;
  private revision: number;
  constructor(data: OfflineData, key: CryptoKey, salt: string, revision: number) {
    this.data = data;
    this.key = key;
    this.salt = salt;
    this.revision = revision;
  }
  static async open(password: string) {
    const envelope = await readEnvelope();
    if (!envelope) throw Error('Set up offline access while online first.');
    const key = await deriveKey(password, decode(envelope.salt));
    let data;
    try {
      data = await decrypt(envelope, key);
    } catch {
      throw Error('The offline passphrase is incorrect, or the saved file is damaged.');
    }
    return new OfflineVault(data, key, envelope.salt, envelope.revision);
  }
  static async create(data: OfflineData, password: string) {
    if (await readEnvelope())
      throw Error(
        'An offline workspace already exists. Unlock it first; pending entries must not be overwritten.',
      );
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const vault = new OfflineVault(data, await deriveKey(password, salt), encode(salt), 0);
    await vault.save();
    return vault;
  }
  static async restore(envelope: any, password: string) {
    if (await readEnvelope())
      throw Error(
        'This device already has an offline workspace. Its pending entries cannot be overwritten.',
      );
    if (
      envelope?.format !== 'nyumba-offline-v1' ||
      typeof envelope.salt !== 'string' ||
      typeof envelope.cipher !== 'string' ||
      decode(envelope.salt).length !== 16
    )
      throw Error('Choose a Nyumba encrypted offline backup.');
    const key = await deriveKey(password, decode(envelope.salt));
    let data;
    try {
      data = await decrypt(envelope, key);
    } catch {
      throw Error('The backup passphrase is incorrect, or the file is damaged.');
    }
    if (
      typeof data.owner !== 'string' ||
      !Array.isArray(data.queue) ||
      data.queue.length > 1000 ||
      !Array.isArray(data.accepted) ||
      !data.aliases ||
      !data.contexts ||
      !data.unit_contexts ||
      !data.rent_contexts ||
      !['properties', 'units', 'tenants', 'tenancies', 'payments', 'charges'].every((k) =>
        Array.isArray(data.portfolio?.[k]),
      )
    )
      throw Error('The offline backup is incomplete.');
    const vault = new OfflineVault(data, key, envelope.salt, 0);
    await vault.save();
    return vault;
  }
  async save() {
    const envelope = {
      ...(await encrypt(this.data, this.key)),
      salt: this.salt,
      revision: this.revision + 1,
      format: 'nyumba-offline-v1',
    };
    const db = await database();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('vault', 'readwrite'),
          store = tx.objectStore('vault'),
          read = store.get('active');
        let mismatch = false;
        read.onsuccess = () => {
          if ((read.result?.revision || 0) !== this.revision) {
            mismatch = true;
            tx.abort();
          } else store.put(envelope, 'active');
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () =>
          reject(
            Error(
              mismatch
                ? 'Another tab changed this offline workspace. Lock and unlock it again before continuing.'
                : 'Unable to save on this device. Check available storage.',
            ),
          );
        tx.onerror = () => reject(tx.error);
      });
      this.revision++;
    } finally {
      db.close();
    }
  }
}
export function wireCommand(entry: any,owner?:string) {
  return { id: entry.id,...(owner?{owner_id:owner}:{}), kind: entry.kind, body: entry.body, expected: entry.expected ?? null };
}
export function projected(data: OfflineData) {
  const p = structuredClone(data.portfolio),
    resolve = (id: string) => data.aliases[id] || id;
  for (const c of [...data.accepted, ...data.queue]) {
    if (!['properties', 'units', 'tenants'].includes(c.kind)) continue;
    const id = resolve(`local:${c.id}:id`),
      body: any = { ...c.body };
    for (const field of ['property_id', 'unit_id'])
      if (body[field]) body[field] = resolve(body[field]);
    if (!p[c.kind].some((r: any) => r.id === id))
      p[c.kind].push({ ...body, id, lifecycle: 'active', offline: true });
    if (c.kind === 'tenants' && body.unit_id) {
      const rentalId = resolve(`local:${c.id}:tenancy_id`);
      if (!p.tenancies.some((r: any) => r.id === rentalId))
        p.tenancies.push({
          id: rentalId,
          tenant_id: id,
          unit_id: body.unit_id,
          start_date: body.start_date,
          rent: p.units.find((u: any) => u.id === body.unit_id)?.rent,
          frequency: 1,
        });
    }
  }
  return p;
}
export async function prepareOfflineShell() {
  if (!('serviceWorker' in navigator))
    throw Error(
      'Offline launch is not supported by this browser. Use an updated Android System WebView or Chrome.',
    );
  await navigator.serviceWorker.register('/offline-sw.js', { scope: '/' });
  const registration = await navigator.serviceWorker.ready;
  await new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel(),
      timer = setTimeout(
        () => reject(Error('Offline download timed out. Reconnect and try again.')),
        60000,
      );
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      e.data.ok
        ? resolve()
        : reject(Error(e.data.error || 'Unable to download the offline interface.'));
    };
    registration.active!.postMessage({ type: 'PREPARE' }, [channel.port2]);
  });
  await navigator.storage?.persist?.().catch(() => false);
}
