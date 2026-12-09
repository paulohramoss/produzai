// Acesso administrativo ao Firestore (e ao Auth) para as funções serverless.
//
// A credencial vem de FIREBASE_SERVICE_ACCOUNT_B64 (a mesma do cron de push).
// Sem ela, devolvemos null: cada endpoint decide se isso é 503 ou apenas
// "não configurado", em vez de derrubar a função na importação.
//
// O app admin é nomeado e reaproveitado — instâncias quentes da Vercel chamam
// isto várias vezes, e `initializeApp` sem nome estoura no segundo uso.

let cachedApp = null
let cachedDb = null
let cachedAuth = null

async function getAdminApp(appName) {
  if (cachedApp) return cachedApp
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_B64) return null

  const { initializeApp, cert, getApp } = await import('firebase-admin/app')

  const serviceAccount = JSON.parse(
    Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_B64, 'base64').toString(),
  )

  try {
    cachedApp = getApp(appName)
  } catch {
    cachedApp = initializeApp({ credential: cert(serviceAccount) }, appName)
  }
  return cachedApp
}

export async function getAdminDb(appName = 'default') {
  if (cachedDb) return cachedDb
  const app = await getAdminApp(appName)
  if (!app) return null
  const { getFirestore } = await import('firebase-admin/firestore')
  cachedDb = getFirestore(app)
  return cachedDb
}

/**
 * Firebase Auth com privilégio de admin — listar e consultar contas.
 *
 * NÃO usa `firebase-admin/auth`: ele carrega `jwks-rsa`, que faz `require()`
 * de `jose` (só ESM) e quebra no runtime da Vercel. Falamos direto com a API
 * REST do Identity Toolkit — a mesma que o SDK chama por baixo —, autenticados
 * com o token da service account que o Firestore já usa.
 *
 * Devolve só o que a API do Muse usa, no formato do SDK: `getUser(uid)` (lança
 * `{ code: 'auth/user-not-found' }`) e `listUsers(max, pageToken)`.
 */
export async function getAdminAuth(appName = 'default') {
  if (cachedAuth) return cachedAuth
  const app = await getAdminApp(appName)
  if (!app) return null

  const serviceAccount = JSON.parse(
    Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_B64, 'base64').toString(),
  )
  const base = `https://identitytoolkit.googleapis.com/v1/projects/${serviceAccount.project_id}`

  async function call(path, init = {}) {
    const { access_token } = await app.options.credential.getAccessToken()
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`identitytoolkit ${res.status}: ${text.slice(0, 300)}`)
    }
    return res.json()
  }

  cachedAuth = {
    async getUser(uid) {
      const data = await call('/accounts:lookup', {
        method: 'POST',
        body: JSON.stringify({ localId: [uid] }),
      })
      const u = data.users?.[0]
      if (!u) throw Object.assign(new Error('user not found'), { code: 'auth/user-not-found' })
      return toUserRecord(u)
    },
    async listUsers(maxResults = 50, pageToken) {
      const q = new URLSearchParams({ maxResults: String(maxResults) })
      if (pageToken) q.set('nextPageToken', pageToken)
      const data = await call(`/accounts:batchGet?${q}`)
      return { users: (data.users ?? []).map(toUserRecord), pageToken: data.nextPageToken || undefined }
    },
  }
  return cachedAuth
}

/** Conta do formato REST (`localId`, ms em string) para o formato do SDK. */
export function toUserRecord(u) {
  const iso = ms => (ms ? new Date(Number(ms)).toUTCString() : undefined)
  return {
    uid: u.localId,
    email: u.email,
    displayName: u.displayName,
    emailVerified: !!u.emailVerified,
    disabled: !!u.disabled,
    metadata: { creationTime: iso(u.createdAt), lastSignInTime: iso(u.lastLoginAt) },
  }
}
