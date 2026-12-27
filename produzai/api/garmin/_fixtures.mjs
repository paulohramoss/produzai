// Garmin e Firestore de mentira, para os testes e para o cenário do QA.
//
// Os nomes de campo de sono, FC e Body Battery foram conferidos na API real; os
// de HRV, estresse, passos, VO₂ e atividades seguem o Garmin Connect web e NÃO
// puderam ser conferidos (a conta usada na validação não tinha dados).

export const GOOD_KEY = 'GCDC_teste-0000.teste-1111.abcdefghijklmnop+/xyz.123456'

export function memoryDb(store = new Map()) {
  return {
    store,
    doc: path => ({
      async get() { const d = store.get(path); return { exists: d !== undefined, data: () => structuredClone(d) } },
      async set(data, opts) { store.set(path, structuredClone(opts?.merge ? { ...store.get(path), ...data } : data)) },
      async delete() { store.delete(path) },
    }),
    collection: name => ({
      count: () => ({ async get() { return { data: () => ({ count: [...store.keys()].filter(k => k.startsWith(`${name}/`)).length }) } } }),
    }),
  }
}

/** `down`: caminhos que respondem 500. `empty`: conta sem relógio. */
export function fakeGarmin({ today, activities = [], down = [], empty = false, state = { keyOk: true } }) {
  const calls = []
  const fetchFn = async (url, init) => {
    const u = new URL(url)
    calls.push({ path: u.pathname, auth: init.headers.Authorization })
    const reply = (status, body) => new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })

    if (u.pathname.endsWith('/personal-api-key/token')) {
      return state.keyOk && init.headers.Authorization === `ApiKey ${GOOD_KEY}` ? reply(200, 'jwt-falso') : reply(401)
    }
    if (init.headers.Authorization !== 'Bearer jwt-falso') return reply(401)
    if (down.some(d => u.pathname.includes(d))) return reply(500, 'erro')

    const date = u.searchParams.get('date')
    if (u.pathname.includes('dailySleep')) {
      return reply(200, empty || date !== today
        ? { sleepTimeSeconds: null, deepSleepSeconds: null }
        : { calendarDate: date, sleepTimeSeconds: 27000, deepSleepSeconds: 5400, lightSleepSeconds: 14400, remSleepSeconds: 7200, awakeSleepSeconds: 600, sleepScores: { overall: { value: 84 } } })
    }
    if (u.pathname.includes('dailyHeartRate')) return reply(200, { calendarDate: date, restingHeartRate: empty ? null : 52 })
    if (u.pathname.includes('bodyBattery')) {
      return reply(200, [empty
        ? { date: today, charged: null, drained: null, bodyBatteryValuesArray: [[1, 0], [2, 0]], bodyBatteryValueDescriptorDTOList: null }
        : { date: today, charged: 60, drained: 25, bodyBatteryValuesArray: [[1000, 30], [2000, 88], [3000, 71]] }])
    }
    if (empty) return u.pathname.includes('hrv') ? reply(204) : reply(200, [])
    if (u.pathname.includes('hrv')) return reply(200, { hrvSummaries: [{ calendarDate: today, lastNightAvg: 63, weeklyAvg: 60, status: 'BALANCED' }] })
    if (u.pathname.includes('stress')) return reply(200, [{ calendarDate: today, values: { overallStressLevel: 28 } }])
    if (u.pathname.includes('steps')) return reply(200, [{ calendarDate: today, totalSteps: 9120, stepGoal: 8000 }])
    if (u.pathname.includes('maxmet')) return reply(200, [{ generic: { calendarDate: today, vo2MaxPreciseValue: 51.3, vo2MaxValue: 51 } }])
    if (u.pathname.includes('activities')) return reply(200, activities)
    return reply(404)
  }
  return { fetchFn, calls, state }
}
