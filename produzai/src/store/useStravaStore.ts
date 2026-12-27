import { create } from 'zustand'
import { stravaRequest, type StravaActivity } from '../lib/strava'
import { takeStravaCallback } from '../lib/stravaCallback'
import { auth } from '../lib/firebase'
import { toast } from '../lib/toast'

/** Só memória, de propósito: sem `persist` e sem Firestore (ver lib/strava.ts). */
const FRESH_MS = 10 * 60_000

interface StravaState {
  available: boolean
  linked: boolean
  activities: StravaActivity[]
  loadedAt: number
  loading: boolean
  error: string
  start: () => Promise<void>
  connect: () => Promise<void>
  load: (force?: boolean) => Promise<void>
  disconnect: () => Promise<void>
  reset: () => void
}

const EMPTY = { available: false, linked: false, activities: [], loadedAt: 0, loading: false, error: '' }

export const useStravaStore = create<StravaState>((set, get) => ({
  ...EMPTY,

  start: async () => {
    const back = takeStravaCallback()
    try {
      if (back?.denied) toast.info('Strava não conectado: a autorização foi cancelada.')
      else if (back?.code) {
        await stravaRequest('finish', { code: back.code, state: back.state, scope: back.scope })
        toast.success('Strava conectado. Suas atividades estão em Treino.')
      }
    } catch (e) {
      toast.error((e as Error).message)
    }
    const uid = auth.currentUser?.uid
    try {
      const { available, linked } = await stravaRequest('status')
      if (auth.currentUser?.uid === uid) set({ available, linked })
    } catch (e) {
      console.warn('[strava]', (e as Error).message)
    }
  },

  connect: async () => { window.location.assign((await stravaRequest('start')).url) },

  load: async force => {
    const s = get()
    if (!s.linked || s.loading || (!force && Date.now() - s.loadedAt < FRESH_MS)) return
    const uid = auth.currentUser?.uid
    set({ loading: true, error: '' })
    try {
      const { activities } = await stravaRequest('activities')
      if (auth.currentUser?.uid === uid) set({ activities, loadedAt: Date.now() })
    } catch (e) {
      if (auth.currentUser?.uid !== uid) return
      // `loadedAt` também na falha: reabrir a tela não pode martelar o limite.
      set({ error: (e as Error).message, loadedAt: Date.now() })
      if ((e as { reason?: string }).reason === 'revoked') set({ linked: false, activities: [] })
    } finally {
      set({ loading: false })
    }
  },

  disconnect: async () => {
    const { available, revoked } = await stravaRequest('disconnect')
    set({ ...EMPTY, available })
    if (revoked === false) toast.info('Desconectado aqui, mas o Strava não confirmou. Remova o app também em strava.com/settings/apps.')
    else toast.info('Strava desconectado')
  },

  reset: () => set(EMPTY),
}))
