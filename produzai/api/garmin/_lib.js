// A parte da integração Garmin que dá para testar sem rede e sem Firestore:
// quem pode usar e como a resposta da Garmin vira os
// números que o app mostra.

// ── Quem pode vincular ───────────────────────────────────────────────────────

const list = v => String(v || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

/**
 * A Personal API da Garmin é de uso PESSOAL e os termos proíbem uso comercial.
 * O app cobra assinatura, então o vínculo não pode ser aberto aos assinantes:
 * só as contas listadas aqui o enxergam. Lista vazia = ninguém.
 *
 * Para abrir a todos, o caminho é o Garmin Connect Developer Program (OAuth).
 */
export function canUseGarmin(user, env = process.env) {
  const uid = String(user?.localId || '').toLowerCase()
  const email = String(user?.email || '').toLowerCase()
  return !!(uid && list(env.GARMIN_PERSONAL_UIDS).includes(uid))
      || !!(email && list(env.GARMIN_PERSONAL_EMAILS).includes(email))
}

export function looksLikeApiKey(s) {
  return typeof s === 'string' && /^GCDC_[A-Za-z0-9+/=._-]{20,400}$/.test(s)
}

// ── Datas ────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000

export function shiftDay(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

/**
 * O "hoje" é o do aparelho — o servidor só conhece UTC e à noite, no Brasil,
 * já está no dia seguinte. Aceito só a um dia do relógio do servidor.
 */
export function resolveToday(raw, now = Date.now()) {
  const utc = new Date(now).toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) return utc
  const ms = Date.parse(`${raw}T00:00:00Z`)
  if (Number.isNaN(ms) || Math.abs(ms - Date.parse(`${utc}T00:00:00Z`)) > DAY_MS) return utc
  return raw
}

/** Primeira vez: 14 dias. Depois, o que passou desde a última, com folga de 2
 *  dias — relógio que ficou sem sincronizar entrega dias atrasados. */
export const MAX_DAYS = 14
export function daysToFetch(lastSyncAt, now = Date.now()) {
  if (!lastSyncAt) return MAX_DAYS
  return Math.min(MAX_DAYS, Math.max(3, Math.ceil((now - lastSyncAt) / DAY_MS) + 2))
}

// ── Resposta da Garmin → números do app ──────────────────────────────────────
//
// Campo ausente ou null é "o relógio não mediu" e some do resultado; nunca vira
// zero. Zero de HRV ou de sono seria um dado falso na tela de quem decide treino.

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const pos = v => { const n = num(v); return n !== null && n > 0 ? n : null }
const arr = v => (Array.isArray(v) ? v : [])

function compact(obj) {
  const out = Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined))
  return Object.keys(out).length ? out : null
}

export function parseSleep(json) {
  const s = json?.dailySleepDTO ?? json
  const total = pos(s?.sleepTimeSeconds)
  if (!total) return null
  const min = v => { const n = num(v); return n === null ? null : Math.round(n / 60) }
  return compact({
    sleepMin: Math.round(total / 60),
    deepMin: min(s.deepSleepSeconds),
    lightMin: min(s.lightSleepSeconds),
    remMin: min(s.remSleepSeconds),
    awakeMin: min(s.awakeSleepSeconds),
    sleepScore: pos(s.sleepScores?.overall?.value),
  })
}

export function parseHeartRate(json) {
  return compact({ restingHr: pos(json?.restingHeartRate) })
}

/** Lista por dia → { '2026-12-20': {...} }, ignorando dias sem medida. */
function byDay(items, dayOf, pick) {
  const out = {}
  for (const it of items) {
    const day = dayOf(it)
    const v = typeof day === 'string' ? pick(it) : null
    if (v) out[day.slice(0, 10)] = v
  }
  return out
}

export function parseHrv(json) {
  return byDay(arr(json?.hrvSummaries), s => s?.calendarDate, s => compact({
    hrv: pos(s.lastNightAvg),
    hrvWeekly: pos(s.weeklyAvg),
    hrvStatus: typeof s.status === 'string' && s.status !== 'NONE' ? s.status : null,
  }))
}

export function parseStress(json) {
  // Garmin usa -1/-2 para "sem medida".
  return byDay(arr(json), s => s?.calendarDate, s => compact({
    stress: pos(s.values?.overallStressLevel ?? s.overallStressLevel),
  }))
}

export function parseSteps(json) {
  return byDay(arr(json), s => s?.calendarDate, s => compact({
    steps: pos(s.totalSteps),
    stepGoal: pos(s.totalSteps) ? pos(s.stepGoal) : null,
  }))
}

export function parseBodyBattery(json) {
  return byDay(arr(json), d => d?.date, d => {
    // Conta sem relógio devolve os dias com pontos de preenchimento e carga
    // null — sem esta guarda viraria "energia 0".
    if (num(d.charged) === null && num(d.drained) === null) return null
    const levelIdx = arr(d.bodyBatteryValueDescriptorDTOList)
      .find(x => x?.bodyBatteryValueDescriptorKey === 'bodyBatteryLevel')?.bodyBatteryValueDescriptorIndex
    const points = arr(d.bodyBatteryValuesArray)
      .map(p => ({ at: num(p?.[0]), level: num(p?.[levelIdx ?? (p?.length > 2 ? 2 : 1)]) }))
      .filter(p => p.at !== null && p.level !== null && p.level >= 0 && p.level <= 100)
    const last = points[points.length - 1]
    return compact({
      energy: last?.level ?? null,
      energyAt: last?.at ?? null,
      energyMax: points.length ? Math.max(...points.map(p => p.level)) : null,
      energyCharged: num(d.charged),
      energyDrained: num(d.drained),
    })
  })
}

export function parseVo2(json) {
  return byDay(arr(json).map(x => x?.generic).filter(Boolean), g => g.calendarDate, g => compact({
    vo2max: pos(g.vo2MaxPreciseValue) ?? pos(g.vo2MaxValue),
  }))
}

// ── Atividades ───────────────────────────────────────────────────────────────

const TYPE_RULES = [
  [/run/, 'Corrida'],
  [/walk|hik/, 'Caminhada'],
  [/cycl|bik|ride|bmx/, 'Ciclismo'],
  [/swim/, 'Natação'],
  [/soccer|football/, 'Futebol'],
  [/strength|cardio|hiit|yoga|pilates|elliptical|stair|row|fitness|gym/, 'Academia'],
]

export function activityType(typeKey) {
  const k = String(typeKey || '').toLowerCase()
  return TYPE_RULES.find(([re]) => re.test(k))?.[1] ?? 'Outro'
}

/** Efeito de treino da Garmin (0 a 5) → esforço do app (1 a 5). */
export function effortFrom(a) {
  const te = Math.max(num(a.aerobicTrainingEffect) ?? 0, num(a.anaerobicTrainingEffect) ?? 0)
  return te > 0 ? Math.min(5, Math.max(1, Math.round(te))) : null
}

/** Abaixo disto é toque acidental no botão, não treino. */
const MIN_ACTIVITY_SEC = 120

export function parseActivities(json) {
  return arr(json).flatMap(a => {
    const id = a?.activityId
    const sec = pos(a?.duration)
    const day = String(a?.startTimeLocal || '').slice(0, 10)
    if (!id || !sec || sec < MIN_ACTIVITY_SEC || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return []
    return [compact({
      garminId: String(id),
      type: activityType(a.activityType?.typeKey),
      name: String(a.activityName || '').trim().slice(0, 80) || null,
      rawDate: day,
      durationMin: Math.max(1, Math.round(sec / 60)),
      dist: pos(a.distance) ? Math.round(a.distance / 10) / 100 : null,
      cal: pos(a.calories) ? Math.round(a.calories) : null,
      hr: pos(a.averageHR) ? Math.round(a.averageHR) : null,
      elev: pos(a.elevationGain) ? Math.round(a.elevationGain) : null,
      effort: effortFrom(a),
    })]
  })
}

// ── Junção com o que já estava guardado ──────────────────────────────────────

export const KEEP_DAYS = 60

/** Campo novo vence; campo que não veio desta vez continua o que era. */
export function mergeDays(prev, next, today) {
  const oldest = shiftDay(today, -(KEEP_DAYS - 1))
  const out = {}
  for (const day of new Set([...Object.keys(prev || {}), ...Object.keys(next || {})])) {
    if (day >= oldest) out[day] = { ...prev?.[day], ...next?.[day] }
  }
  return out
}
