/** Normalize an OpenAI/NatLang HTTP(S) base URL by trimming trailing slashes and a trailing `/v1`. */
export function normalizeEndpointBase(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/** Authenticated discovery and auxiliary native APIs use the same credentials as model turns.
 * Separate compiler origins require their own explicit credentials. Do not follow redirects
 * carrying credentials, including custom service-token headers. */
export function endpointFetch(endpoint: string, headers: Record<string, string>,
  fetchImpl: typeof fetch = globalThis.fetch): typeof fetch {
  const base = new URL(normalizeEndpointBase(endpoint) + '/');
  if ((base.protocol !== 'http:' && base.protocol !== 'https:') || base.username || base.password || base.search || base.hash)
    throw new Error('invalid auxiliary endpoint URL');
  return async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
      throw new Error('auxiliary endpoint request outside its configured scope');
    const merged = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => merged.set(key, value));
    new Headers(headers).forEach((value, key) => merged.set(key, value));
    return fetchImpl(input, { ...init, headers: merged, redirect: 'error' });
  };
}
