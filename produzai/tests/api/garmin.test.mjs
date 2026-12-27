import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import {
  canUseGarmin, looksLikeApiKey, resolveToday, daysToFetch,
  parseSleep, parseStress, parseBodyBattery, parseActivities, activityType, mergeDays,
} from '../../api/garmin/_lib.js'
import { encryptionKey, seal, unseal } from '../../api/_crypto.js'
import { createHandler } from '../../api/garmin/index.js'
import { GOOD_KEY, fakeGarmin, memoryDb } from '../../api/garmin/_fixtures.mjs'

const TODAY = new Date().toISOString().slice(0, 10)
const HEX = 'ab'.repeat(32)
const ACTIVITY = {
  activityId: 987, activityName: 'Rodagem', startTimeLocal: `${TODAY} 06:10:00`, activityType: { typeKey: 'trail_running' },
  distance: 10040, duration: 3010.4, calories: 640, averageHR: 148.6, elevationGain: 120, aerobicTrainingEffect: 3.4,
}

before(() => {
  process.env.INTEGRATIONS_ENC_KEY = HEX
  process.env.GARMIN_PERSONAL_EMAILS = 'dono@teste.dev'
})

function setup({ user = { localId: 'u1', email: 'dono@teste.dev' }, active = true, garmin = {}, db = memoryDb() } = {}) {
  const fake = fakeGarmin({ today: TODAY, activities: [ACTIVITY], ...garmin })
  const handler = createHandler({
    verify: async () => user, entitlement: async () => ({ active, reason: 'expired' }),
    getDb: async () => db, limit: async () => ({ allowed: true }), fetchFn: fake.fetchFn,
  })
  const call = async (action, body = {}) => {
    const out = { status: 200 }
    const res = {
      setHeader() {}, status(s) { out.status = s; return res }, json(b) { out.body = b; return res },
    }
    await handler({ method: 'POST', body: { action, today: TODAY, ...body } }, res)
    return out
  }
  return { call, db, fake }
}

test('lista vazia não libera ninguém', () => {
  assert.equal(canUseGarmin({ localId: 'u1', email: 'a@b.c' }, {}), false)
  assert.equal(canUseGarmin({}, { GARMIN_PERSONAL_EMAILS: ' , ' }), false)
  assert.equal(canUseGarmin({ email: 'A@b.c' }, { GARMIN_PERSONAL_EMAILS: 'x@y.z, a@B.c' }), true)
})

test('chave cifrada abre só para o dono e não aparece no texto', () => {
  const k = encryptionKey(HEX)
  const s = seal(GOOD_KEY, 'u1', k)
  assert.ok(!s.includes('GCDC'))
  assert.equal(unseal(s, 'u1', k), GOOD_KEY)
  assert.throws(() => unseal(s, 'u2', k))
  assert.throws(() => unseal(s, 'u1', encryptionKey('cd'.repeat(32))))
  assert.equal(encryptionKey('curta'), null)
})

test('formato da chave', () => {
  assert.ok(looksLikeApiKey(GOOD_KEY))
  assert.ok(!looksLikeApiKey('GCDC_curta'))
  assert.ok(!looksLikeApiKey(`${GOOD_KEY}\nX-Injetado: 1`))
})

test('hoje do aparelho vale até um dia de distância', () => {
  const now = Date.parse('2026-12-27T01:00:00Z')
  assert.equal(resolveToday('2026-12-26', now), '2026-12-26')
  assert.equal(resolveToday('2020-01-01', now), '2026-12-27')
  assert.equal(resolveToday('lixo', now), '2026-12-27')
})

test('janela: 14 dias na primeira, no mínimo 3 depois', () => {
  const now = Date.now()
  assert.equal(daysToFetch(null, now), 14)
  assert.equal(daysToFetch(now - 3_600_000, now), 3)
  assert.equal(daysToFetch(now - 90 * 86_400_000, now), 14)
})

test('dia sem medida some, nunca vira zero', () => {
  assert.equal(parseSleep({ sleepTimeSeconds: null }), null)
  assert.deepEqual(parseStress([{ calendarDate: TODAY, values: { overallStressLevel: -1 } }]), {})
  assert.deepEqual(parseBodyBattery([{ date: TODAY, charged: null, drained: null, bodyBatteryValuesArray: [[1, 0]] }]), {})
})

test('sono aceita os dois formatos (plano e dentro de dailySleepDTO)', () => {
  const s = { sleepTimeSeconds: 27000, deepSleepSeconds: 3600 }
  assert.equal(parseSleep(s).sleepMin, 450)
  assert.deepEqual(parseSleep({ dailySleepDTO: s }), parseSleep(s))
})

test('atividade convertida para as unidades do app', () => {
  assert.deepEqual(parseActivities([ACTIVITY]), [{
    garminId: '987', type: 'Corrida', name: 'Rodagem', rawDate: TODAY, durationMin: 50,
    dist: 10.04, cal: 640, hr: 149, elev: 120, effort: 3,
  }])
  assert.deepEqual(parseActivities([{ ...ACTIVITY, duration: 20 }, { activityId: 1 }, null]), [])
  assert.equal(activityType('strength_training'), 'Academia')
  assert.equal(activityType('lap_swimming'), 'Natação')
  assert.equal(activityType('kitesurfing'), 'Outro')
})

test('junção preserva o que não veio e descarta o que passou de 60 dias', () => {
  const m = mergeDays({ '2026-12-26': { hrv: 60, steps: 10 }, '2026-01-01': { hrv: 1 } }, { '2026-12-26': { steps: 99 } }, '2026-12-26')
  assert.deepEqual(m, { '2026-12-26': { hrv: 60, steps: 99 } })
})

test('conta fora da lista não vê nem usa', async () => {
  const { call, fake } = setup({ user: { localId: 'x', email: 'assinante@teste.dev' } })
  assert.equal((await call('status')).body.available, false)
  assert.equal((await call('connect', { apiKey: GOOD_KEY })).status, 403)
  assert.equal((await call('sync')).status, 403)
  assert.equal(fake.calls.length, 0)
})

test('sem login é 401; assinatura vencida é 402, mas ainda desvincula', async () => {
  assert.equal((await setup({ user: null }).call('status')).status, 401)
  const { call, db } = setup({ active: false })
  await db.doc('garminLinks/u1').set({ sealedKey: 'x' })
  assert.equal((await call('sync')).status, 402)
  assert.equal((await call('disconnect')).status, 200)
  assert.equal(db.store.size, 0)
})

test('chave recusada pela Garmin não é guardada', async () => {
  const { call, db } = setup({ garmin: { state: { keyOk: false } } })
  const r = await call('connect', { apiKey: GOOD_KEY })
  assert.equal(r.status, 409)
  assert.equal(r.body.reason, 'invalid-key')
  assert.equal(db.store.size, 0)
})

test('vincular e sincronizar: a chave não volta nem fica legível', async () => {
  const { call, db } = setup()
  const c = await call('connect', { apiKey: ` ${GOOD_KEY}\n` })
  assert.equal(c.body.linked, true)
  const s = await call('sync')
  assert.equal(s.status, 200)
  assert.deepEqual(s.body.failed, [])
  assert.deepEqual(s.body.days[TODAY], {
    energy: 71, energyAt: 3000, energyMax: 88, energyCharged: 60, energyDrained: 25,
    hrv: 63, hrvWeekly: 60, hrvStatus: 'BALANCED', stress: 28, steps: 9120, stepGoal: 8000, vo2max: 51.3,
    sleepMin: 450, deepMin: 90, lightMin: 240, remMin: 120, awakeMin: 10, sleepScore: 84, restingHr: 52,
  })
  assert.equal(s.body.activities[0].garminId, '987')
  const everything = JSON.stringify([c.body, s.body, ...db.store.values()])
  assert.ok(!everything.includes(GOOD_KEY))
  assert.ok(!JSON.stringify([c.body, s.body]).includes('sealedKey'))
})

test('uma métrica fora do ar não derruba as outras nem apaga o que havia', async () => {
  const db = memoryDb()
  const ok = setup({ db })
  await ok.call('connect', { apiKey: GOOD_KEY })
  await ok.call('sync')
  const full = db.store.get('garminLinks/u1').lastFullSyncAt
  const s = await setup({ db, garmin: { down: ['hrv'] } }).call('sync')
  assert.deepEqual(s.body.failed, ['HRV'])
  assert.equal(s.body.days[TODAY].hrv, 63)
  assert.equal(db.store.get('garminLinks/u1').lastFullSyncAt, full)
})

test('tudo fora do ar é 502 e os dados continuam lá', async () => {
  const db = memoryDb()
  const ok = setup({ db })
  await ok.call('connect', { apiKey: GOOD_KEY }); await ok.call('sync')
  const r = await setup({ db, garmin: { down: ['/'] } }).call('sync')
  assert.equal(r.status, 502)
  assert.equal(db.store.get('users/u1/data/garmin').days[TODAY].hrv, 63)
})

test('chave revogada depois de vinculada fica marcada', async () => {
  const db = memoryDb()
  await setup({ db }).call('connect', { apiKey: GOOD_KEY })
  const dead = setup({ db, garmin: { state: { keyOk: false } } })
  assert.equal((await dead.call('sync')).status, 409)
  assert.equal((await dead.call('status')).body.keyInvalid, true)
})

test('conta sem relógio sincroniza vazia, sem inventar número', async () => {
  const { call } = setup({ garmin: { empty: true } })
  await call('connect', { apiKey: GOOD_KEY })
  const s = await call('sync')
  assert.equal(s.status, 200)
  assert.deepEqual(s.body.days, {})
  assert.deepEqual(s.body.activities, [])
})

test('sem INTEGRATIONS_ENC_KEY nada é guardado', async () => {
  delete process.env.INTEGRATIONS_ENC_KEY
  try {
    const { call, db } = setup()
    assert.equal((await call('connect', { apiKey: GOOD_KEY })).status, 503)
    assert.equal(db.store.size, 0)
  } finally { process.env.INTEGRATIONS_ENC_KEY = HEX }
})
