// Cliente da Garmin Connect Personal API. Só leitura.
// Referência: https://developer.garmin.com/gc-developer-program/personal/personal-api
// Caminhos conferidos em https://github.com/garmin/connect-personal-api-python

import {
  shiftDay, parseSleep, parseHeartRate, parseHrv, parseStress, parseSteps,
  parseBodyBattery, parseVo2, parseActivities,
} from './_lib.js'

const BASE = 'https://personal.connectapi.garmin.com'
const TIMEOUT_MS = 10_000
const CONCURRENCY = 6

export class GarminError extends Error {
  /** @param {'invalid-key'|'rate-limited'|'unavailable'} reason */
  constructor(reason, detail = '') {
    super(`garmin ${reason} ${detail}`.trim())
    this.reason = reason
  }
}

function reasonFor(status) {
  if (status === 401 || status === 403) return 'invalid-key'
  return status === 429 ? 'rate-limited' : 'unavailable'
}

async function request(fetchFn, path, init) {
  let res
  try {
    res = await fetchFn(BASE + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new GarminError('unavailable', e.name)
  }
  // Só status e caminho: o corpo e os cabeçalhos podem carregar a credencial.
  if (!res.ok) throw new GarminError(reasonFor(res.status), `${res.status} ${path.split('?')[0]}`)
  return res
}

/** Troca a chave por um token de 24 h. É também o teste de que a chave vale. */
export async function exchangeToken(apiKey, fetchFn = fetch) {
  const res = await request(fetchFn, '/personalapitoken-service/personal-api/personal-api-key/token', {
    method: 'POST', headers: { Authorization: `ApiKey ${apiKey}`, Accept: '*/*' },
  })
  const token = (await res.text()).trim()
  if (!token) throw new GarminError('unavailable', 'token vazio')
  return token
}

async function pool(jobs) {
  const results = new Array(jobs.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
    while (next < jobs.length) {
      const i = next++
      try { results[i] = { ok: true, value: await jobs[i].run() } }
      catch (error) { results[i] = { ok: false, error } }
    }
  }))
  return results
}

/**
 * Busca `days` dias terminando em `today`.
 *
 * Uma métrica que falha não derruba as outras: volta em `failed` e o valor que
 * o app já tinha fica como está. Se TUDO falhar, aí sim é erro.
 */
export async function fetchAll(token, { today, days, fetchFn = fetch }) {
  const start = shiftDay(today, -(days - 1))
  const get = async path => {
    const res = await request(fetchFn, path, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    const text = await res.text()   // 204 = sem dados
    return text ? JSON.parse(text) : null
  }

  const range = `${start}/${today}`
  const query = `startDate=${start}&endDate=${today}`
  const dates = Array.from({ length: days }, (_, i) => shiftDay(start, i))
  const single = (day, parsed) => (parsed ? { [day]: parsed } : {})

  const jobs = [
    { name: 'atividades', kind: 'activities', run: async () => parseActivities(await get(`/activitylist-service/activities/search/activities?start=0&limit=100&${query}`)) },
    { name: 'energia', run: async () => parseBodyBattery(await get(`/wellness-service/wellness/bodyBattery/reports/daily?${query}`)) },
    { name: 'HRV', run: async () => parseHrv(await get(`/hrv-service/hrv/daily/${range}`)) },
    { name: 'estresse', run: async () => parseStress(await get(`/usersummary-service/stats/stress/daily/${range}`)) },
    { name: 'passos', run: async () => parseSteps(await get(`/usersummary-service/stats/steps/daily/${range}`)) },
    { name: 'VO₂ máx', run: async () => parseVo2(await get(`/metrics-service/metrics/maxmet/daily/${range}`)) },
    ...dates.flatMap(d => [
      { name: 'sono', run: async () => single(d, parseSleep(await get(`/sleep-service/sleep/dailySleep?date=${d}`))) },
      { name: 'FC de repouso', run: async () => single(d, parseHeartRate(await get(`/wellness-service/wellness/dailyHeartRate?date=${d}`))) },
    ]),
  ]

  const results = await pool(jobs)
  if (results.every(r => !r.ok)) {
    throw results[0].error instanceof GarminError ? results[0].error : new GarminError('unavailable')
  }

  const out = { days: {}, activities: [], failed: [] }
  results.forEach((r, i) => {
    if (!r.ok) {
      console.error('[garmin] métrica falhou:', jobs[i].name, r.error.message)
      if (!out.failed.includes(jobs[i].name)) out.failed.push(jobs[i].name)
    } else if (jobs[i].kind === 'activities') {
      out.activities = r.value
    } else {
      for (const [day, v] of Object.entries(r.value)) out.days[day] = { ...out.days[day], ...v }
    }
  })
  return out
}
