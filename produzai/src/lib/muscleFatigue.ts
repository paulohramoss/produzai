// Fadiga muscular estimada a partir dos treinos registrados.
//
// Séries por grupo muscular, perdendo metade do peso a cada 36 horas. É uma
// regra de bolso para decidir "o que treinar hoje", não uma medida: o app não
// sabe quão perto da falha cada série foi.

import type { ManualWorkout } from '../store/useWorkoutStore'
import { exerciseKey } from './strength'
import { parseDurationToMinutes } from './performance'

export const MUSCLES = ['Peito', 'Costas', 'Ombros', 'Braços', 'Core', 'Quadríceps', 'Posterior e glúteos', 'Panturrilhas'] as const
export type Muscle = typeof MUSCLES[number]

type Load = Partial<Record<Muscle, number>>

/** Ordem importa: a primeira regra que casar vence ("leg press" antes de "press"). */
const RULES: [RegExp, Load][] = [
  [/panturrilha|gemeo|calf/, { Panturrilhas: 1 }],
  [/terra|stiff|deadlift/, { 'Posterior e glúteos': 1, Costas: 0.5 }],
  [/flexora|posterior|gluteo|hip thrust|elevacao pelvica|leg curl/, { 'Posterior e glúteos': 1 }],
  [/extensora|leg extension/, { 'Quadríceps': 1 }],
  [/agacha|squat|leg press|afundo|avanco|hack|passada|bulgaro/, { 'Quadríceps': 1, 'Posterior e glúteos': 0.6 }],
  [/abdominal|prancha|plank|core|obliquo/, { Core: 1 }],
  [/triceps|biceps|rosca|curl|martelo/, { 'Braços': 1 }],
  [/lateral|desenvolvimento|militar|ombro|arnold|shoulder/, { Ombros: 1, 'Braços': 0.3 }],
  [/crucifixo inverso|face pull/, { Ombros: 0.7, Costas: 0.5 }],
  [/remada|puxada|barra fixa|pull|serrote|row/, { Costas: 1, 'Braços': 0.5 }],
  [/supino|flexao|crucifixo|crossover|peck|voador|bench|push|paralela/, { Peito: 1, 'Braços': 0.5, Ombros: 0.4 }],
]

/** Equivalente em séries de 30 minutos de cada cardio. */
const CARDIO: Record<string, Load> = {
  Corrida:   { 'Quadríceps': 2, 'Posterior e glúteos': 2, Panturrilhas: 3 },
  Caminhada: { Panturrilhas: 0.7 },
  Ciclismo:  { 'Quadríceps': 2.5, 'Posterior e glúteos': 1.5 },
  'Natação': { Costas: 2, Ombros: 2, 'Braços': 1 },
  Futebol:   { 'Quadríceps': 2.5, 'Posterior e glúteos': 2.5, Panturrilhas: 2.5 },
}

const HALF_LIFE_H = 36
/** Séries acumuladas que contam como 100%. */
const FULL = 12
const WINDOW_DAYS = 7

export interface MuscleFatigue { muscle: Muscle; pct: number }

export function musclesFor(exerciseName: string): Load {
  const key = exerciseKey(exerciseName)
  return RULES.find(([re]) => re.test(key))?.[1] ?? {}
}

export function computeMuscleFatigue(workouts: ManualWorkout[], now = new Date()): MuscleFatigue[] {
  const total = Object.fromEntries(MUSCLES.map(m => [m, 0])) as Record<Muscle, number>

  for (const w of workouts) {
    const [y, m, d] = w.rawDate.split('-').map(Number)
    // Sem hora registrada, meio-dia é o palpite que menos erra.
    const hours = Math.max(0, (now.getTime() - new Date(y, m - 1, d, 12).getTime()) / 3_600_000)
    if (hours > WINDOW_DAYS * 24) continue
    const left = 0.5 ** (hours / HALF_LIFE_H)

    const add = (load: Load, amount: number) => {
      for (const [muscle, share] of Object.entries(load) as [Muscle, number][]) {
        total[muscle] += share * amount * left
      }
    }
    for (const e of w.exercises ?? []) add(musclesFor(e.name), e.sets.length)
    if (CARDIO[w.type]) add(CARDIO[w.type], (parseDurationToMinutes(w.time) ?? 0) / 30)
  }

  return MUSCLES.map(muscle => ({ muscle, pct: Math.min(100, Math.round((total[muscle] / FULL) * 100)) }))
}
