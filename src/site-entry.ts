export const isNyumbaAndroid = (userAgent: string) => /\bNyumbaAndroid\/\d+\b/.test(userAgent);

// Presentation routing only. Every account API still enforces its own authorization.
export function shouldShowLanding(userAgent: string, search: string, offlineShell = false) {
  if (isNyumbaAndroid(userAgent) || offlineShell) return false;
  const params = new URLSearchParams(search);
  return (
    !['login', 'register'].includes(params.get('view') || '') &&
    !params.has('verify_token') &&
    !params.has('reset_token')
  );
}
