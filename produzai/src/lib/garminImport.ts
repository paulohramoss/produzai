// Atividades do relógio entrando na lista de treinos do app.
//
// Duas garantias: sincronizar de novo não duplica nem desfaz o que a pessoa
// editou, e o treino que ela já tinha registrado à mão é COMPLETADO pelo
// relógio, não repetido. Contar a mesma corrida duas vezes dobraria a carga.

import { buildWorkout } from './workouts'
import { parseDurationToMinutes } from './performance'
import type { EffortLevel } from './calories'
import type { ManualWorkout } from '../store/useWorkoutStore'

export interface GarminActivity {
  garminId: string
  type: string
  name?: string
  rawDate: string
  durationMin: number
  dist?: number
  cal?: number
  hr?: number
  elev?: number
  effort?: number
}

/** Mesmo dia, mesmo tipo e duração parecida: é o mesmo treino. */
function isSameSession(w: ManualWorkout, a: GarminActivity): boolean {
  if (w.garminId || w.rawDate !== a.rawDate || w.type !== a.type) return false
  const min = parseDurationToMinutes(w.time) ?? 0
  return min > 0 && Math.abs(min - a.durationMin) <= Math.max(10, a.durationMin * 0.25)
}

function toWorkout(a: GarminActivity, weightKg?: number | null): ManualWorkout {
  return {
    ...buildWorkout({
      type: a.type, name: a.name, durationMin: a.durationMin, dist: a.dist,
      hr: a.hr, effort: a.effort as EffortLevel | undefined, date: a.rawDate, weightKg,
    }),
    ...(a.cal ? { cal: a.cal } : {}),
    ...(a.elev ? { elev: a.elev } : {}),
    id: `garmin-${a.garminId}`,
    garminId: a.garminId,
    source: 'garmin',
  }
}

/** Só preenche o que está em branco: o que a pessoa escreveu fica. */
function complete(w: ManualWorkout, a: GarminActivity): ManualWorkout {
  return {
    ...w,
    garminId: a.garminId,
    hr: w.hr || a.hr || 0,
    elev: w.elev || a.elev || 0,
  }
}

export function mergeGarminActivities(
  current: ManualWorkout[],
  activities: GarminActivity[],
  weightKg?: number | null,
): { workouts: ManualWorkout[]; changed: number } {
  const workouts = [...current]
  const known = new Set(current.map(w => w.garminId).filter(Boolean))
  let changed = 0

  for (const a of activities) {
    if (known.has(a.garminId)) continue
    known.add(a.garminId)
    const i = workouts.findIndex(w => isSameSession(w, a))
    if (i >= 0) workouts[i] = complete(workouts[i], a)
    else workouts.push(toWorkout(a, weightKg))
    changed++
  }

  if (changed > 0) workouts.sort((x, y) => y.rawDate.localeCompare(x.rawDate))
  return { workouts, changed }
}
