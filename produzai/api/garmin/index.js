// POST /api/garmin   { action: 'status' | 'connect' | 'sync' | 'disconnect' }
//
// Vínculo com o Garmin Connect pela Personal API.
//
//  - A chave do usuário entra uma vez, é cifrada e fica em `garminLinks/{uid}`,
//    que as regras do Firestore negam ao navegador. Ela nunca volta na resposta.
//  - As métricas vão para `users/{uid}/data/garmin`.
//  - Os TREINOS não são gravados aqui: `data/workouts` é uma lista inteira que o
//    app regrava a cada mudança, e escrever dos dois lados perderia treino. O
//    servidor devolve as atividades e o app as junta à própria lista.

import { verifyToken } from '../ai/_auth.js'
import { rateLimit } from '../ai/_rateLimit.js'
import { getEntitlement } from '../_entitlement.js'
import { getAdminDb } from '../_admin.js'
import { encryptionKey, seal, unseal } from '../_crypto.js'
import {
  canUseGarmin, looksLikeApiKey, resolveToday, daysToFetch, mergeDays,
} from './_lib.js'
import { exchangeToken, fetchAll, GarminError } from './_client.js'

export const config = { maxDuration: 60 }

const HOUR = 3_600_000
const LIMITS = { connect: 10, sync: 20, status: 120, disconnect: 20 }

const MESSAGES = {
  'invalid-key':  [409, 'A Garmin recusou a chave. Ela pode ter expirado ou sido apagada.'],
  'rate-limited': [429, 'A Garmin pediu para esperar. Tente de novo mais tarde.'],
  'unavailable':  [502, 'A Garmin não respondeu. Tente de novo em alguns minutos.'],
}

const publicLink = d => ({
  linked: !!d?.sealedKey,
  keyHint: d?.keyHint ?? null,
  linkedAt: d?.linkedAt ?? null,
  lastSyncAt: d?.lastSyncAt ?? null,
  keyInvalid: !!d?.keyInvalid,
})

/** Dependências injetáveis: os testes trocam rede, banco e login. */
export function createHandler({
  verify = verifyToken,
  entitlement = getEntitlement,
  getDb = () => getAdminDb('garmin'),
  limit = rateLimit,
  fetchFn = (...a) => fetch(...a),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

    const user = await verify(req)
    if (!user) return res.status(401).json({ error: 'Unauthorized' })
    const uid = user.localId
    const { action, apiKey, today: rawToday } = req.body ?? {}
    if (!Object.hasOwn(LIMITS, action ?? '')) return res.status(400).json({ error: 'Ação inválida' })

    // Desvincular fica fora das travas de conta e pagamento: quem perdeu o
    // acesso ainda tem o direito de apagar a própria chave (LGPD, art. 18).
    if (action !== 'disconnect' && !canUseGarmin(user)) {
      return action === 'status'
        ? res.json({ available: false, ...publicLink(null) })
        : res.status(403).json({ error: 'Vínculo com o Garmin não liberado para esta conta.', reason: 'not-allowed' })
    }

    const rl = await limit(`garmin-${action}:${uid}`, { limit: LIMITS[action], windowMs: HOUR })
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec))
      return res.status(429).json({ error: 'Muitas tentativas. Aguarde um pouco.', reason: 'rate-limited' })
    }

    const db = await getDb()
    const key = encryptionKey()
    if (!db || (!key && action !== 'disconnect')) {
      return res.status(503).json({ error: 'Integração com o Garmin não configurada no servidor.', reason: 'not-configured' })
    }

    const linkRef = db.doc(`garminLinks/${uid}`)
    const dataRef = db.doc(`users/${uid}/data/garmin`)

    try {
      if (action === 'disconnect') {
        await Promise.all([linkRef.delete(), dataRef.delete()])
        return res.json({ available: canUseGarmin(user), ...publicLink(null) })
      }

      const snap = await linkRef.get()
      const link = snap.exists ? snap.data() : null
      if (action === 'status') return res.json({ available: true, ...publicLink(link) })

      const ent = await entitlement(user)
      if (!ent.active) return res.status(402).json({ error: 'Assinatura necessária para usar este recurso.', reason: ent.reason })

      if (action === 'connect') {
        const clean = String(apiKey ?? '').trim()
        if (!looksLikeApiKey(clean)) {
          return res.status(400).json({ error: 'Isso não parece uma chave da Garmin. Ela começa com GCDC_.', reason: 'bad-format' })
        }
        await exchangeToken(clean, fetchFn)
        const next = {
          sealedKey: seal(clean, uid, key),
          keyHint: clean.slice(-4),
          linkedAt: Date.now(),
          lastSyncAt: null,
          keyInvalid: false,
        }
        await linkRef.set(next)
        return res.json({ available: true, ...publicLink(next) })
      }

      // ── sync ──
      if (!link?.sealedKey) return res.status(404).json({ error: 'Garmin não vinculado.', reason: 'not-linked' })

      let plain
      try {
        plain = unseal(link.sealedKey, uid, key)
      } catch {
        // INTEGRATIONS_ENC_KEY trocada: só o usuário pode informar a chave de novo.
        throw new GarminError('invalid-key', 'não decifrou')
      }

      const today = resolveToday(rawToday)
      const fetched = await fetchAll(await exchangeToken(plain, fetchFn), {
        today, days: daysToFetch(link.lastFullSyncAt), fetchFn,
      })

      const prev = await dataRef.get()
      const days = mergeDays(prev.exists ? prev.data().days : {}, fetched.days, today)
      const now = Date.now()
      await dataRef.set({ days, updatedAt: now })

      // `lastSyncAt` é o que a tela mostra; a JANELA da próxima busca conta da
      // última vez em que tudo veio, para uma falha parcial não deixar buraco.
      const patch = { keyInvalid: false, lastSyncAt: now, ...(fetched.failed.length ? {} : { lastFullSyncAt: now }) }
      await linkRef.set(patch, { merge: true })

      return res.json({
        available: true,
        ...publicLink({ ...link, ...patch }),
        days,
        activities: fetched.activities,
        failed: fetched.failed,
      })
    } catch (e) {
      if (e instanceof GarminError) {
        console.error('[garmin]', action, e.message)
        if (e.reason === 'invalid-key' && action === 'sync') {
          await linkRef.set({ keyInvalid: true }, { merge: true }).catch(() => {})
        }
        const [status, error] = MESSAGES[e.reason]
        return res.status(status).json({ error, reason: e.reason })
      }
      console.error('[garmin] erro inesperado:', action, e.message)
      return res.status(500).json({ error: 'Erro ao falar com o Garmin.', reason: 'error' })
    }
  }
}

export default createHandler()
