// Contas do painel do atleta: visão geral do período, modalidades e o ano dia a dia.
//
// Só entram os treinos do app (manuais e do Garmin). Atividades do Strava ficam
// de fora porque os termos deles não permitem agregá-las. Ver docs/STRAVA.md.

import type { ManualWorkout } from '../store/useWorkoutStore'
import { dayKeyOffset, toLocalISO } from './date'
import { parseDurationToMinutes } from './performance'
import { exerciseVolume } from './strength'

export interface Totals { workouts: number; activeDays: number; minutes: number; km: number; volumeKg: number }
export interface TypeTotals extends Totals { type: string }

const minutesOf = (w: ManualWorkout) => parseDurationToMinutes(w.time) ?? 0

export function totals(list: ManualWorkout[]): Totals {
  return {
    workouts: list.length,
    activeDays: new Set(list.map(w => w.rawDate)).size,
    minutes: list.reduce((s, w) => s + minutesOf(w), 0),
    km: Math.round(list.reduce((s, w) => s + (w.dist || 0), 0) * 10) / 10,
    volumeKg: Math.round(list.reduce((s, w) => s + (w.exercises ?? []).reduce((v, e) => v + exerciseVolume(e), 0), 0)),
  }
}

/** Treinos das últimas N semanas, contando hoje. Data futura não entra. */
export function inLastWeeks(workouts: ManualWorkout[], weeks: number, now = new Date()): ManualWorkout[] {
  const from = dayKeyOffset(-(weeks * 7 - 1), now)
  const to = toLocalISO(now)
  return workouts.filter(w => w.rawDate >= from && w.rawDate <= to)
}

export function byType(list: ManualWorkout[]): TypeTotals[] {
  const groups = new Map<string, ManualWorkout[]>()
  for (const w of list) groups.set(w.type, [...(groups.get(w.type) ?? []), w])
  return [...groups].map(([type, ws]) => ({ type, ...totals(ws) }))
    .sort((a, b) => b.minutes - a.minutes || b.workouts - a.workouts)
}

export interface DayCell { date: string; workouts: number; minutes: number; level: 0 | 1 | 2 | 3 | 4 }

/** Faixas fixas, e não relativas ao máximo: um longão não apaga o resto do ano. */
function levelOf(workouts: number, minutes: number): DayCell['level'] {
  if (workouts === 0) return 0
  return minutes >= 90 ? 4 : minutes >= 60 ? 3 : minutes >= 30 ? 2 : 1
}

/** O ano em colunas de semana, de segunda a domingo. `null` completa as pontas. */
export function yearGrid(workouts: ManualWorkout[], year: number): (DayCell | null)[][] {
  const byDay = new Map<string, ManualWorkout[]>()
  for (const w of workouts) byDay.set(w.rawDate, [...(byDay.get(w.rawDate) ?? []), w])

  const cells: (DayCell | null)[] = Array((new Date(year, 0, 1).getDay() + 6) % 7).fill(null)
  for (const d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const date = toLocalISO(d)
    const list = byDay.get(date) ?? []
    const minutes = list.reduce((s, w) => s + minutesOf(w), 0)
    cells.push({ date, workouts: list.length, minutes, level: levelOf(list.length, minutes) })
  }
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}
