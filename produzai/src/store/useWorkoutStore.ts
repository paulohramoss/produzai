import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { userStorage } from '../lib/userStorage'
import { saveWorkouts, ignoreGarminActivity } from '../lib/db'
import { mergeGarminActivities, type GarminActivity } from '../lib/garminImport'
import type { EffortLevel } from '../lib/calories'
import type { Exercise } from '../lib/strength'

export interface ManualWorkout {
  id: string
  type: string
  name: string
  rawDate: string  // "YYYY-MM-DD" for week filtering
  date: string     // friendly display label
  dist: number     // km (0 if not applicable)
  pace: string
  time: string
  cal: number
  hr: number
  elev: number
  effort?: EffortLevel
  source?: 'manual' | 'garmin'
  /** Atividade do Garmin que originou (ou completou) este treino. */
  garminId?: string
  /** Exercícios com séries × reps × carga — o que distância e pace não medem. */
  exercises?: Exercise[]
  /** Como o treino foi, em texto livre: sensação, clima, o que travou. */
  notes?: string
  /** Dor sentida no treino, 1 (leve) a 5 (forte). Ausente = nada a relatar. */
  painLevel?: number
  /** Onde doeu — "joelho direito", "lombar". Só faz sentido com painLevel. */
  painArea?: string
}

/** Dor a partir daqui é sinal de lesão, não de treino puxado. */
export const INJURY_PAIN_LEVEL = 4

interface WorkoutState {
  workouts: ManualWorkout[]
  /**
   * A nuvem já respondeu nesta sessão. Importar antes disso gravaria a lista
   * vazia de partida, mais o importado, por cima do histórico do usuário.
   */
  ready: boolean
  add:    (w: Omit<ManualWorkout, 'id'>) => void
  /** Corrige um treino já registrado, preservando id e origem. */
  update: (id: string, patch: Omit<ManualWorkout, 'id'>) => void
  remove: (id: string) => void
  setAll: (workouts: ManualWorkout[]) => void
  /** Junta atividades do relógio. Devolve quantas entraram ou completaram um treino. */
  importGarmin: (activities: GarminActivity[], weightKg?: number | null) => number
}

/**
 * O Firestore rejeita `undefined`. Campos opcionais que o usuário apagou na
 * edição (nota, dor, exercícios) precisam sumir do objeto, não virar undefined.
 */
function stripUndefined<Item extends object>(obj: Item): Item {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Item
}

export const useWorkoutStore = create<WorkoutState>()(
  persist(
    (set, get) => ({
      workouts: [],
      ready: false,
      add: w => {
        const next = [{ ...w, id: Math.random().toString(36).slice(2) }, ...get().workouts]
        set({ workouts: next })
        saveWorkouts(next)
      },
      update: (id, patch) => {
        const existing = get().workouts.find(w => w.id === id)
        if (!existing) return
        // A origem não é editável: correção de um treino não muda de onde ele veio.
        const merged = stripUndefined({
          ...patch,
          id,
          ...(existing.source ? { source: existing.source } : {}),
          ...(existing.garminId ? { garminId: existing.garminId } : {}),
        })
        const next = get().workouts
          .map(w => (w.id === id ? merged : w))
          .sort((a, b) => b.rawDate.localeCompare(a.rawDate))
        set({ workouts: next })
        saveWorkouts(next)
      },

      remove: id => {
        // Apagar aqui não apaga no relógio: sem lembrar do id, a próxima
        // sincronização traria o treino de volta.
        const garminId = get().workouts.find(w => w.id === id)?.garminId
        if (garminId) ignoreGarminActivity(garminId)
        const next = get().workouts.filter(w => w.id !== id)
        set({ workouts: next })
        saveWorkouts(next)
      },
      setAll: workouts => set({ workouts }),

      importGarmin: (activities, weightKg) => {
        if (!get().ready) return 0
        const { workouts, changed } = mergeGarminActivities(get().workouts, activities, weightKg)
        if (changed > 0) {
          set({ workouts })
          saveWorkouts(workouts)
        }
        return changed
      },
    }),
    {
      name: 'manual_workouts',
      storage: createJSONStorage(() => userStorage),
      skipHydration: true,
      partialize: s => ({ workouts: s.workouts }),
    },
  ),
)
