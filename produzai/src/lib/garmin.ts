import { auth } from './firebase'
import type { GarminActivity } from './garminImport'
import type { ReadinessEntry } from './db'
import { todayKey } from './date'

// Ponte para api/garmin. A chave só passa por aqui no momento de vincular;
// depois disso vive cifrada no servidor e nunca volta.

/** Métricas de um dia. Campo ausente = o relógio não mediu. */
export interface GarminDay {
  sleepMin?: number
  deepMin?: number
  lightMin?: number
  remMin?: number
  awakeMin?: number
  sleepScore?: number
  restingHr?: number
  hrv?: number
  hrvWeekly?: number
  hrvStatus?: string
  stress?: number
  steps?: number
  stepGoal?: number
  energy?: number
  energyAt?: number
  energyMax?: number
  energyCharged?: number
  energyDrained?: number
  vo2max?: number
}

export interface GarminLink {
  available: boolean
  linked: boolean
  keyHint: string | null
  linkedAt: number | null
  lastSyncAt: number | null
  keyInvalid: boolean
}

export interface GarminSync extends GarminLink {
  days: Record<string, GarminDay>
  activities: GarminActivity[]
  /** Métricas que não vieram desta vez. */
  failed: string[]
}

export class GarminApiError extends Error {
  readonly reason: string
  constructor(message: string, reason: string) {
    super(message)
    this.reason = reason
  }
}

type Action = 'status' | 'connect' | 'sync' | 'disconnect'

export async function garminRequest(action: 'sync'): Promise<GarminSync>
export async function garminRequest(action: 'connect', body: { apiKey: string }): Promise<GarminLink>
export async function garminRequest(action: 'status' | 'disconnect'): Promise<GarminLink>
export async function garminRequest(action: Action, body: object = {}): Promise<GarminLink | GarminSync> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new GarminApiError('Entre de novo na sua conta.', 'unauthenticated')

  let res: Response
  try {
    res = await fetch('/api/garmin', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, action, today: todayKey() }),
    })
  } catch {
    throw new GarminApiError('Sem conexão com o servidor.', 'offline')
  }

  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new GarminApiError(data?.error ?? 'Erro ao falar com o Garmin.', data?.reason ?? 'error')
  }
  return data
}

/** Pontuação de sono da Garmin (0–100, faixas dela) → escala de 1 a 5 do check-in. */
function qualityFromScore(score: number): number {
  return score >= 90 ? 5 : score >= 80 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : 1
}

/** O que o relógio já sabe do check-in da manhã. Dor e disposição ele não sabe. */
export function readinessFromGarmin(
  day: GarminDay | undefined,
  sleepOptions: number[],
): Partial<Omit<ReadinessEntry, 'loggedAt'>> {
  if (!day) return {}
  const hours = day.sleepMin ? day.sleepMin / 60 : null
  return {
    ...(hours !== null ? {
      sleepHours: sleepOptions.reduce((a, b) => (Math.abs(b - hours) < Math.abs(a - hours) ? b : a)),
    } : {}),
    ...(day.sleepScore ? { sleepQuality: qualityFromScore(day.sleepScore) } : {}),
    ...(day.restingHr ? { restingHr: day.restingHr } : {}),
  }
}
