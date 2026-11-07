// Server-only EgoSMS adapter. Credentials must never be included in client config or logs.
const endpoints = {
  live: 'https://comms.egosms.co/api/v1/json/',
  sandbox: 'https://comms-test.pahappa.net/api/v1/json/',
};

export function smsSegments(text) {
  if (typeof text !== 'string' || !text.length || text.length > 1600)
    throw new Error('Use a message of 1 to 1600 characters');
  const basic =
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  const extra = '^{}\\[~]|€\f';
  let units = 0,
    gsm = true;
  for (const char of text) {
    if (basic.includes(char)) units++;
    else if (extra.includes(char)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  return gsm
    ? units <= 160
      ? 1
      : Math.ceil(units / 153)
    : text.length <= 70
      ? 1
      : Math.ceil(text.length / 67);
}

export function rentReminder(name, due) {
  // Keep names readable; Billing accounts for messages spanning multiple segments.
  const recipient =
    String(name || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 '\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
      .trim() || 'tenant';
  return `Hello ${recipient}, UGX ${due.toLocaleString('en-UG')} rent is due. Please contact your landlord for payment arrangements. Nyumba.`;
}

export function configuredSms(env, { fetcher = globalThis.fetch, timeoutMs = 15000 } = {}) {
  if (env.SMS_ENABLED !== 'true' || env.SMS_PROVIDER !== 'egosms') return null;
  const username = env.EGOSMS_API_USERNAME?.trim();
  const password = env.EGOSMS_API_PASSWORD;
  const sender = env.EGOSMS_SENDER_ID?.trim();
  const endpoint = endpoints[env.EGOSMS_ENVIRONMENT || 'live'];
  if (!username || !password || !sender || !/^[A-Za-z0-9 ]{1,11}$/.test(sender) || !endpoint)
    return null;
  return {
    name: 'EgoSMS',
    async balance() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let httpStatus = null;
      try {
        const response = await fetcher(endpoint, {
          method: 'POST',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ method: 'Balance', userdata: { username, password } }),
        });
        httpStatus = response.status;
        if (response.status >= 300 && response.status < 400)
          return {
            status: 'unavailable',
            reason: 'redirect_received',
            http_status: response.status,
          };
        if (!response.body || response.status >= 500) return { status: 'unavailable' };
        const reader = response.body.getReader();
        let content = '',
          bytes = 0;
        const decoder = new TextDecoder();
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > 16384) {
              await reader.cancel();
              return { status: 'unavailable' };
            }
            content += decoder.decode(chunk.value, { stream: true });
          }
        } finally {
          reader.releaseLock();
        }
        const result = JSON.parse(content + decoder.decode());
        if (
          response.ok &&
          result?.Status === 'OK' &&
          typeof result.Balance === 'number' &&
          Number.isFinite(result.Balance) &&
          result.Balance >= 0
        )
          return { status: 'ok', balance: result.Balance, checked_at: new Date().toISOString() };
        return {
          status: result?.Status === 'Failed' ? 'rejected' : 'unavailable',
          reason:
            result?.Status === 'Failed' && /wrong username or password/i.test(result.Message || '')
              ? 'credentials_rejected'
              : 'provider_rejected',
          http_status: httpStatus,
        };
      } catch (error) {
        // Return fixed diagnostic categories, never exception text or provider payloads.
        const description = String(error?.message || '');
        const reason = /redirect/i.test(description)
          ? 'redirect_error'
          : controller.signal.aborted
            ? 'timeout'
            : error?.name === 'SyntaxError'
              ? 'invalid_response'
              : /certificate|TLS|SSL/i.test(description)
                ? 'tls_error'
                : 'network_error';
        return { status: 'unavailable', reason, http_status: httpStatus };
      } finally {
        clearTimeout(timer);
      }
    },
    async send({ to, text }) {
      // Segment accounting is reserved securely by Billing before this request.
      if (
        !/^\+2567\d{8}$/.test(to) ||
        typeof text !== 'string' ||
        !text.length ||
        text.length > 1600
      )
        return { status: 'failed' };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        // EgoSMS has no documented idempotency support. Never retry here.
        const response = await fetcher(endpoint, {
          method: 'POST',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            method: 'SendSms',
            userdata: { username, password },
            msgdata: [{ number: to.slice(1), message: text, senderid: sender, priority: 1 }],
          }),
        });
        if (
          !response.body ||
          response.status >= 500 ||
          (response.status >= 300 && response.status < 400)
        )
          return { status: 'unknown' };
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let content = '',
          bytes = 0;
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > 16384) {
              await reader.cancel();
              return { status: 'unknown' };
            }
            content += decoder.decode(chunk.value, { stream: true });
          }
        } finally {
          reader.releaseLock();
        }
        const result = JSON.parse(content + decoder.decode());
        if (result?.Status === 'Failed') return { status: 'failed' };
        if (
          response.ok &&
          result?.Status === 'OK' &&
          typeof result.MsgFollowUpUniqueCode === 'string' &&
          /^[A-Za-z0-9_-]{1,200}$/.test(result.MsgFollowUpUniqueCode)
        )
          // 'sent' is provider acceptance, not confirmation of handset delivery.
          return { status: 'sent', id: result.MsgFollowUpUniqueCode };
        return { status: 'unknown' };
      } catch {
        // No raw provider responses/errors: they may contain credentials or tenant data.
        return { status: 'unknown' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
