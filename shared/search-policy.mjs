// Index public information only. This is discovery guidance, never an access control.
export function searchHeaders(url) {
  const accountQuery = [
    'view',
    'role',
    'reset_token',
    'verify_token',
    'code',
    'token',
    'offline',
  ].some((key) => url.searchParams.has(key));
  if (url.pathname === '/' && !accountQuery)
    return {
      'X-Robots-Tag': 'index, follow, max-image-preview:large',
      Link: '<https://nyumba.dev/>; rel="canonical"',
    };
  if (url.pathname === '/privacy' || url.pathname === '/privacy.html')
    return {
      'X-Robots-Tag': 'index, follow',
      Link: '<https://nyumba.dev/privacy>; rel="canonical"',
    };
  if (
    url.pathname === '/' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname.startsWith('/_migration/')
  )
    return { 'X-Robots-Tag': 'noindex, nofollow' };
  return {};
}
