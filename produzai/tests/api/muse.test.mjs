// O que erra caro na API do Muse e dá para testar sem Firestore: a chave (uma
// comparação frouxa abre os dados de todo mundo), o roteamento (uma rota que
// aceitasse `../` ou um documento fora da lista vazaria o que não devia) e a
// validação da escrita (campo protegido do perfil, lista sem `items`).

import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  configuredKeys, checkApiKey, keyFingerprint, route, parseRange, monthsInRange,
  validateDocWrite, validateDayWrite, READABLE_DOCS, WRITABLE_DOCS,
} from '../../api/muse/_lib.js'
import { toUserRecord } from '../../api/_admin.js'

const KEY = 'k'.repeat(40)
const KEY2 = 'z'.repeat(48)

// ── Chave ────────────────────────────────────────────────────────────────────

test('sem chave configurada, nada passa — nem um Bearer vazio', () => {
  assert.deepEqual(configuredKeys(undefined), [])
  assert.equal(checkApiKey('Bearer ', []), false)
  assert.equal(checkApiKey('Bearer undefined', configuredKeys(undefined)), false)
})

test('chave curta é ignorada na configuração', () => {
  assert.deepEqual(configuredKeys('curta'), [])
  assert.deepEqual(configuredKeys(`curta, ${KEY}`), [KEY])
})

test('aceita a chave certa e qualquer uma da rotação', () => {
  const keys = configuredKeys(`${KEY},${KEY2}`)
  assert.equal(checkApiKey(`Bearer ${KEY}`, keys), true)
  assert.equal(checkApiKey(`bearer ${KEY2}`, keys), true)
  assert.equal(checkApiKey(KEY, keys), true)
})

test('recusa chave errada, prefixo e chave com sobra', () => {
  const keys = [KEY]
  assert.equal(checkApiKey(`Bearer ${KEY.slice(0, -1)}`, keys), false)
  assert.equal(checkApiKey(`Bearer ${KEY}x`, keys), false)
  assert.equal(checkApiKey(undefined, keys), false)
})

test('impressão digital é estável e não expõe a chave', () => {
  const fp = keyFingerprint(`Bearer ${KEY}`)
  assert.equal(fp, keyFingerprint(KEY))
  assert.equal(fp.length, 12)
  assert.equal(fp.includes('k'), false)
})

// ── Roteamento ───────────────────────────────────────────────────────────────

test('rotas de leitura', () => {
  assert.deepEqual(route('GET', '/users'), { name: 'listUsers', params: {} })
  assert.deepEqual(route('GET', '/users/abc123'), { name: 'getUser', params: { uid: 'abc123' } })
  assert.deepEqual(route('GET', '/users/abc123/data'), { name: 'getAllDocs', params: { uid: 'abc123' } })
  assert.deepEqual(route('GET', '/users/abc123/data/workouts/'), { name: 'getDoc', params: { uid: 'abc123', doc: 'workouts' } })
  assert.deepEqual(route('GET', '/users/abc123/mental'), { name: 'getSeries', params: { uid: 'abc123', kind: 'mental' } })
  assert.deepEqual(route('GET', '/users/abc123/daily/2026-06-16'), { name: 'getDay', params: { uid: 'abc123', kind: 'daily', date: '2026-06-16' } })
})

test('rotas de escrita', () => {
  assert.equal(route('PUT', '/users/u1/data/diet').name, 'writeDoc')
  assert.equal(route('PATCH', '/users/u1/data/profile').name, 'writeDoc')
  assert.equal(route('PUT', '/users/u1/journal/2026-01-31').name, 'writeDay')
})

test('método errado é 405, não 404', () => {
  assert.equal(route('POST', '/users').status, 405)
  assert.equal(route('DELETE', '/users/u1/data/diet').status, 405)
  assert.equal(route('PATCH', '/users/u1/daily/2026-01-01').status, 405)
})

test('nada fora da lista: pushSubscription, documento inventado, travessia', () => {
  assert.equal(route('GET', '/users/u1/data/pushSubscription').status, 404)
  assert.equal(route('GET', '/users/u1/data/qualquer').status, 404)
  assert.equal(route('GET', '/users/u1/data/workouts/extra').status, 404)
  assert.equal(route('GET', '/users/..%2Fbilling').status, 400)
  assert.equal(route('GET', '/users/a%2Fb/data').status, 400)
  assert.equal(route('GET', '/billing/u1').status, 404)
  assert.equal(route('GET', '/users/u1/rateLimits').status, 404)
})

test('data inválida no caminho é 400', () => {
  assert.equal(route('GET', '/users/u1/daily/2026-13-01').status, 400)
  assert.equal(route('PUT', '/users/u1/mental/ontem').status, 400)
})

test('pushSubscription não é legível; friends/club/progress não são graváveis', () => {
  assert.equal(READABLE_DOCS.has('pushSubscription'), false)
  for (const d of ['friends', 'club', 'progress', 'pushSubscription']) assert.equal(WRITABLE_DOCS.has(d), false, d)
  for (const d of WRITABLE_DOCS) assert.equal(READABLE_DOCS.has(d), true, d)
})

// ── Intervalo ────────────────────────────────────────────────────────────────

test('intervalo padrão são os últimos 30 dias', () => {
  assert.deepEqual(parseRange({}, '2026-03-30'), { from: '2026-03-01', to: '2026-03-30' })
})

test('data impossível no calendário é recusada (Date.parse a aceitaria)', () => {
  assert.equal(route('PUT', '/users/u1/daily/2026-02-31').status, 400)
  assert.equal(route('GET', '/users/u1/mental/2025-02-29').status, 400)
  assert.equal(route('GET', '/users/u1/mental/2024-02-29').name, 'getDay')
  assert.ok(parseRange({ from: '2026-02-30', to: '2026-03-10' }).error)
})

test('to malformado sem from vira erro de validação, não exceção', () => {
  assert.ok(parseRange({ to: 'lixo' }).error)
  assert.ok(parseRange({ to: '2026-02-31' }).error)
})

test('intervalo invertido, malformado ou longo demais é recusado', () => {
  assert.ok(parseRange({ from: '2026-02-01', to: '2026-01-01' }).error)
  assert.ok(parseRange({ from: '01/02/2026', to: '2026-03-01' }).error)
  assert.ok(parseRange({ from: '2024-01-01', to: '2026-01-01' }).error)
  assert.deepEqual(parseRange({ from: '2026-01-01', to: '2026-01-01' }), { from: '2026-01-01', to: '2026-01-01' })
})

test('meses de um intervalo atravessam a virada do ano', () => {
  assert.deepEqual(monthsInRange('2025-11-20', '2026-02-03'), ['2025-11', '2025-12', '2026-01', '2026-02'])
  assert.deepEqual(monthsInRange('2026-05-01', '2026-05-31'), ['2026-05'])
})

// ── Escrita ──────────────────────────────────────────────────────────────────

test('perfil só aceita PATCH e nunca campos protegidos', () => {
  assert.equal(validateDocWrite('profile', 'PUT', { weightKg: 80 }).ok, false)
  assert.equal(validateDocWrite('profile', 'PATCH', { weightKg: 80 }).ok, true)
  for (const f of ['coachShareToken', 'attribution', 'consentAt', 'createdAt']) {
    assert.equal(validateDocWrite('profile', 'PATCH', { [f]: 1 }).ok, false, f)
  }
})

test('documento de lista exige items array no PUT', () => {
  assert.equal(validateDocWrite('workouts', 'PUT', {}).ok, false)
  assert.equal(validateDocWrite('workouts', 'PUT', { items: 'x' }).ok, false)
  assert.equal(validateDocWrite('workouts', 'PUT', { items: [] }).ok, true)
  assert.equal(validateDocWrite('weekPlan', 'PATCH', { items: {} }).ok, false)
})

test('corpo que não é objeto e documento não gravável são recusados', () => {
  assert.equal(validateDocWrite('diet', 'PUT', [1, 2]).ok, false)
  assert.equal(validateDocWrite('diet', 'PUT', null).ok, false)
  assert.equal(validateDocWrite('diet', 'PUT', { meals: [] }).ok, true)
  assert.equal(validateDocWrite('friends', 'PUT', { uids: [] }).ok, false)
})

test('corpo grande demais é recusado antes de chegar ao Firestore', () => {
  const big = { items: ['x'.repeat(1_000_000)] }
  assert.equal(validateDocWrite('workouts', 'PUT', big).ok, false)
})

test('escrita de dia descarta null para não apagar campo no merge', () => {
  const v = validateDayWrite('daily', { waterMl: 500, habits: null })
  assert.deepEqual(v, { ok: true, data: { waterMl: 500 } })
  assert.equal(validateDayWrite('daily', {}).ok, false)
  assert.equal(validateDayWrite('outro', { a: 1 }).ok, false)
})

// ── Conta (REST → formato do SDK) ────────────────────────────────────────────

test('conta da API REST vira o formato que o handler espera', () => {
  const r = toUserRecord({
    localId: 'abc', email: 'a@b.c', displayName: 'A', emailVerified: true,
    createdAt: '1764000000000', lastLoginAt: '1765200000000',
  })
  assert.equal(r.uid, 'abc')
  assert.equal(r.disabled, false)
  assert.equal(Date.parse(r.metadata.creationTime), 1764000000000)
  assert.equal(Date.parse(r.metadata.lastSignInTime), 1765200000000)
  assert.equal(toUserRecord({ localId: 'x' }).metadata.lastSignInTime, undefined)
})
