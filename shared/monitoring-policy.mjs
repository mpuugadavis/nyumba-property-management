// Monitoring has a strict allowlist: never forward application records or messages.
export function sentryDsn(value) {
  try {
    const u = new URL(String(value || ''));
    if (
      u.protocol !== 'https:' ||
      !/^o\d+\.ingest(?:\.[a-z]+)?\.sentry\.io$/.test(u.hostname) ||
      !/^[a-f0-9]{16,64}$/.test(u.username) ||
      u.password ||
      !/^\/\d+$/.test(u.pathname) ||
      u.search ||
      u.hash ||
      u.port
    )
      return null;
    return u.toString();
  } catch {
    return null;
  }
}
export function monitoringOrigin(value) {
  const dsn = sentryDsn(value);
  return dsn ? new URL(dsn).origin : null;
}
function frame(f) {
  // Keep only static bundle/module names, never URLs, local directories or variables.
  const file = String(f.filename || '')
    .split(/[?#]/)[0]
    .split(/[\\/]/)
    .pop();
  return {
    filename: /^[a-zA-Z0-9_.-]+\.(?:[cm]?js|tsx?)$/.test(file || '') ? file : '[application]',
    ...(Number.isInteger(f.lineno) ? { lineno: f.lineno } : {}),
    ...(Number.isInteger(f.colno) ? { colno: f.colno } : {}),
    in_app: !!f.in_app,
  };
}
export function privateMonitoringEvent(event) {
  if (event.type) return null; // No transactions, replay, logs or profiling payloads.
  const values = (event.exception?.values || []).slice(-3).map((e) => ({
    type: ['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'Error'].includes(e.type)
      ? e.type
      : 'Error',
    value: 'Unexpected Nyumba application error',
    ...(e.stacktrace?.frames
      ? { stacktrace: { frames: e.stacktrace.frames.slice(-35).map(frame) } }
      : {}),
  }));
  if (!values.length) return null;
  return {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform === 'javascript' ? 'javascript' : 'node',
    level: 'error',
    environment: 'production',
    ...(typeof event.release === 'string' && /^[a-f0-9-]{7,40}$/.test(event.release)
      ? { release: event.release }
      : {}),
    exception: { values },
  };
}
export function privateMonitoringOptions(dsn) {
  const valid = sentryDsn(dsn);
  return {
    dsn: valid || undefined,
    enabled: !!valid,
    environment: 'production',
    sendDefaultPii: false,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend: privateMonitoringEvent,
    beforeSendTransaction: () => null,
    beforeSendLog: () => null,
    beforeSendMetric: () => null,
    tracesSampleRate: 0,
    traceLifecycle: 'static',
    profilesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    enableLogs: false,
    autoSessionTracking: false,
    sendClientReports: false,
  };
}
