import { C } from '../rise/data'

/** Mesma escala no mapa do corpo, nas barras e na legenda. */
export const FATIGUE_SCALE = [
  { min: 70, color: C.red, label: 'Fatigado' },
  { min: 35, color: C.orange, label: 'Recuperando' },
  { min: 0, color: C.green, label: 'Descansado' },
]

export const fatigueColor = (pct: number) => FATIGUE_SCALE.find(s => pct >= s.min)!.color
