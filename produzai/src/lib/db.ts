import type { GarminDay } from './garmin'
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs } from 'firebase/firestore'
import { db } from './firebase'
import type { ManualWorkout } from '../store/useWorkoutStore'
import type { WebDietData } from '../store/useWebDietStore'
import type { CoachConversation } from '../store/useCoachStore'
import type { PlannedSession } from './weekPlan'
import type { CycleData } from './cycle'
import { forgetChallengeEntry } from './challengeApi'

let currentUid = ''
export function setDbUid(uid: string) { currentUid = uid }

// Paths: users/{uid}/data/{docName}  ou  users/{uid}/{sub}/{docId}
function dataRef(name: string) {
  return doc(db, 'users', currentUid, 'data', name)
}
function subRef(sub: string, id: string) {
  return doc(db, 'users', currentUid, sub, id)
}
// Monthly aggregation: users/{uid}/dailyMonthly/{yyyy-MM}
// Reduces 35 getDoc calls to 1-2 reads for the Insights history window.
function monthlyRef(sub: 'dailyMonthly' | 'mentalMonthly' | 'journalMonthly', ym: string) {
  return doc(db, 'users', currentUid, sub, ym)
}

function logDbError(fn: string, err: unknown) {
  console.error(`[db] ${fn}:`, err)
}

// Com o cache persistente ligado, a promise de uma escrita só resolve quando o
// SERVIDOR confirma — offline ela fica pendente indefinidamente. O dado já está
// salvo localmente e sobe sozinho quando a rede volta, então esperar por essa
// promise só travaria a interface. Disparamos e registramos a falha, se houver.
function fireWrite(p: Promise<unknown>, fn: string): void {
  p.catch(e => logDbError(fn, e))
}

// ── Profile ──────────────────────────────────────────────────────────────────

export interface UserProfile {
  onboardingDone: boolean
  createdAt?: number
  consentAt?: number   // Unix ms — when the user accepted the privacy policy
  goals?: string[]
  values?: string[]
  onboardingSummary?: string
  /** Peso atual em kg — entra na fórmula MET do gasto calórico e no TDEE. */
  weightKg?: number
  /** Altura em cm. */
  heightCm?: number
  /** Data de nascimento "YYYY-MM-DD" — guardamos a data, não a idade, para não envelhecer errado. */
  birthDate?: string
  /** Sexo biológico — a fórmula de Mifflin-St Jeor usa constantes diferentes. */
  sex?: 'masculino' | 'feminino'
  /** Nível de atividade fora dos treinos registrados — multiplicador do TDEE. */
  activityLevel?: ActivityLevel
  /** Token do link read-only ativo para o treinador — ausente quando não há link. */
  coachShareToken?: string
  /** De onde este atleta veio (UTM + código de indicação). Gravado uma vez, no cadastro. */
  attribution?: {
    source?: string
    medium?: string
    campaign?: string
    ref?: string
    landingPath?: string
    landedAt: number
  }
}

export type ActivityLevel = 'sedentario' | 'leve' | 'moderado' | 'intenso' | 'atleta'

export async function getProfile(): Promise<UserProfile | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('profile'))
    return snap.exists() ? (snap.data() as UserProfile) : null
  } catch (e) { logDbError('getProfile', e); return null }
}

export async function saveProfile(data: Partial<UserProfile>) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('profile'), data, { merge: true }), 'saveProfile')
}

// ── Weight log ───────────────────────────────────────────────────────────────
// Uma pesagem por dia (a última do dia vence). Guardado num documento só, como
// os demais: o volume é baixo (uma entrada por dia) e a leitura vira 1 read.

export interface WeightEntry {
  /** "YYYY-MM-DD" no fuso local. */
  date: string
  kg: number
}

/** Quantas pesagens mantemos — ~2 anos de registro diário. */
const WEIGHT_LOG_MAX = 730

export async function getWeightLog(): Promise<WeightEntry[]> {
  if (!currentUid) return []
  try {
    const snap = await getDoc(dataRef('weightLog'))
    return snap.exists() ? ((snap.data().items as WeightEntry[]) ?? []) : []
  } catch (e) { logDbError('getWeightLog', e); return [] }
}

export async function saveWeightLog(entries: WeightEntry[]) {
  if (!currentUid) return
  const items = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-WEIGHT_LOG_MAX)
  fireWrite(setDoc(dataRef('weightLog'), { items }), 'saveWeightLog')
}

// ── Workouts ─────────────────────────────────────────────────────────────────

export async function getWorkouts(): Promise<ManualWorkout[] | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('workouts'))
    return snap.exists() ? ((snap.data().items as ManualWorkout[]) ?? []) : null
  } catch (e) { logDbError('getWorkouts', e); return null }
}

/** Distingue "nunca registrou treino" de "a leitura falhou" — `getWorkouts` devolve null nos dois. */
export async function hasNoWorkoutsDoc(): Promise<boolean> {
  if (!currentUid) return false
  try { return !(await getDoc(dataRef('workouts'))).exists() } catch { return false }
}

export async function saveWorkouts(workouts: ManualWorkout[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('workouts'), { items: workouts }), 'saveWorkouts')
}

// ── Garmin ───────────────────────────────────────────────────────────────────

/** Métricas do relógio por dia. Quem grava é o servidor (api/garmin). */
export async function getGarminDays(): Promise<Record<string, GarminDay>> {
  if (!currentUid) return {}
  try {
    const snap = await getDoc(dataRef('garmin'))
    return snap.exists() ? ((snap.data().days as Record<string, GarminDay>) ?? {}) : {}
  } catch (e) { logDbError('getGarminDays', e); return {} }
}

/** Atividades que o usuário apagou no app e não devem voltar do relógio. */
export async function getIgnoredGarmin(): Promise<string[]> {
  if (!currentUid) return []
  const snap = await getDoc(dataRef('garminIgnored'))   // sem catch: falha adia a importação
  return snap.exists() ? ((snap.data().ids as string[]) ?? []) : []
}

const GARMIN_IGNORED_MAX = 300

export async function ignoreGarminActivity(id: string): Promise<void> {
  if (!currentUid) return
  try {
    const ids = await getIgnoredGarmin()
    if (ids.includes(id)) return
    fireWrite(setDoc(dataRef('garminIgnored'), { ids: [...ids, id].slice(-GARMIN_IGNORED_MAX) }), 'ignoreGarminActivity')
  } catch (e) { logDbError('ignoreGarminActivity', e) }
}

// ── Diet ─────────────────────────────────────────────────────────────────────

export async function getDiet(): Promise<WebDietData | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('diet'))
    return snap.exists() ? (snap.data() as WebDietData) : null
  } catch (e) { logDbError('getDiet', e); return null }
}

export async function saveDiet(data: WebDietData | null) {
  if (!currentUid || !data) return
  fireWrite(setDoc(dataRef('diet'), data), 'saveDiet')
}

// ── Daily (hábitos + foco) ────────────────────────────────────────────────────

export interface Habit { id: string; icon: string; label: string; done: boolean }
export interface FocusItem { id: string; text: string; done: boolean }

/** Check-in de prontidão da manhã — quatro toques que dizem como o corpo acordou. */
export interface ReadinessEntry {
  /** Horas dormidas (aceita meia hora: 7.5). */
  sleepHours: number
  /** Qualidade do sono, 1 (péssima) a 5 (ótima). */
  sleepQuality: number
  /** Dor muscular / DOMS, 1 (nenhuma) a 5 (muita). */
  soreness: number
  /** Disposição para treinar hoje, 1 (zero) a 5 (de sobra). */
  drive: number
  /** FC de repouso em bpm — opcional, só quem mede de manhã preenche. */
  restingHr?: number
  /** Unix ms do registro. */
  loggedAt: number
}

export interface DailyData {
  habits?: Habit[]
  focus?: FocusItem[]
  waterMl?: number
  readiness?: ReadinessEntry
}

export async function getDaily(date: string): Promise<DailyData | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(subRef('daily', date))
    return snap.exists() ? (snap.data() as DailyData) : null
  } catch (e) { logDbError('getDaily', e); return null }
}

export async function saveDaily(date: string, data: Partial<DailyData>) {
  if (!currentUid) return

  // `setDoc` com merge faz merge PROFUNDO de mapas, então gravar
  // { '2026-06-16': { waterMl: 500 } } preserva os hábitos e o foco do mesmo dia
  // — e funciona tanto se o documento do mês já existir quanto se não existir.
  // (O par updateDoc-com-dot-notation + setDoc-no-catch que havia aqui dependia
  // de uma rejeição vinda do servidor, que offline nunca chega.)
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) clean[k] = v
  }
  if (Object.keys(clean).length === 0) return

  const ym = date.slice(0, 7)
  fireWrite(setDoc(monthlyRef('dailyMonthly', ym), { [date]: clean }, { merge: true }), 'saveDaily/monthly')
  // Documento individual mantido enquanto houver dados antigos lidos por ele.
  fireWrite(setDoc(subRef('daily', date), clean, { merge: true }), 'saveDaily/individual')
}

export async function getDailyHistory(dates: string[]): Promise<Record<string, DailyData>> {
  if (!currentUid || dates.length === 0) return {}
  try {
    // 35 days spans at most 2 calendar months → 1-2 reads instead of 35
    const months = [...new Set(dates.map(d => d.slice(0, 7)))]
    const snaps = await Promise.all(months.map(ym => getDoc(monthlyRef('dailyMonthly', ym))))
    const result: Record<string, DailyData> = {}
    for (const snap of snaps) {
      if (snap.exists()) Object.assign(result, snap.data() as Record<string, DailyData>)
    }
    // Fall back to individual docs for dates not yet in monthly docs (pre-migration data)
    const missing = dates.filter(d => !result[d])
    if (missing.length > 0) {
      await Promise.all(missing.map(async d => {
        const e = await getDaily(d)
        if (e) result[d] = e
      }))
    }
    return result
  } catch (e) { logDbError('getDailyHistory', e); return {} }
}

// ── Mental ───────────────────────────────────────────────────────────────────

export interface MentalEntry {
  mood: number
  energy: number
  gratitude: [string, string, string]
  note: string
  reflectionQuestion?: string
  reflectionAnswer?: string
  sleepHours?: number
}

export async function getMental(date: string): Promise<MentalEntry | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(subRef('mental', date))
    return snap.exists() ? (snap.data() as MentalEntry) : null
  } catch (e) { logDbError('getMental', e); return null }
}

export async function saveMental(date: string, data: MentalEntry) {
  if (!currentUid) return
  const ym = date.slice(0, 7)
  // MentalEntry is always a complete object, so top-level merge is safe
  fireWrite(setDoc(monthlyRef('mentalMonthly', ym), { [date]: data }, { merge: true }), 'saveMental/monthly')
  fireWrite(setDoc(subRef('mental', date), data), 'saveMental/individual')
}

export async function getMentalHistory(dates: string[]): Promise<Record<string, MentalEntry>> {
  if (!currentUid || dates.length === 0) return {}
  try {
    const months = [...new Set(dates.map(d => d.slice(0, 7)))]
    const snaps = await Promise.all(months.map(ym => getDoc(monthlyRef('mentalMonthly', ym))))
    const result: Record<string, MentalEntry> = {}
    for (const snap of snaps) {
      if (snap.exists()) Object.assign(result, snap.data() as Record<string, MentalEntry>)
    }
    const missing = dates.filter(d => !result[d])
    if (missing.length > 0) {
      await Promise.all(missing.map(async d => {
        const e = await getMental(d)
        if (e) result[d] = e
      }))
    }
    return result
  } catch (e) { logDbError('getMentalHistory', e); return {} }
}

// ── Diário de treino ─────────────────────────────────────────────────────────

export interface TrainingJournalEntry {
  text: string
  updatedAt: number
}

export async function getJournalEntry(date: string): Promise<TrainingJournalEntry | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(subRef('journal', date))
    return snap.exists() ? (snap.data() as TrainingJournalEntry) : null
  } catch (e) { logDbError('getJournalEntry', e); return null }
}

export async function saveJournalEntry(date: string, data: TrainingJournalEntry) {
  if (!currentUid) return
  const ym = date.slice(0, 7)
  // TrainingJournalEntry is always a complete object, so top-level merge is safe
  fireWrite(setDoc(monthlyRef('journalMonthly', ym), { [date]: data }, { merge: true }), 'saveJournalEntry/monthly')
  fireWrite(setDoc(subRef('journal', date), data), 'saveJournalEntry/individual')
}

export async function getJournalHistory(dates: string[]): Promise<Record<string, TrainingJournalEntry>> {
  if (!currentUid || dates.length === 0) return {}
  try {
    const months = [...new Set(dates.map(d => d.slice(0, 7)))]
    const snaps = await Promise.all(months.map(ym => getDoc(monthlyRef('journalMonthly', ym))))
    const result: Record<string, TrainingJournalEntry> = {}
    for (const snap of snaps) {
      if (snap.exists()) Object.assign(result, snap.data() as Record<string, TrainingJournalEntry>)
    }
    const missing = dates.filter(d => !result[d])
    if (missing.length > 0) {
      await Promise.all(missing.map(async d => {
        const e = await getJournalEntry(d)
        if (e) result[d] = e
      }))
    }
    return result
  } catch (e) { logDbError('getJournalHistory', e); return {} }
}

// ── Projects ─────────────────────────────────────────────────────────────────

export interface Project {
  id: string
  name: string
  description: string
  category: 'saude' | 'trabalho' | 'pessoal' | 'aprendizado'
  progress: number
  priority: 'alta' | 'media' | 'baixa'
  dueDate: string
}

export async function getProjects(): Promise<Project[] | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('projects'))
    return snap.exists() ? ((snap.data().items as Project[]) ?? []) : null
  } catch (e) { logDbError('getProjects', e); return null }
}

export async function saveProjects(projects: Project[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('projects'), { items: projects }), 'saveProjects')
}

// ── Plano da semana ──────────────────────────────────────────────────────────
// Grade fixa por dia da semana que se repete — ver lib/weekPlan.ts.

export async function getWeekPlan(): Promise<PlannedSession[] | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('weekPlan'))
    return snap.exists() ? ((snap.data().items as PlannedSession[]) ?? []) : null
  } catch (e) { logDbError('getWeekPlan', e); return null }
}

export async function saveWeekPlan(items: PlannedSession[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('weekPlan'), { items }), 'saveWeekPlan')
}

// ── Preferências de lembrete ─────────────────────────────────────────────────
// Ficam na nuvem (e não só no localStorage) porque o cron de push precisa
// saber a que horas avisar cada usuário — ver api/push/cron.js.

export interface ReminderPrefs {
  enabled: boolean
  /** Lembrete geral da manhã, "HH:MM". */
  morning: string | null
  /** Nudge do fim da noite quando o dia não foi registrado, "HH:MM". */
  eveningNudge: string | null
  /** Aviso quando a sequência está prestes a quebrar, "HH:MM". */
  streakAlert: string | null
  /** Horário por hábito: { [habitId]: "HH:MM" }. */
  habitTimes: Record<string, string>
  /** Fuso do usuário, para o servidor disparar na hora local certa. */
  timeZoneOffsetMin?: number
}

export async function getReminderPrefs(): Promise<ReminderPrefs | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('reminderPrefs'))
    return snap.exists() ? (snap.data() as ReminderPrefs) : null
  } catch (e) { logDbError('getReminderPrefs', e); return null }
}

export async function saveReminderPrefs(prefs: ReminderPrefs) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('reminderPrefs'), prefs), 'saveReminderPrefs')
}

// ── Books ────────────────────────────────────────────────────────────────────

export interface Book {
  id: string
  title: string
  author: string
  category: string
  pages: number
  pagesRead: number
  status: 'lendo' | 'quero' | 'pausado' | 'concluido'
  rating: number
}

export async function getBooks(): Promise<Book[] | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('books'))
    return snap.exists() ? ((snap.data().items as Book[]) ?? []) : null
  } catch (e) { logDbError('getBooks', e); return null }
}

export async function saveBooks(books: Book[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('books'), { items: books }), 'saveBooks')
}

// ── Habit definitions ─────────────────────────────────────────────────────────

export interface HabitDef {
  id: string
  icon: string
  label: string
  /** O "porquê" — intenção/valor por trás do hábito */
  why?: string
  createdAt?: number
  /**
   * Quantas vezes por semana o hábito vale. 7 (ou ausente) = diário; 1 a 6 = de
   * frequência, cobrado na semana e não no dia — dia de descanso planejado deixa
   * de contar como falha. Ver lib/streaks.ts.
   */
  targetPerWeek?: number
}

export async function getHabitDefs(): Promise<HabitDef[] | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('habitDefs'))
    return snap.exists() ? ((snap.data().items as HabitDef[]) ?? []) : null
  } catch (e) { logDbError('getHabitDefs', e); return null }
}

export async function saveHabitDefs(defs: HabitDef[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('habitDefs'), { items: defs }), 'saveHabitDefs')
}

// ── Leaderboard ───────────────────────────────────────────────────────────────

export interface LeaderboardEntry {
  uid: string
  displayName: string
  xp: number
  streakDays: number
  weeklyWorkouts: number
  weeklyXP: number
  weekKey: string      // ISO week key e.g. "2026-W24"
  monthlyWorkouts: number
  monthKey: string     // "2026-08" — alimenta a meta coletiva do clube
  inviteCode: string   // uid.slice(0,6).toUpperCase() — for friend lookup
  updatedAt: number
}

export async function upsertLeaderboard(entry: LeaderboardEntry) {
  try {
    fireWrite(setDoc(doc(db, 'leaderboard', entry.uid), entry, { merge: true }), 'upsertLeaderboard')
  } catch (e) { logDbError('upsertLeaderboard', e) }
}

export async function getLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const { getDocs, collection, query, orderBy, limit } = await import('firebase/firestore')
    const q = query(collection(db, 'leaderboard'), orderBy('xp', 'desc'), limit(10))
    const snap = await getDocs(q)
    return snap.docs.map(d => d.data() as LeaderboardEntry)
  } catch (e) { logDbError('getLeaderboard', e); return [] }
}

// ── Friends ───────────────────────────────────────────────────────────────────

export async function getFriends(): Promise<string[]> {
  if (!currentUid) return []
  try {
    const snap = await getDoc(dataRef('friends'))
    return snap.exists() ? ((snap.data().uids as string[]) ?? []) : []
  } catch (e) { logDbError('getFriends', e); return [] }
}

export async function addFriend(friendUid: string): Promise<void> {
  if (!currentUid) return
  const existing = await getFriends()
  if (existing.includes(friendUid)) return
  fireWrite(setDoc(dataRef('friends'), { uids: [...existing, friendUid] }), 'addFriend')
}

export async function removeFriend(friendUid: string): Promise<void> {
  if (!currentUid) return
  const existing = await getFriends()
  fireWrite(setDoc(dataRef('friends'), { uids: existing.filter(u => u !== friendUid) }), 'removeFriend')
}

export async function lookupByInviteCode(code: string): Promise<LeaderboardEntry | null> {
  try {
    const { getDocs, collection, query, where } = await import('firebase/firestore')
    const q = query(collection(db, 'leaderboard'), where('inviteCode', '==', code.toUpperCase()))
    const snap = await getDocs(q)
    if (snap.empty) return null
    return snap.docs[0].data() as LeaderboardEntry
  } catch (e) { logDbError('lookupByInviteCode', e); return null }
}

export async function getFriendLeaderboard(uids: string[]): Promise<LeaderboardEntry[]> {
  if (uids.length === 0) return []
  try {
    const results = await Promise.all(
      uids.map(uid =>
        getDoc(doc(db, 'leaderboard', uid)).then(s => (s.exists() ? s.data() as LeaderboardEntry : null)),
      ),
    )
    return results.filter((e): e is LeaderboardEntry => e !== null)
  } catch (e) { logDbError('getFriendLeaderboard', e); return [] }
}

// ── Desafio ───────────────────────────────────────────────────────────────────
// challenges/{challengeId}/entries/{uid} — um placar por desafio, que morre
// junto com ele.
//
// ESTE MÓDULO SÓ LÊ. A escrita é exclusiva do servidor (api/challenge/sync.js),
// e as regras do Firestore negam qualquer escrita vinda do cliente. O motivo
// está no cabeçalho daquele arquivo: o placar precisa do relógio do servidor
// para valer alguma coisa, porque os treinos que o alimentam são gravados pelo
// próprio usuário e ele pode inventá-los.

export interface ChallengeEntry {
  uid: string
  displayName: string
  /** Dias confirmados pelo servidor dentro da janela do desafio. */
  daysDone: number
  /** Os dias em si, "YYYY-MM-DD" em ordem crescente. */
  confirmedDays?: string[]
  /** Último dia que contou — desempate por quem chegou primeiro. */
  lastDay: string
  updatedAt: number
}

export async function getChallengeLeaderboard(challengeId: string): Promise<ChallengeEntry[]> {
  try {
    const { getDocs, collection, query, orderBy, limit } = await import('firebase/firestore')
    const q = query(
      collection(db, 'challenges', challengeId, 'entries'),
      orderBy('daysDone', 'desc'),
      limit(20),
    )
    const snap = await getDocs(q)
    // Empate em dias vai para quem fechou primeiro — o `orderBy` composto
    // exigiria índice, e 20 itens ordenam de graça aqui.
    return snap.docs
      .map(d => d.data() as ChallengeEntry)
      .sort((a, b) => b.daysDone - a.daysDone || a.lastDay.localeCompare(b.lastDay))
  } catch (e) { logDbError('getChallengeLeaderboard', e); return [] }
}

// ── Clube ─────────────────────────────────────────────────────────────────────
// Um clube é um grupo fechado com meta coletiva — não é feed nem rede social.
// Todos os membros veem o MESMO número somado, o que é justamente o que a lista
// de amigos (que é assimétrica, cada um com a sua) não consegue entregar.

export interface Club {
  id: string
  name: string
  ownerUid: string
  memberUids: string[]
  /** Treinos somados que o clube quer fechar no mês. */
  monthlyGoal: number
  createdAt: number
}

/** Limite de membros — mantém a leitura do progresso em N getDoc previsíveis. */
export const CLUB_MAX_MEMBERS = 30

function clubRef(id: string) {
  return doc(db, 'clubs', id)
}

/** Código curto e legível, usado como id do documento e como convite. */
function newClubId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   // sem I/O/0/1
  let out = ''
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  for (const b of bytes) out += alphabet[b % alphabet.length]
  return out
}

export async function createClub(name: string, monthlyGoal: number): Promise<Club | null> {
  if (!currentUid) return null
  const club: Club = {
    id: newClubId(),
    name: name.trim().slice(0, 40),
    ownerUid: currentUid,
    memberUids: [currentUid],
    monthlyGoal,
    createdAt: Date.now(),
  }
  // Não espera o servidor confirmar: com o cache persistente ligado, a promise
  // de uma escrita só resolve quando o Firestore responde, e offline ela nunca
  // resolve — o botão ficaria travado em "..." para sempre. O documento já
  // existe localmente na linha seguinte e sobe sozinho quando a rede volta.
  fireWrite(setDoc(clubRef(club.id), club), 'createClub')
  fireWrite(setDoc(dataRef('club'), { clubId: club.id }), 'saveClubRef')
  return club
}

export async function getClub(id: string): Promise<Club | null> {
  try {
    const snap = await getDoc(clubRef(id.toUpperCase()))
    return snap.exists() ? (snap.data() as Club) : null
  } catch (e) { logDbError('getClub', e); return null }
}

/** Id do clube em que este usuário está, se houver. */
export async function getMyClubId(): Promise<string | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('club'))
    return snap.exists() ? ((snap.data().clubId as string) ?? null) : null
  } catch (e) { logDbError('getMyClubId', e); return null }
}

export type JoinClubResult =
  | { ok: true; club: Club }
  | { ok: false; reason: 'not-found' | 'full' | 'already-in' | 'error' }

export async function joinClub(id: string): Promise<JoinClubResult> {
  if (!currentUid) return { ok: false, reason: 'error' }
  const code = id.trim().toUpperCase()
  const club = await getClub(code)
  if (!club) return { ok: false, reason: 'not-found' }
  if (club.memberUids.includes(currentUid)) {
    fireWrite(setDoc(dataRef('club'), { clubId: club.id }), 'saveClubRef')
    return { ok: false, reason: 'already-in' }
  }
  if (club.memberUids.length >= CLUB_MAX_MEMBERS) return { ok: false, reason: 'full' }

  try {
    const { arrayUnion, updateDoc } = await import('firebase/firestore')
    // `arrayUnion` e não uma lista montada aqui: dois atletas entrando ao mesmo
    // tempo com a lista que cada um leu apagariam um ao outro.
    fireWrite(updateDoc(clubRef(code), { memberUids: arrayUnion(currentUid) }), 'joinClub')
    fireWrite(setDoc(dataRef('club'), { clubId: code }), 'saveClubRef')
    return { ok: true, club: { ...club, memberUids: [...club.memberUids, currentUid] } }
  } catch (e) { logDbError('joinClub', e); return { ok: false, reason: 'error' } }
}

export async function leaveClub(id: string): Promise<void> {
  if (!currentUid) return
  try {
    const { arrayRemove, updateDoc } = await import('firebase/firestore')
    fireWrite(updateDoc(clubRef(id), { memberUids: arrayRemove(currentUid) }), 'leaveClub')
  } catch (e) { logDbError('leaveClub', e) }
  fireWrite(setDoc(dataRef('club'), { clubId: null }), 'clearClubRef')
}

/** Só o dono muda a meta — evita o membro baixar a régua no dia 28. */
export async function updateClubGoal(id: string, monthlyGoal: number): Promise<void> {
  try {
    const { updateDoc } = await import('firebase/firestore')
    fireWrite(updateDoc(clubRef(id), { monthlyGoal }), 'updateClubGoal')
  } catch (e) { logDbError('updateClubGoal', e) }
}

// ── Progress photos ───────────────────────────────────────────────────────────

export interface ProgressPhoto {
  id: string
  url: string
  date: string
  weight?: number
  caption: string
}

export async function getProgressPhotos(): Promise<ProgressPhoto[]> {
  if (!currentUid) return []
  try {
    const snap = await getDoc(dataRef('progress'))
    return snap.exists() ? ((snap.data().items as ProgressPhoto[]) ?? []) : []
  } catch (e) { logDbError('getProgressPhotos', e); return [] }
}

export async function saveProgressPhotos(photos: ProgressPhoto[]) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('progress'), { items: photos }), 'saveProgressPhotos')
}

// ── Hydration ────────────────────────────────────────────────────────────────

export interface HydrationSettings { goalMl: number }

export async function getHydration(): Promise<HydrationSettings | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('hydration'))
    return snap.exists() ? (snap.data() as HydrationSettings) : null
  } catch (e) { logDbError('getHydration', e); return null }
}

export async function saveHydration(data: HydrationSettings) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('hydration'), data), 'saveHydration')
}

// ── Ciclo menstrual ──────────────────────────────────────────────────────────
// Dado sensível de saúde e sempre opt-in: o documento só existe depois que a
// usuária liga o acompanhamento. Ver lib/cycle.ts.

export async function getCycle(): Promise<CycleData | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('cycle'))
    return snap.exists() ? (snap.data() as CycleData) : null
  } catch (e) { logDbError('getCycle', e); return null }
}

export async function saveCycle(data: CycleData) {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('cycle'), data), 'saveCycle')
}

// ── Link read-only do treinador ──────────────────────────────────────────────
// Um documento em `coachShares/{token}` com um RESUMO — nunca uma chave para os
// dados do usuário. Quem tem o link lê só esse resumo; as coleções de
// `users/{uid}` continuam fechadas. O token é o segredo, então o link é privado
// por obscuridade: revogar apaga o documento e o link morre na hora.

export interface CoachShareWorkout {
  date: string
  name: string
  type: string
  time: string
  dist: number
  cal: number
  /** Tonelagem em kg, quando o treino tem exercícios de força. */
  volumeKg?: number
  notes?: string
  painLevel?: number
  painArea?: string
}

export interface CoachShareDay {
  date: string
  readinessScore?: number
  sleepHours?: number
  soreness?: number
  waterMl?: number
  dietStatus?: string
}

export interface CoachShareSnapshot {
  uid: string
  athleteName: string
  updatedAt: number
  /** Primeiro e último dia da janela do resumo. */
  from: string
  to: string
  workouts: CoachShareWorkout[]
  days: CoachShareDay[]
  weekSummary: {
    workouts: number
    km: number
    minutes: number
    avgReadiness: number | null
    painFlags: number
  }
}

export async function saveCoachShare(token: string, snapshot: CoachShareSnapshot) {
  if (!currentUid) return
  fireWrite(setDoc(doc(db, 'coachShares', token), snapshot), 'saveCoachShare')
}

/** Leitura pública — usada pela página do treinador, sem login. */
export async function getCoachShare(token: string): Promise<CoachShareSnapshot | null> {
  try {
    const snap = await getDoc(doc(db, 'coachShares', token))
    return snap.exists() ? (snap.data() as CoachShareSnapshot) : null
  } catch (e) { logDbError('getCoachShare', e); return null }
}

export async function deleteCoachShare(token: string) {
  if (!currentUid) return
  fireWrite(deleteDoc(doc(db, 'coachShares', token)), 'deleteCoachShare')
}

// ── Coach conversations ──────────────────────────────────────────────────────
// O histórico do Coach é espelhado no Firestore para que nunca dependa apenas do
// localStorage (que some ao limpar o navegador, trocar de aparelho ou navegar
// anônimo). É a fonte durável; o localStorage é só o cache local.

/** `items: null` = o documento ainda não existe. `ok: false` = falha de leitura
 *  (rede/permissão) — nesse caso o chamador NÃO deve sobrescrever a nuvem. */
export type CoachConversationsRead =
  | { ok: true; items: CoachConversation[] | null }
  | { ok: false }

export async function getCoachConversations(): Promise<CoachConversationsRead> {
  if (!currentUid) return { ok: false }
  try {
    const snap = await getDoc(dataRef('coachConversations'))
    return { ok: true, items: snap.exists() ? ((snap.data().items as CoachConversation[]) ?? []) : null }
  } catch (e) { logDbError('getCoachConversations', e); return { ok: false } }
}

// Um documento acima de 1 MiB é rejeitado inteiro pelo Firestore — o que
// perderia TODAS as conversas de uma vez. Guardamos folga sobre esse limite.
const COACH_DOC_MAX_BYTES = 900_000

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length
}

export async function saveCoachConversations(conversations: CoachConversation[]) {
  if (!currentUid) return

  // O base64 dos anexos (vários MB) nunca vai para o Firestore — só o nome e o
  // tipo, o suficiente para a bolha continuar mostrando o arquivo depois.
  // Campos `undefined` são rejeitados pelo Firestore, por isso montamos o
  // objeto explicitamente em vez de espalhar a mensagem original.
  let items = [...conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(c => ({
      id: c.id,
      title: c.title,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      messages: c.messages.map(m => m.attachment
        ? {
            role: m.role,
            content: m.content,
            attachment: { name: m.attachment.name, mediaType: m.attachment.mediaType, data: '' },
          }
        : { role: m.role, content: m.content }),
    }))

  // Válvula de segurança: se ainda assim estourar, corta as conversas mais
  // antigas apenas da cópia na nuvem — o histórico completo continua local.
  while (items.length > 1 && byteLength(JSON.stringify(items)) > COACH_DOC_MAX_BYTES) {
    items = items.slice(0, -1)
  }

  fireWrite(setDoc(dataRef('coachConversations'), { items }), 'saveCoachConversations')
}

// ── Weekly reviews ───────────────────────────────────────────────────────────

export interface WeeklyReview {
  weekKey: string      // "YYYY-Www" (ISO week)
  generatedAt: number
  summary: string
  wins: string[]
  slips: string[]
  question: string
  adjustment: string
}

export async function getWeeklyReviews(): Promise<WeeklyReview[]> {
  if (!currentUid) return []
  try {
    const snap = await getDoc(dataRef('weeklyReviews'))
    return snap.exists() ? ((snap.data().items as WeeklyReview[]) ?? []) : []
  } catch (e) { logDbError('getWeeklyReviews', e); return [] }
}

export async function saveWeeklyReview(review: WeeklyReview) {
  if (!currentUid) return
  try {
    const existing = await getWeeklyReviews()
    const next = [review, ...existing.filter(r => r.weekKey !== review.weekKey)].slice(0, 26)
    fireWrite(setDoc(dataRef('weeklyReviews'), { items: next }), 'saveWeeklyReview')
  } catch (e) { logDbError('saveWeeklyReview', e) }
}

// ── Diário de treino: insights ────────────────────────────────────────────────

export interface JournalInsight {
  weekKey: string      // "YYYY-Www" (ISO week)
  generatedAt: number
  riskLevel: 'baixo' | 'moderado' | 'alto'
  summary: string
  signals: string[]
  recommendation: string
}

export async function getJournalInsights(): Promise<JournalInsight[]> {
  if (!currentUid) return []
  try {
    const snap = await getDoc(dataRef('journalInsights'))
    return snap.exists() ? ((snap.data().items as JournalInsight[]) ?? []) : []
  } catch (e) { logDbError('getJournalInsights', e); return [] }
}

export async function saveJournalInsight(insight: JournalInsight) {
  if (!currentUid) return
  try {
    const existing = await getJournalInsights()
    const next = [insight, ...existing.filter(i => i.weekKey !== insight.weekKey)].slice(0, 26)
    fireWrite(setDoc(dataRef('journalInsights'), { items: next }), 'saveJournalInsight')
  } catch (e) { logDbError('saveJournalInsight', e) }
}

// ── Push subscription (Web Push VAPID) ───────────────────────────────────────

export async function savePushSubscription(sub: PushSubscriptionJSON): Promise<void> {
  if (!currentUid) return
  fireWrite(setDoc(dataRef('pushSubscription'), sub as Record<string, unknown>), 'savePushSubscription')
}

export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!currentUid) return null
  try {
    const snap = await getDoc(dataRef('pushSubscription'))
    return snap.exists() ? (snap.data() as PushSubscriptionJSON) : null
  } catch (e) { logDbError('getPushSubscription', e); return null }
}

export async function deletePushSubscription(): Promise<void> {
  if (!currentUid) return
  try { await deleteDoc(dataRef('pushSubscription')) } catch (e) { logDbError('deletePushSubscription', e) }
}

// ── Account deletion (LGPD Art. 18, IV) ──────────────────────────────────────

export async function deleteAllUserData(uid: string): Promise<void> {
  const DATA_DOCS = [
    'profile', 'workouts', 'diet', 'projects', 'books',
    'habitDefs', 'progress', 'hydration', 'weeklyReviews', 'pushSubscription', 'friends',
    'coachConversations', 'weightLog', 'weekPlan', 'reminderPrefs', 'cycle', 'journalInsights',
    'club', 'garmin', 'garminIgnored',
  ]

  // O resumo do treinador vive fora de users/{uid} e ficaria público para sempre
  // se não fosse apagado aqui. Lido ANTES do perfil sumir — é ele que tem o token.
  const shareToken = (await getProfile())?.coachShareToken
  if (shareToken) await deleteDoc(doc(db, 'coachShares', shareToken)).catch(() => {})

  // O clube também vive fora de users/{uid}: sem esta saída o uid apagado
  // continuaria contando na meta coletiva de um grupo que ele não integra mais.
  const clubId = await getMyClubId()
  if (clubId) {
    const { arrayRemove, updateDoc } = await import('firebase/firestore')
    await updateDoc(doc(db, 'clubs', clubId), { memberUids: arrayRemove(uid) }).catch(() => {})
  }

  await Promise.all(
    DATA_DOCS.map(name =>
      deleteDoc(doc(db, 'users', uid, 'data', name)).catch(() => {}),
    ),
  )

  const [dailySnap, mentalSnap, journalSnap, dailyMonthlySnap, mentalMonthlySnap, journalMonthlySnap] = await Promise.all([
    getDocs(collection(db, 'users', uid, 'daily')).catch(() => null),
    getDocs(collection(db, 'users', uid, 'mental')).catch(() => null),
    getDocs(collection(db, 'users', uid, 'journal')).catch(() => null),
    getDocs(collection(db, 'users', uid, 'dailyMonthly')).catch(() => null),
    getDocs(collection(db, 'users', uid, 'mentalMonthly')).catch(() => null),
    getDocs(collection(db, 'users', uid, 'journalMonthly')).catch(() => null),
  ])

  await Promise.all([
    ...(dailySnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    ...(mentalSnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    ...(journalSnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    ...(dailyMonthlySnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    ...(mentalMonthlySnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    ...(journalMonthlySnap?.docs ?? []).map(({ ref }) => deleteDoc(ref).catch(() => {})),
    deleteDoc(doc(db, 'leaderboard', uid)).catch(() => {}),
    // A entrada no placar do desafio é do servidor: o cliente não tem permissão
    // de apagá-la e precisa pedir. Sem esta chamada o nome ficaria no ranking
    // de um usuário que já não existe.
    forgetChallengeEntry(),
  ])
}
