// A parte da API do Muse que dá para testar sem Firestore e sem rede:
// conferência da chave, roteamento e validação do que chega para ser gravado.
//
// O handler em `[...path].js` só junta isto com o firebase-admin.

import { createHash, timingSafeEqual } from 'node:crypto'

// ── Chave de acesso ──────────────────────────────────────────────────────────

/**
 * Chaves aceitas, vindas de MUSE_API_KEY. Várias separadas por vírgula permitem
 * ROTACIONAR sem derrubar o Muse: publica a nova, troca no Muse, remove a velha.
 * Chave curta é descartada — 32 caracteres é o mínimo para não ser adivinhável.
 */
export function configuredKeys(raw = process.env.MUSE_API_KEY) {
  return String(raw || '')
    .split(',')
    .map(k => k.trim())
    .filter(k => k.length >= 32)
}

const sha = s => createHash('sha256').update(s).digest()

/**
 * Compara em tempo constante. Hash antes de comparar porque `timingSafeEqual`
 * exige tamanhos iguais — comparar tamanho direto vazaria o tamanho da chave.
 * Percorre TODAS as chaves, sem sair cedo, pelo mesmo motivo.
 */
export function checkApiKey(header, keys = configuredKeys()) {
  const token = String(header || '').replace(/^Bearer\s+/i, '').trim()
  if (!token || keys.length === 0) return false
  const got = sha(token)
  let ok = false
  for (const k of keys) ok = timingSafeEqual(got, sha(k)) || ok
  return ok
}

/** Identificador curto e não reversível da chave usada — vai para o log e para o rate limit. */
export function keyFingerprint(header) {
  const token = String(header || '').replace(/^Bearer\s+/i, '').trim()
  return createHash('sha256').update(token).digest('hex').slice(0, 12)
}

// ── O que existe no banco ────────────────────────────────────────────────────

/**
 * Documentos de `users/{uid}/data/*` que o Muse pode LER.
 * `pushSubscription` fica de fora: é a credencial de push do navegador do
 * usuário, não informação sobre ele.
 */
export const READABLE_DOCS = new Set([
  'profile', 'workouts', 'diet', 'weightLog', 'weekPlan', 'projects', 'books',
  'habitDefs', 'progress', 'hydration', 'cycle', 'weeklyReviews',
  'journalInsights', 'coachConversations', 'reminderPrefs', 'friends', 'club',
])

/**
 * Documentos que o Muse pode GRAVAR. Ficam de fora os que amarram o usuário a
 * outras pessoas (`friends`, `club` — a contraparte vive em coleções com regras
 * próprias e ficaria inconsistente) e `progress` (aponta para arquivos no
 * Storage que esta API não cria).
 */
export const WRITABLE_DOCS = new Set([
  'profile', 'workouts', 'diet', 'weightLog', 'weekPlan', 'projects', 'books',
  'habitDefs', 'hydration', 'cycle', 'weeklyReviews', 'journalInsights',
  'coachConversations', 'reminderPrefs',
])

/** Documentos guardados como `{ items: [...] }` — o corpo precisa ter essa forma. */
export const LIST_DOCS = new Set([
  'workouts', 'weightLog', 'weekPlan', 'projects', 'books', 'habitDefs',
  'progress', 'weeklyReviews', 'journalInsights', 'coachConversations',
])

/**
 * Campos do perfil que o Muse não toca:
 *  - coachShareToken: é o segredo de um link público; trocá-lo daqui deixaria
 *    o documento em `coachShares/` órfão e publicado;
 *  - attribution, consentAt, createdAt: registros de fato (origem do cadastro,
 *    aceite da LGPD). Reescrevê-los é adulterar prova.
 */
export const PROTECTED_PROFILE_FIELDS = new Set([
  'coachShareToken', 'attribution', 'consentAt', 'createdAt',
])

/**
 * Séries por dia: `users/{uid}/{kind}/{YYYY-MM-DD}` mais o espelho mensal em
 * `{kind}Monthly/{YYYY-MM}`. `merge` diz como o app grava — o diário de hábitos
 * é parcial (água sem apagar hábitos), os outros dois são o registro inteiro.
 */
export const DAY_SERIES = {
  daily:   { monthly: 'dailyMonthly',   merge: true },
  mental:  { monthly: 'mentalMonthly',  merge: false },
  journal: { monthly: 'journalMonthly', merge: false },
}

// ── Validação ────────────────────────────────────────────────────────────────

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export const isUid = s => typeof s === 'string' && UID_RE.test(s)
/**
 * Data de calendário real. `Date.parse` aceita '2026-02-31' (vira 3 de março),
 * então conferimos que a data volta igual depois de passar pelo Date.
 */
export const isDate = s => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const t = Date.parse(`${s}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s
}

/** Janela máxima de uma consulta de série — ~13 meses cobre um ano com folga. */
export const MAX_RANGE_DAYS = 400
const DAY_MS = 86_400_000

/**
 * Intervalo de datas de `?from=&to=`. Padrão: os últimos 30 dias até `today`.
 * @returns {{from:string,to:string}|{error:string}}
 */
export function parseRange(query, today = new Date().toISOString().slice(0, 10)) {
  const to = query.to ?? today
  // `to` antes de derivar o `from` padrão: data inválida daria NaN e o
  // toISOString estouraria — 500 no lugar do 400 que a entrada merece.
  if (!isDate(to)) return { error: 'from/to devem ser datas YYYY-MM-DD' }
  const from = query.from ?? new Date(Date.parse(to) - 29 * DAY_MS).toISOString().slice(0, 10)
  if (!isDate(from)) return { error: 'from/to devem ser datas YYYY-MM-DD' }
  if (from > to) return { error: 'from não pode ser depois de to' }
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_RANGE_DAYS) {
    return { error: `intervalo máximo é de ${MAX_RANGE_DAYS} dias` }
  }
  return { from, to }
}

/** Meses "YYYY-MM" tocados por um intervalo, em ordem. */
export function monthsInRange(from, to) {
  const out = []
  let [y, m] = from.slice(0, 7).split('-').map(Number)
  const [ty, tm] = to.slice(0, 7).split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Limite de corpo — o Firestore recusa documento acima de 1 MiB de qualquer jeito. */
export const MAX_BODY_BYTES = 900_000

/**
 * Confere um corpo de escrita em `data/{docName}`.
 * @param {'PUT'|'PATCH'} method
 * @returns {{ok:true,data:object}|{ok:false,error:string}}
 */
export function validateDocWrite(docName, method, body) {
  if (!WRITABLE_DOCS.has(docName)) return { ok: false, error: `documento '${docName}' não aceita escrita` }
  if (!isPlainObject(body)) return { ok: false, error: 'o corpo precisa ser um objeto JSON' }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
    return { ok: false, error: 'corpo grande demais' }
  }

  if (docName === 'profile') {
    // PUT apagaria os campos protegidos junto com o resto; o perfil só aceita merge.
    if (method !== 'PATCH') return { ok: false, error: 'profile só aceita PATCH' }
    const blocked = Object.keys(body).filter(k => PROTECTED_PROFILE_FIELDS.has(k))
    if (blocked.length) return { ok: false, error: `campos protegidos: ${blocked.join(', ')}` }
  }

  if (LIST_DOCS.has(docName)) {
    if (method === 'PUT' && !Array.isArray(body.items)) {
      return { ok: false, error: `'${docName}' é uma lista: envie { "items": [...] }` }
    }
    if ('items' in body && !Array.isArray(body.items)) {
      return { ok: false, error: '`items` precisa ser um array' }
    }
  }

  return { ok: true, data: body }
}

/** Confere um corpo de escrita em uma série diária. */
export function validateDayWrite(kind, body) {
  if (!DAY_SERIES[kind]) return { ok: false, error: `série '${kind}' desconhecida` }
  if (!isPlainObject(body) || Object.keys(body).length === 0) {
    return { ok: false, error: 'o corpo precisa ser um objeto JSON não vazio' }
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
    return { ok: false, error: 'corpo grande demais' }
  }
  // Mesmo tratamento do app: `undefined` não existe em JSON, mas `null` apagaria
  // o campo no merge do diário — que é exatamente o que `saveDaily` evita.
  const data = {}
  for (const [k, v] of Object.entries(body)) if (v !== null) data[k] = v
  return { ok: true, data }
}

// ── Roteamento ───────────────────────────────────────────────────────────────

/**
 * Traduz o caminho depois de `/api/muse` numa rota.
 *
 *   GET            /users
 *   GET            /users/{uid}
 *   GET            /users/{uid}/data
 *   GET|PUT|PATCH  /users/{uid}/data/{doc}
 *   GET            /users/{uid}/{daily|mental|journal}?from=&to=
 *   GET|PUT        /users/{uid}/{daily|mental|journal}/{date}
 *
 * @returns {{name:string,params:object}|{error:string,status:number}}
 */
export function route(method, pathname) {
  const parts = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
    .map(p => { try { return decodeURIComponent(p) } catch { return '\u0000' } })
  const notFound = { status: 404, error: 'Rota não encontrada' }
  const badMethod = { status: 405, error: 'Método não permitido' }

  if (parts[0] !== 'users') return notFound
  if (parts.length === 1) return method === 'GET' ? { name: 'listUsers', params: {} } : badMethod

  const uid = parts[1]
  if (!isUid(uid)) return { status: 400, error: 'uid inválido' }
  if (parts.length === 2) return method === 'GET' ? { name: 'getUser', params: { uid } } : badMethod

  const section = parts[2]
  if (section === 'data') {
    if (parts.length === 3) return method === 'GET' ? { name: 'getAllDocs', params: { uid } } : badMethod
    if (parts.length !== 4) return notFound
    const doc = parts[3]
    if (!READABLE_DOCS.has(doc)) return notFound
    if (method === 'GET') return { name: 'getDoc', params: { uid, doc } }
    if (method === 'PUT' || method === 'PATCH') return { name: 'writeDoc', params: { uid, doc } }
    return badMethod
  }

  if (DAY_SERIES[section]) {
    if (parts.length === 3) return method === 'GET' ? { name: 'getSeries', params: { uid, kind: section } } : badMethod
    if (parts.length !== 4) return notFound
    const date = parts[3]
    if (!isDate(date)) return { status: 400, error: 'data inválida (use YYYY-MM-DD)' }
    if (method === 'GET') return { name: 'getDay', params: { uid, kind: section, date } }
    if (method === 'PUT') return { name: 'writeDay', params: { uid, kind: section, date } }
    return badMethod
  }

  return notFound
}
