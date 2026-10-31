// Public, signed application code only. Tenant data never enters this endpoint.
export function mobileUpdateResponse(request, releases) {
  const headers = {
    'expo-protocol-version': '1',
    'expo-sfv-version': '0',
    'expo-manifest-filters': '',
    'expo-server-defined-headers': '',
    'cache-control': 'private, no-store',
    vary: 'expo-platform, expo-runtime-version, accept',
  };
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  if (request.headers.get('expo-platform') !== 'android')
    return new Response('Android updates only', { status: 400, headers });
  if (request.headers.get('expo-protocol-version') !== '1')
    return new Response('Unsupported update protocol', { status: 406, headers });
  const accept = request.headers.get('accept') || '';
  if (!/application\/(expo\+json|json)|\*\/\*/.test(accept))
    return new Response('Request a JSON manifest', { status: 406, headers });
  const runtime = request.headers.get('expo-runtime-version');
  const release = Object.hasOwn(releases, runtime) ? releases[runtime] : null;
  if (!release) return new Response(null, { status: 204, headers });
  return new Response(release.manifest, {
    headers: {
      ...headers,
      'content-type': 'application/expo+json',
      'expo-signature': `sig="${release.signature}", keyid="nyumba-main", alg="rsa-v1_5-sha256"`,
    },
  });
}
