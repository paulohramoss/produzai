// Cliente do Strava. https://developers.strava.com/docs/authentication/

const SITE = 'https://www.strava.com'
// A partir de 04/01/2027 existe também https://api-v3.strava.com, para onde o
// Strava vai migrar (changelog de 01/06/2026).
const API = `${SITE}/api/v3`
const TIMEOUT_MS = 10_000

export class StravaError extends Error {
  /** @param {'revoked'|'refused'|'rate-limited'|'unavailable'} reason */
  constructor(reason, detail = '') {
    super(`strava ${reason} ${detail}`.trim())
    this.reason = reason
  }
}

async function request(fetchFn, url, init) {
  let res
  try {
    res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new StravaError('unavailable', e.name)
  }
  if (res.ok) return res
  const reason = { 400: 'revoked', 401: 'revoked', 402: 'refused', 403: 'refused', 429: 'rate-limited' }[res.status] ?? 'unavailable'
  // Sem corpo nem query no log: podem carregar token.
  throw new StravaError(reason, `${res.status} ${new URL(url).pathname}`)
}

export function authorizeUrl({ clientId, origin, state, scope }) {
  return `${SITE}/oauth/authorize?${new URLSearchParams({
    client_id: clientId, redirect_uri: `${origin}/`, response_type: 'code', approval_prompt: 'auto', scope, state,
  })}`
}

async function tokenRequest(fields, { clientId, clientSecret, fetchFn }) {
  const res = await request(fetchFn, `${SITE}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields }),
  })
  const j = await res.json()
  if (!j.access_token || !j.refresh_token) throw new StravaError('unavailable', 'resposta sem token')
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: j.expires_at * 1000, scope: j.scope }
}

export const exchangeCode = (code, app) => tokenRequest({ grant_type: 'authorization_code', code }, app)
export const refreshTokens = (refresh, app) => tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh }, app)

/** Tira o acesso do app na conta do Strava, não só aqui. */
export async function revoke(token, { clientId, clientSecret, fetchFn }) {
  await request(fetchFn, `${SITE}/oauth/revoke`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
    body: new URLSearchParams({ token }),
  })
}

export async function listActivities(access, { fetchFn, perPage = 20 }) {
  const res = await request(fetchFn, `${API}/athlete/activities?per_page=${perPage}`, {
    headers: { Authorization: `Bearer ${access}` },
  })
  return res.json()
}
