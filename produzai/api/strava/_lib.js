// Strava sem rede e sem banco: vagas, o `state` do OAuth e a conversão das
// atividades. As restrições de uso dos dados estão em docs/STRAVA.md.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** Quantos atletas o Strava deixa conectar ao app ("Número de atletas que podem
 *  se conectar", em strava.com/settings/api). Quem manda é o Strava; saber aqui
 *  evita mandar a pessoa até lá para ouvir um não. */
export function maxAthletes(raw = process.env.STRAVA_MAX_ATHLETES) {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : 10
}

// ── state ────────────────────────────────────────────────────────────────────
//
// Amarra a volta do Strava à conta que pediu. Sem isto, um link preparado por
// outra pessoa vincularia o Strava dela (ou o seu) na conta errada.

const STATE_TTL_MS = 10 * 60_000
const sign = (body, uid, key) => createHmac('sha256', key).update(`strava-state|${uid}|${body}`).digest('base64url')

export function makeState(uid, key, now = Date.now()) {
  const body = `${now + STATE_TTL_MS}.${randomBytes(12).toString('base64url')}`
  return `strava.${body}.${sign(body, uid, key)}`
}

export function checkState(state, uid, key, now = Date.now()) {
  const [tag, exp, nonce, mac, extra] = String(state || '').split('.')
  if (tag !== 'strava' || !mac || extra !== undefined || !(Number(exp) > now)) return false
  const want = Buffer.from(sign(`${exp}.${nonce}`, uid, key))
  const got = Buffer.from(mac)
  return want.length === got.length && timingSafeEqual(want, got)
}

/** Origem para onde o Strava devolve a pessoa. O domínio ainda é conferido por eles. */
export function safeOrigin(raw) {
  try {
    const u = new URL(String(raw))
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    return u.protocol === 'https:' || (local && u.protocol === 'http:') ? u.origin : null
  } catch { return null }
}

export const SCOPE = 'activity:read'

/** A pessoa pode desmarcar a permissão na tela do Strava e autorizar mesmo assim. */
export function grantsActivities(scope) {
  return String(scope || '').split(/[\s,]+/).some(s => s === 'activity:read' || s === 'activity:read_all')
}

// ── Atividades ───────────────────────────────────────────────────────────────

const pos = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

export function parseActivities(json) {
  return (Array.isArray(json) ? json : []).flatMap(a => {
    const id = String(a?.id_str ?? a?.id ?? '')
    if (!/^\d+$/.test(id) || !a.start_date_local) return []
    const meters = pos(a.distance)
    return [{
      id,
      name: String(a.name || 'Atividade').slice(0, 120),
      sport: String(a.sport_type || a.type || 'Workout'),
      date: String(a.start_date_local).slice(0, 10),
      movingSec: pos(a.moving_time),
      distanceKm: meters ? Math.round(meters / 10) / 100 : null,
      elevationM: pos(a.total_elevation_gain) ? Math.round(a.total_elevation_gain) : null,
      avgHr: pos(a.average_heartrate) ? Math.round(a.average_heartrate) : null,
      // Exibido porque o Strava exige crédito quando a origem é um Garmin.
      device: a.device_name ? String(a.device_name).slice(0, 60) : null,
    }]
  })
}
