export const isNyumbaAndroid = (userAgent: string) => /\bNyumbaAndroid\/\d+\b/.test(userAgent);

// Presentation routing only. Every account API still enforces its own authorization.
export function shouldShowLanding(userAgent: string, search: string) {
  if (isNyumbaAndroid(userAgent)) return false;
  const params = new URLSearchParams(search);
  return (
    !['login', 'register'].includes(params.get('view') || '') &&
    !params.has('verify_token') &&
    !params.has('reset_token')
  );
}
