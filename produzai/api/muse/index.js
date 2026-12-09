// /api/muse/* — API interna para o Muse ler e gravar os dados dos atletas.
//
// Rotas, autenticação e formatos: docs/MUSE_API.md. Lógica testável: ./_lib.js.
//
// ── Por que uma função só ───────────────────────────────────────────────────
// Um rewrite em vercel.json manda /api/muse/<resto> para cá com o resto em
// `?__path=`. Uma função em vez de um arquivo por endpoint: o plano da Vercel
// conta funções, e esta API tem oito rotas.
//
// ── Segurança ───────────────────────────────────────────────────────────────
// Isto passa por cima das regras do Firestore (firebase-admin) e alcança TODOS
// os usuários — inclusive dado de saúde. Por isso:
//   - sem MUSE_API_KEY configurada, NEGA tudo (503), nunca abre;
//   - a chave é comparada em tempo constante;
//   - cada chamada deixa rastro em `museAudit` (quem, o quê, de quem, quando);
//   - a escrita só alcança os documentos e campos listados em _lib.js.
//
// Precisa de MUSE_API_KEY e FIREBASE_SERVICE_ACCOUNT_B64.

import { rateLimit } from '../ai/_rateLimit.js'
import { getAdminDb, getAdminAuth } from '../_admin.js'
import {
  configuredKeys, checkApiKey, keyFingerprint, route, parseRange, monthsInRange,
  validateDocWrite, validateDayWrite, READABLE_DOCS, DAY_SERIES,
} from './_lib.js'

const AUDIT_TTL_MS = 180 * 86_400_000

/** Timestamps do Firestore viram Unix ms — JSON não tem tipo de data. */
function plain(v) {
  if (v === null || typeof v !== 'object') return v
  if (typeof v.toMillis === 'function') return v.toMillis()
  if (v instanceof Date) return v.getTime()
  if (Array.isArray(v)) return v.map(plain)
  const out = {}
  for (const [k, x] of Object.entries(v)) out[k] = plain(x)
  return out
}

function billingSummary(snap) {
  if (!snap?.exists) return { status: 'none', activeUntil: null, freeAccess: false }
  const d = snap.data()
  return {
    status: d.status ?? 'none',
    activeUntil: d.activeUntil ?? null,
    freeAccess: !!d.freeAccess,
  }
}

function account(u) {
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    emailVerified: !!u.emailVerified,
    disabled: !!u.disabled,
    createdAt: u.metadata?.creationTime ? Date.parse(u.metadata.creationTime) : null,
    lastSignInAt: u.metadata?.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : null,
  }
}

function readBody(req) {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body) } catch { return undefined }
  }
  return req.body
}

// ── Rotas ────────────────────────────────────────────────────────────────────

const handlers = {
  async listUsers({ db, auth, query }) {
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 100)
    const page = await auth.listUsers(limit, query.pageToken || undefined)
    const uids = page.users.map(u => u.uid)

    // Perfil e assinatura de toda a página em duas leituras em lote.
    const [profiles, billings] = uids.length ? await Promise.all([
      db.getAll(...uids.map(uid => db.doc(`users/${uid}/data/profile`))),
      db.getAll(...uids.map(uid => db.doc(`billing/${uid}`))),
    ]) : [[], []]

    return {
      status: 200,
      body: {
        users: page.users.map((u, i) => ({
          ...account(u),
          profile: profiles[i]?.exists ? plain(profiles[i].data()) : null,
          billing: billingSummary(billings[i]),
        })),
        nextPageToken: page.pageToken ?? null,
      },
    }
  },

  async getUser({ db, auth, params: { uid } }) {
    let user
    try {
      user = await auth.getUser(uid)
    } catch (e) {
      if (e?.code === 'auth/user-not-found') return { status: 404, body: { error: 'Usuário não encontrado' } }
      throw e
    }
    const names = [...READABLE_DOCS]
    const [billing, ...docs] = await db.getAll(
      db.doc(`billing/${uid}`),
      ...names.map(n => db.doc(`users/${uid}/data/${n}`)),
    )
    const profileIdx = names.indexOf('profile')
    return {
      status: 200,
      body: {
        ...account(user),
        profile: docs[profileIdx]?.exists ? plain(docs[profileIdx].data()) : null,
        billing: billingSummary(billing),
        availableDocs: names.filter((_, i) => docs[i]?.exists),
      },
    }
  },

  async getAllDocs({ db, params: { uid } }) {
    const names = [...READABLE_DOCS]
    const snaps = await db.getAll(...names.map(n => db.doc(`users/${uid}/data/${n}`)))
    const data = {}
    names.forEach((n, i) => { if (snaps[i].exists) data[n] = plain(snaps[i].data()) })
    return { status: 200, body: { uid, data } }
  },

  async getDoc({ db, params: { uid, doc } }) {
    const snap = await db.doc(`users/${uid}/data/${doc}`).get()
    if (!snap.exists) return { status: 404, body: { error: 'Documento não encontrado' } }
    return { status: 200, body: { uid, doc, data: plain(snap.data()) } }
  },

  async writeDoc({ db, auth, method, body, params: { uid, doc } }) {
    const v = validateDocWrite(doc, method, body)
    if (!v.ok) return { status: 400, body: { error: v.error } }
    // Não cria dados para quem não tem conta: o documento ficaria órfão, sem
    // ninguém para ler e fora do fluxo de exclusão da LGPD.
    try { await auth.getUser(uid) } catch (e) {
      if (e?.code === 'auth/user-not-found') return { status: 404, body: { error: 'Usuário não encontrado' } }
      throw e
    }
    const ref = db.doc(`users/${uid}/data/${doc}`)
    await (method === 'PATCH' ? ref.set(v.data, { merge: true }) : ref.set(v.data))
    return { status: 200, body: { ok: true, uid, doc, mode: method === 'PATCH' ? 'merge' : 'replace' } }
  },

  async getSeries({ db, query, params: { uid, kind } }) {
    const r = parseRange(query)
    if (r.error) return { status: 400, body: { error: r.error } }
    const { FieldPath } = await import('firebase-admin/firestore')
    const { monthly } = DAY_SERIES[kind]

    // O app grava cada dia em dois lugares: o documento do dia e o espelho do
    // mês. Lemos os dois — dados antigos só existem no primeiro — e o mensal
    // vence, que é a mesma precedência do app.
    const [individual, months] = await Promise.all([
      db.collection(`users/${uid}/${kind}`)
        .where(FieldPath.documentId(), '>=', r.from)
        .where(FieldPath.documentId(), '<=', r.to)
        .get(),
      db.getAll(...monthsInRange(r.from, r.to).map(ym => db.doc(`users/${uid}/${monthly}/${ym}`))),
    ])

    const days = {}
    for (const d of individual.docs) days[d.id] = plain(d.data())
    for (const m of months) {
      if (!m.exists) continue
      for (const [date, entry] of Object.entries(m.data())) {
        if (date >= r.from && date <= r.to) days[date] = plain(entry)
      }
    }
    const sorted = Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b)))
    return { status: 200, body: { uid, kind, from: r.from, to: r.to, days: sorted } }
  },

  async getDay({ db, params: { uid, kind, date } }) {
    const { monthly } = DAY_SERIES[kind]
    const [m, d] = await db.getAll(
      db.doc(`users/${uid}/${monthly}/${date.slice(0, 7)}`),
      db.doc(`users/${uid}/${kind}/${date}`),
    )
    const entry = (m.exists ? m.data()?.[date] : undefined) ?? (d.exists ? d.data() : undefined)
    if (!entry) return { status: 404, body: { error: 'Sem registro nesse dia' } }
    return { status: 200, body: { uid, kind, date, data: plain(entry) } }
  },

  async writeDay({ db, auth, body, params: { uid, kind, date } }) {
    const v = validateDayWrite(kind, body)
    if (!v.ok) return { status: 400, body: { error: v.error } }
    try { await auth.getUser(uid) } catch (e) {
      if (e?.code === 'auth/user-not-found') return { status: 404, body: { error: 'Usuário não encontrado' } }
      throw e
    }
    const { FieldPath } = await import('firebase-admin/firestore')
    const { monthly, merge } = DAY_SERIES[kind]
    const monthRef = db.doc(`users/${uid}/${monthly}/${date.slice(0, 7)}`)
    const dayRef = db.doc(`users/${uid}/${kind}/${date}`)

    // Os dois lugares numa escrita só — o app nunca vê um sem o outro.
    // Hábitos: merge (água não apaga os hábitos do dia), igual a `saveDaily`.
    // Humor e diário: o registro do dia é substituído inteiro.
    const batch = db.batch()
    if (merge) {
      batch.set(monthRef, { [date]: v.data }, { merge: true })
      batch.set(dayRef, v.data, { merge: true })
    } else {
      batch.set(monthRef, { [date]: v.data }, { mergeFields: [new FieldPath(date)] })
      batch.set(dayRef, v.data)
    }
    await batch.commit()
    return { status: 200, body: { ok: true, uid, kind, date, mode: merge ? 'merge' : 'replace' } }
  },
}

// ── Entrada ──────────────────────────────────────────────────────────────────

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')

  const keys = configuredKeys()
  if (keys.length === 0) {
    console.error('[muse] MUSE_API_KEY ausente ou curta demais — API bloqueada')
    return res.status(503).json({ error: 'Muse API not configured' })
  }
  const authHeader = req.headers?.authorization || req.headers?.Authorization
  if (!checkApiKey(authHeader, keys)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  const key = keyFingerprint(authHeader)

  const rl = await rateLimit(`muse:${key}`, { limit: 600, windowMs: 60_000 })
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec))
    return res.status(429).json({ error: 'Too many requests' })
  }

  const url = new URL(req.url, 'http://local')
  const query = Object.fromEntries(url.searchParams)
  // Pelo rewrite o caminho chega em `__path`; sem ele (vercel dev, chamada
  // direta), vale o próprio caminho da URL.
  const pathname = query.__path != null
    ? `/${query.__path}`
    : url.pathname.replace(/^\/api\/muse/, '')
  delete query.__path
  const method = req.method

  const r = route(method, pathname)
  if (r.error) return res.status(r.status).json({ error: r.error })

  let db, auth
  try {
    [db, auth] = await Promise.all([getAdminDb(), getAdminAuth()])
  } catch (e) {
    console.error('[muse] firebase-admin indisponível:', e.message)
  }
  if (!db || !auth) return res.status(503).json({ error: 'Muse API unavailable' })

  let result
  try {
    result = await handlers[r.name]({ db, auth, method, query, params: r.params, body: readBody(req) })
  } catch (e) {
    console.error(`[muse] ${r.name} falhou:`, e)
    result = { status: 500, body: { error: 'Erro interno' } }
  }

  // Rastro de toda chamada que passou da autenticação. Esperado antes de
  // responder: na Vercel, trabalho depois da resposta pode ser cortado.
  // `expiresAt` é para uma política de TTL no console do Firestore.
  const now = Date.now()
  await db.collection('museAudit').add({
    at: now,
    key,
    method,
    route: r.name,
    path: pathname,
    uid: r.params.uid ?? null,
    status: result.status,
    expiresAt: new Date(now + AUDIT_TTL_MS),
  }).catch(e => console.error('[muse] auditoria falhou:', e.message))

  return res.status(result.status).json(result.body)
}
