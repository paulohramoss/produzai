import { auth } from './firebase'

// Ponte para api/strava.
//
// NÃO leve estas atividades para o useWorkoutStore, para o Firestore, para o
// Coach ou para qualquer tela que outra pessoa veja. Os termos do Strava proíbem
// uso com IA, exibição a terceiros e guarda por mais de 7 dias. Ver docs/STRAVA.md.

export interface StravaActivity {
  id: string
  name: string
  sport: string
  date: string
  movingSec: number | null
  distanceKm: number | null
  elevationM: number | null
  avgHr: number | null
  device: string | null
}

export interface StravaLink { available: boolean; linked: boolean; revoked?: boolean }

export class StravaApiError extends Error {
  readonly reason: string
  constructor(message: string, reason: string) {
    super(message)
    this.reason = reason
  }
}

export async function stravaRequest(action: 'status' | 'disconnect'): Promise<StravaLink>
export async function stravaRequest(action: 'start'): Promise<{ url: string }>
export async function stravaRequest(action: 'finish', body: { code: string; state: string; scope: string }): Promise<StravaLink>
export async function stravaRequest(action: 'activities'): Promise<{ activities: StravaActivity[] }>
export async function stravaRequest(action: string, body: object = {}): Promise<unknown> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new StravaApiError('Entre de novo na sua conta.', 'unauthenticated')
  let res: Response
  try {
    res = await fetch('/api/strava', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, action }),
    })
  } catch {
    throw new StravaApiError('Sem conexão com o servidor.', 'offline')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new StravaApiError(data?.error ?? 'Erro ao falar com o Strava.', data?.reason ?? 'error')
  return data
}
