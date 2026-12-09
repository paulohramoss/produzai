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

/** Firebase Auth com privilégio de admin — listar e consultar contas. */
export async function getAdminAuth(appName = 'default') {
  if (cachedAuth) return cachedAuth
  const app = await getAdminApp(appName)
  if (!app) return null
  const { getAuth } = await import('firebase-admin/auth')
  cachedAuth = getAuth(app)
  return cachedAuth
}
