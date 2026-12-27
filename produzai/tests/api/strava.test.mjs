import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { maxAthletes, makeState, checkState, safeOrigin, grantsActivities, parseActivities } from '../../api/strava/_lib.js'
import { createHandler } from '../../api/strava/index.js'
import { fakeStrava, RUN } from '../../api/strava/_fixtures.mjs'
import { memoryDb } from '../../api/garmin/_fixtures.mjs'

const KEY = Buffer.from('ab'.repeat(32), 'hex')

before(() => Object.assign(process.env, {
  INTEGRATIONS_ENC_KEY: 'ab'.repeat(32), STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 'segredo-de-teste',
}))

function setup({ user = { localId: 'u1', email: 'dono@teste.dev' }, active = true, strava = {}, db = memoryDb() } = {}) {
  const fake = fakeStrava({ activities: [RUN], ...strava })
  const handler = createHandler({
    verify: async () => user, entitlement: async () => ({ active }), getDb: async () => db,
    limit: async () => ({ allowed: true }), fetchFn: fake.fetchFn,
  })
  const call = async (action, body = {}) => {
    const out = { status: 200 }
    const res = { setHeader() {}, status(s) { out.status = s; return res }, json(b) { out.body = b; return res } }
    await handler({ method: 'POST', headers: { origin: 'https://app.teste' }, body: { action, ...body } }, res)
    return out
  }
  const link = async () => {
    const url = new URL((await call('start')).body.url)
    return call('finish', { code: 'codigo-bom', state: url.searchParams.get('state'), scope: 'read,activity:read' })
  }
  return { call, link, db, ...fake }
}

test('vagas: 10 por padrão, ajustável, e valor inválido não abre nem fecha tudo', () => {
  assert.equal(maxAthletes(undefined), 10)
  assert.equal(maxAthletes('50'), 50)
  for (const bad of ['', '0', '-1', 'abc']) assert.equal(maxAthletes(bad), 10)
})

test('qualquer assinante conecta; sem vaga explica, e quem já está dentro reconecta', async () => {
  const db = memoryDb()
  for (let i = 0; i < 9; i++) await db.doc(`stravaLinks/outro${i}`).set({})
  const tenth = setup({ user: { localId: 'u10', email: 'atleta@teste.dev' }, db })
  assert.equal((await tenth.link()).body.linked, true)
  const late = await setup({ user: { localId: 'u11', email: 'z@teste.dev' }, db }).call('start')
  assert.equal(late.status, 409)
  assert.equal(late.body.reason, 'full')
  assert.equal((await tenth.call('start')).status, 200)
})

test('state vale só para a conta que pediu, por 10 minutos, sem adulteração', () => {
  const s = makeState('u1', KEY)
  assert.equal(checkState(s, 'u1', KEY), true)
  assert.equal(checkState(s, 'u2', KEY), false)
  assert.equal(checkState(s, 'u1', KEY, Date.now() + 11 * 60_000), false)
  assert.equal(checkState(s.replace(/\.\d+\./, '.9999999999999.'), 'u1', KEY), false)
  assert.equal(checkState('', 'u1', KEY), false)
})

test('origem: https ou localhost', () => {
  assert.equal(safeOrigin('https://app.com/x'), 'https://app.com')
  assert.equal(safeOrigin('http://localhost:3000'), 'http://localhost:3000')
  assert.equal(safeOrigin('http://app.com'), null)
  assert.equal(safeOrigin(undefined), null)
})

test('escopo aceita vírgula ou espaço', () => {
  assert.ok(grantsActivities('read,activity:read'))
  assert.ok(grantsActivities('read activity:read_all'))
  assert.ok(!grantsActivities('read'))
})

test('atividade nas unidades do app, com data local e crédito do aparelho', () => {
  assert.deepEqual(parseActivities([RUN, { id: 'x' }, null]), [{
    id: '154504250376823', name: 'Tiro no parque', sport: 'TrailRun', date: '2026-12-26', movingSec: 2520,
    distanceKm: 8.01, elevationM: 61, avgHr: 152, device: 'Garmin Forerunner 265',
  }])
})

test('o link de autorização pede só leitura de atividades', async () => {
  const u = new URL((await setup().call('start')).body.url)
  assert.equal(u.origin + u.pathname, 'https://www.strava.com/oauth/authorize')
  assert.equal(u.searchParams.get('scope'), 'activity:read')
  assert.equal(u.searchParams.get('redirect_uri'), 'https://app.teste/')
  assert.ok(!u.href.includes('segredo'))
})

test('conectar e listar: nada do Strava é gravado, e token não fica legível', async () => {
  const { link, call, db } = setup()
  assert.equal((await link()).body.linked, true)
  assert.equal((await call('activities')).body.activities[0].name, 'Tiro no parque')
  assert.deepEqual([...db.store.keys()], ['stravaLinks/u1'])
  assert.deepEqual(Object.keys(db.store.get('stravaLinks/u1')).sort(), ['expiresAt', 'sealed'])
  assert.ok(!/acesso-|renova-/.test(JSON.stringify([...db.store.values()])))
})

test('state de outra conta não vincula', async () => {
  const { call, db } = setup()
  const r = await call('finish', { code: 'codigo-bom', state: makeState('atacante', KEY), scope: 'activity:read' })
  assert.equal(r.body.reason, 'bad-state')
  assert.equal(db.store.size, 0)
})

test('permissão desmarcada: explica, revoga e não guarda', async () => {
  const { link, db, state } = setup({ strava: { scope: 'read' } })
  assert.equal((await link()).body.reason, 'missing-scope')
  assert.equal(state.revoked.length, 1)
  assert.equal(db.store.size, 0)
})

test('token vencendo é renovado e o novo refresh fica guardado', async () => {
  const { link, call, state } = setup({ strava: { state: { ttl: 60 } } })
  await link()
  assert.equal((await call('activities')).status, 200)
  assert.equal((await call('activities')).status, 200)   // falharia se guardasse o antigo
  assert.equal(state.n, 3)
})

test('acesso cancelado no Strava apaga o token daqui', async () => {
  const { link, call, db, state } = setup()
  await link()
  state.access = state.refresh = null
  assert.equal((await call('activities')).status, 409)
  assert.equal(db.store.size, 0)
})

test('recusa do app (assinatura ou limite de atletas) e limite de consultas não desconectam', async () => {
  const { link, call, db, state } = setup()
  await link()
  state.fail = 403
  const r = await call('activities')
  assert.equal(r.status, 403)
  assert.equal(r.body.reason, 'refused')
  state.fail = 429
  assert.equal((await call('activities')).status, 429)
  assert.equal(db.store.size, 1)
})

test('desconectar revoga no Strava, e apaga aqui mesmo com ele fora do ar', async () => {
  const a = setup()
  await a.link()
  assert.equal((await a.call('disconnect')).body.revoked, true)
  assert.equal(a.state.revoked.length, 1)
  assert.equal(a.db.store.size, 0)
  const b = setup()
  await b.link(); b.state.fail = 500
  assert.equal((await b.call('disconnect')).body.revoked, false)
  assert.equal(b.db.store.size, 0)
})

test('sem login 401, sem assinatura 402, sem configuração 503', async () => {
  assert.equal((await setup({ user: null }).call('status')).status, 401)
  assert.equal((await setup({ active: false }).call('start')).status, 402)
  delete process.env.STRAVA_CLIENT_SECRET
  try { assert.equal((await setup().call('start')).status, 503) } finally { process.env.STRAVA_CLIENT_SECRET = 'segredo-de-teste' }
})
