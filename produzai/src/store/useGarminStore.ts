import { create } from 'zustand'
import { garminRequest, type GarminDay, type GarminLink } from '../lib/garmin'
import { getGarminDays, getIgnoredGarmin } from '../lib/db'
import { auth } from '../lib/firebase'
import { useWorkoutStore } from './useWorkoutStore'
import { useAuthStore } from './useAuthStore'

/** Sincronizar sozinho no máximo uma vez por hora; o botão ignora isto. */
const STALE_MS = 3_600_000

const EMPTY: GarminLink = {
  available: false, linked: false, keyHint: null, linkedAt: null, lastSyncAt: null, keyInvalid: false,
}

interface GarminState extends GarminLink {
  days: Record<string, GarminDay>
  syncing: boolean
  /** Consulta o vínculo e, se estiver velho, sincroniza. Silencioso em falha. */
  start: () => Promise<void>
  connect: (apiKey: string) => Promise<void>
  sync: () => Promise<{ imported: number; failed: string[] }>
  disconnect: () => Promise<void>
  reset: () => void
}

export const useGarminStore = create<GarminState>((set, get) => {
  const uidNow = () => auth.currentUser?.uid ?? ''

  return {
    ...EMPTY,
    days: {},
    syncing: false,

    start: async () => {
      const uid = uidNow()
      try {
        const link = await garminRequest('status')
        if (uidNow() !== uid) return
        set(link)
        if (!link.linked) return
        const days = await getGarminDays()
        if (uidNow() !== uid) return
        set({ days })
        if (!link.keyInvalid && Date.now() - (link.lastSyncAt ?? 0) > STALE_MS) await get().sync()
      } catch (e) {
        // Sem /api (npm run dev) ou sem rede: o app segue igual, sem relógio.
        console.warn('[garmin]', (e as Error).message)
      }
    },

    connect: async apiKey => { set(await garminRequest('connect', { apiKey })) },

    sync: async () => {
      if (get().syncing) return { imported: 0, failed: [] }
      const uid = uidNow()
      set({ syncing: true })
      try {
        const { days, activities, failed, ...link } = await garminRequest('sync')
        const ignored = new Set(await getIgnoredGarmin())
        // Trocou de conta no meio do caminho: estes dados são da anterior.
        if (uidNow() !== uid) return { imported: 0, failed: [] }
        set({ ...link, days })
        const imported = useWorkoutStore.getState().importGarmin(
          activities.filter(a => !ignored.has(a.garminId)),
          useAuthStore.getState().body.weightKg,
        )
        return { imported, failed }
      } catch (e) {
        if ((e as { reason?: string }).reason === 'invalid-key') set({ keyInvalid: true })
        throw e
      } finally {
        set({ syncing: false })
      }
    },

    disconnect: async () => {
      const link = await garminRequest('disconnect')
      set({ ...link, days: {} })
    },

    reset: () => set({ ...EMPTY, days: {}, syncing: false }),
  }
})
