import { privateMonitoringOptions, sentryDsn } from '../shared/monitoring-policy.mjs';
let report: ((error: unknown) => void) | undefined;

export async function startMonitoring() {
  try {
    const response = await fetch('/api/config', { credentials: 'omit', cache: 'no-store' });
    if (!response.ok) return;
    const { monitoring_dsn, monitoring_release } = await response.json();
    if (!sentryDsn(monitoring_dsn)) return;
    const Sentry = await import('@sentry/react');
    Sentry.init({
      ...privateMonitoringOptions(monitoring_dsn),
      release: monitoring_release || undefined,
      integrations: (defaults) =>
        defaults.filter(
          (i) =>
            !['Breadcrumbs', 'BrowserSession', 'BrowserTracing', 'Replay', 'Feedback'].includes(
              i.name,
            ),
        ),
    });
    report = (error) => {
      Sentry.captureException(error);
    };
  } catch {
    /* Monitoring must never prevent sign-in or offline use. */
  }
}
export function reportRenderError(error: unknown) {
  report?.(error);
}
