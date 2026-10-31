// Minimal, TLS-required transactional SMTP for the Workers socket runtime.
// This module accepts an injected socket factory so protocol behaviour is tested without email.
export async function smtpSession(connect, env, message = null) {
  let socket,
    reader,
    writer,
    buffer = '',
    timer;
  const encoder = new TextEncoder(),
    decoder = new TextDecoder();
  const bind = () => {
    reader = socket.readable.getReader();
    writer = socket.writable.getWriter();
    socket.closed?.catch(() => {});
    buffer = '';
  };
  async function reply(expected) {
    let lines = [],
      code;
    for (;;) {
      let newline = buffer.indexOf('\n');
      while (newline < 0) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error('SMTP connection closed');
        buffer += decoder.decode(chunk.value, { stream: true });
        if (buffer.length > 32768) throw new Error('SMTP reply too large');
        newline = buffer.indexOf('\n');
      }
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      lines.push(line);
      if (lines.join('').length > 32768 || !/^\d{3}[ -]/.test(line))
        throw new Error('Invalid SMTP reply');
      code = Number(line.slice(0, 3));
      if (line[3] !== '-') break;
    }
    if (!expected.includes(code)) {
      const error = Object.assign(new Error('SMTP operation rejected'), {
        code: 'SMTP_REJECTED',
        responseCode: code,
      });
      throw error;
    }
    return lines.join('\n');
  }
  const command = async (value, expected) => {
    await writer.write(encoder.encode(value + '\r\n'));
    return reply(expected);
  };
  const session = async () => {
    const direct = env.SMTP_SECURE === 'true';
    socket = connect(
      { hostname: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587) },
      { secureTransport: direct ? 'on' : 'starttls' },
    );
    await socket.opened;
    bind();
    await reply([220]);
    const hello = new URL(env.PUBLIC_ORIGIN).hostname;
    await command('EHLO ' + hello, [250]);
    if (!direct) {
      await command('STARTTLS', [220]);
      reader.releaseLock();
      writer.releaseLock();
      socket = socket.startTls();
      await socket.opened;
      bind();
      await command('EHLO ' + hello, [250]);
    }
    await command('AUTH LOGIN', [334]);
    await command(Buffer.from(env.SMTP_USER, 'utf8').toString('base64'), [334]);
    await command(Buffer.from(env.SMTP_PASSWORD, 'utf8').toString('base64'), [235]);
    if (message) {
      const from = (env.MAIL_FROM.match(/<([^<>]+)>/)?.[1] || env.MAIL_FROM).trim(),
        to = String(message.to || '').trim();
      if (
        !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from) ||
        !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(to)
      )
        throw new Error('Invalid SMTP envelope');
      const utf8 = /[^\x00-\x7f]/.test(from + to) ? ' SMTPUTF8' : '';
      await command('MAIL FROM:<' + from + '>' + utf8, [250]);
      await command('RCPT TO:<' + to + '>', [250, 251]);
      await command('DATA', [354]);
      const subject =
        '=?UTF-8?B?' + Buffer.from(String(message.subject || ''), 'utf8').toString('base64') + '?=';
      const text =
        Buffer.from(String(message.text || ''), 'utf8')
          .toString('base64')
          .match(/.{1,76}/g)
          ?.join('\r\n') || '';
      const data = [
        'From: Nyumba <' + from + '>',
        'To: <' + to + '>',
        'Subject: ' + subject,
        'Date: ' + new Date().toUTCString(),
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        text,
        '',
      ].join('\r\n');
      await writer.write(encoder.encode(data + '\r\n.\r\n'));
      await reply([250]);
    }
    try {
      await command('QUIT', [221]);
    } catch {}
    return { ok: true, email_sent: Boolean(message) };
  };
  try {
    return await Promise.race([
      session(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          socket?.close().catch(() => {});
          reject(Object.assign(new Error('SMTP timed out'), { code: 'ETIMEDOUT' }));
        }, 25000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    try {
      reader?.releaseLock();
      writer?.releaseLock();
    } catch {}
    try {
      await socket?.close();
    } catch {}
  }
}
export function cloudMailer(connect, env) {
  if (
    !env.SMTP_HOST ||
    !env.SMTP_USER ||
    !env.SMTP_PASSWORD ||
    !env.MAIL_FROM ||
    !env.PUBLIC_ORIGIN
  )
    return null;
  return async (message) => {
    try {
      await smtpSession(connect, env, message);
    } catch {
      throw Object.assign(
        new Error(
          'Email service is unavailable. Please try again later or contact the system operator.',
        ),
        { status: 503 },
      );
    }
  };
}
