// POST /api/strava  { action: 'status' | 'start' | 'finish' | 'activities' | 'disconnect' }
//
// As atividades passam por aqui e NÃO são gravadas: o Strava limita o cache a 7
// dias e proíbe levá-las para IA ou para a tela de outra pessoa. Fora do
// Firestore, elas não alcançam o Coach, o link do treinador nem os rankings.
// No banco ficam só os tokens, cifrados.

import { verifyToken } from '../ai/_auth.js'
import { rateLimit } from '../ai/_rateLimit.js'
import { getEntitlement } from '../_entitlement.js'
import { getAdminDb } from '../_admin.js'
import { encryptionKey, seal, unseal } from '../_crypto.js'
import { maxAthletes, makeState, checkState, safeOrigin, grantsActivities, parseActivities, SCOPE } from './_lib.js'
import { authorizeUrl, exchangeCode, refreshTokens, revoke, listActivities, StravaError } from './_client.js'

export const config = { maxDuration: 30 }

const HOUR = 3_600_000
const LIMITS = { status: 120, start: 20, finish: 20, activities: 30, disconnect: 20 }
/** Renova antes de vencer, para o token não morrer no meio da chamada. */
const REFRESH_MARGIN_MS = 10 * 60_000

const MESSAGES = {
  revoked:        [409, 'O Strava não reconhece mais a autorização. Conecte de novo.'],
  refused:        [403, 'O Strava não liberou a conexão agora. Tente mais tarde; se continuar, fale com o suporte.'],
  'rate-limited': [429, 'Limite de consultas do Strava atingido. Tente daqui a 15 minutos.'],
  unavailable:    [502, 'O Strava não respondeu. Tente de novo em alguns minutos.'],
}

export function createHandler({
  verify = verifyToken,
  entitlement = getEntitlement,
  getDb = () => getAdminDb('strava'),
  limit = rateLimit,
  fetchFn = (...a) => fetch(...a),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

    const user = await verify(req)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })
    const uid = user.localId
    const body = req.body ?? {}
    const { action } = body
    if (!Object.hasOwn(LIMITS, action ?? '')) return res.status(400).json({ error: 'Ação inválida' })

    const rl = await limit(`strava-${action}:${uid}`, { limit: LIMITS[action], windowMs: HOUR })
    if (!rl.allowed) return res.status(429).json({ error: 'Muitas tentativas. Aguarde um pouco.', reason: 'rate-limited' })

    const db = await getDb()
    const key = encryptionKey()
    const app = { clientId: process.env.STRAVA_CLIENT_ID, clientSecret: process.env.STRAVA_CLIENT_SECRET, fetchFn }
    const configured = !!(key && app.clientId && app.clientSecret)
    if (!db || (!configured && action !== 'disconnect')) {
      return res.status(503).json({ error: 'Strava não configurado no servidor.', reason: 'not-configured' })
    }

    const ref = db.doc(`stravaLinks/${uid}`)
    const owner = `strava:${uid}`
    const save = t => ref.set({ sealed: seal(JSON.stringify([t.access, t.refresh]), owner, key), expiresAt: t.expiresAt })
    const load = async () => {
      const snap = await ref.get()
      if (!snap.exists) return null
      const d = snap.data()
      try {
        const [access, refresh] = JSON.parse(unseal(d.sealed, owner, key))
        return { access, refresh, expiresAt: d.expiresAt }
      } catch {
        throw new StravaError('revoked', 'não decifrou')
      }
    }

    /** O refresh token muda a cada uso e o anterior morre na hora. */
    async function renew(tokens) {
      try {
        const next = await refreshTokens(tokens.refresh, app)
        await save(next)
        return next
      } catch (e) {
        // Outra aba pode ter renovado no mesmo instante: o que ela gravou vale.
        const current = e.reason === 'revoked' ? await load() : null
        if (current && current.refresh !== tokens.refresh) return current
        throw e
      }
    }

    try {
      if (action === 'status') return res.json({ available: true, linked: (await ref.get()).exists })

      if (action === 'disconnect') {
        let revoked = true
        try {
          const tokens = configured ? await load() : null
          if (tokens) await revoke(tokens.refresh, app)
        } catch (e) {
          console.error('[strava] revogação falhou:', e.message)
          revoked = false
        }
        await ref.delete()
        return res.json({ available: true, linked: false, revoked })
      }

      const ent = await entitlement(user)
      if (!ent.active) return res.status(402).json({ error: 'Assinatura necessária para usar este recurso.', reason: ent.reason })

      if (action === 'start') {
        const origin = safeOrigin(req.headers?.origin)
        if (!origin) return res.status(400).json({ error: 'Origem inválida.', reason: 'bad-origin' })
        // Reconectar não ocupa vaga nova.
        const [mine, used] = await Promise.all([ref.get(), db.collection('stravaLinks').count().get()])
        if (!mine.exists && used.data().count >= maxAthletes()) {
          console.warn('[strava] vagas esgotadas:', used.data().count)
          return res.status(409).json({ error: 'As vagas do Strava estão esgotadas no momento. Estamos pedindo mais ao Strava; tente de novo em alguns dias.', reason: 'full' })
        }
        return res.json({ url: authorizeUrl({ clientId: app.clientId, origin, state: makeState(uid, key), scope: SCOPE }) })
      }

      if (action === 'finish') {
        if (!checkState(body.state, uid, key)) {
          return res.status(400).json({ error: 'Esta autorização venceu ou não é desta conta. Tente conectar de novo.', reason: 'bad-state' })
        }
        if (typeof body.code !== 'string' || !body.code) return res.status(400).json({ error: 'Código ausente.', reason: 'bad-code' })
        const tokens = await exchangeCode(body.code, app)
        if (!grantsActivities(tokens.scope ?? body.scope)) {
          await revoke(tokens.refresh, app).catch(() => {})
          return res.status(400).json({ error: 'Faltou marcar a permissão de ver suas atividades na tela do Strava.', reason: 'missing-scope' })
        }
        await save(tokens)
        return res.json({ available: true, linked: true })
      }

      // ── activities ──
      let tokens = await load()
      if (!tokens) return res.status(404).json({ error: 'Strava não conectado.', reason: 'not-linked' })
      if (tokens.expiresAt - Date.now() < REFRESH_MARGIN_MS) tokens = await renew(tokens)
      return res.json({ activities: parseActivities(await listActivities(tokens.access, app)) })
    } catch (e) {
      if (!(e instanceof StravaError)) {
        console.error('[strava] erro inesperado:', action, e.message)
        return res.status(500).json({ error: 'Erro ao falar com o Strava.', reason: 'error' })
      }
      console.error('[strava]', action, e.message)
      // Autorização cancelada do lado do Strava: o token guardado não serve mais.
      if (e.reason === 'revoked' && action === 'activities') await ref.delete().catch(() => {})
      const [status, error] = MESSAGES[e.reason]
      return res.status(status).json({ error, reason: e.reason })
    }
  }
}

export default createHandler()
