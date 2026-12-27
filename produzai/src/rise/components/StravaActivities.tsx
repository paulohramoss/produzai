// Atividades do Strava na página Treino.
//
// Lista à parte, fora de "Atividades recentes", porque estes treinos não entram
// nas contas do app (carga, recordes, XP) nem são gravados. Ver lib/strava.ts.

import { useEffect } from 'react'
import { T, C, displayStyle } from '../data'
import { Card } from '../primitives'
import { useStravaStore } from '../../store/useStravaStore'
import { formatDuration, friendlyDate } from '../../lib/performance'
import type { StravaActivity } from '../../lib/strava'

const SPORT: Record<string, string> = {
  Run: 'Corrida', TrailRun: 'Corrida em trilha', VirtualRun: 'Corrida virtual', Walk: 'Caminhada', Hike: 'Trilha',
  Ride: 'Pedal', VirtualRide: 'Pedal virtual', GravelRide: 'Gravel', MountainBikeRide: 'Mountain bike', EBikeRide: 'E-bike',
  Swim: 'Natação', WeightTraining: 'Musculação', Workout: 'Treino', Crossfit: 'CrossFit', Yoga: 'Yoga', Pilates: 'Pilates',
  HighIntensityIntervalTraining: 'HIIT', Soccer: 'Futebol', Rowing: 'Remo', Elliptical: 'Elíptico', Tennis: 'Tênis',
}

function details(a: StravaActivity): string {
  return [
    SPORT[a.sport] ?? a.sport,
    a.distanceKm && `${a.distanceKm.toLocaleString('pt-BR')} km`,
    a.movingSec && formatDuration(Math.max(1, Math.round(a.movingSec / 60))),
    a.elevationM && `${a.elevationM} m de subida`,
    a.avgHr && `${a.avgHr} bpm`,
  ].filter(Boolean).join(' · ')
}

export function StravaActivities() {
  const { linked, activities, loading, loadedAt, error, load } = useStravaStore()
  useEffect(() => { if (linked) load() }, [linked, load])
  if (!linked) return null

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <div style={{ fontSize: T.text.xl, ...displayStyle }}>Suas atividades no Strava</div>
        <button onClick={() => load(true)} disabled={loading}
          style={{ background: 'none', border: `1px solid ${C.border2}`, borderRadius: T.radius.sm, padding: '6px 12px', color: C.text, fontSize: T.text.base, cursor: 'pointer' }}>
          {loading ? 'Atualizando...' : 'Atualizar'}
        </button>
      </div>
      {error && <div role="alert" style={{ fontSize: T.text.base, color: C.red, padding: '8px 0' }}>{error}</div>}
      {!error && loadedAt > 0 && activities.length === 0 && (
        <div style={{ fontSize: T.text.md, color: C.muted2, padding: '8px 0' }}>Nenhuma atividade recente no Strava.</div>
      )}
      {activities.slice(0, 10).map(a => (
        <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderTop: `1px solid ${C.border}` }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: T.text.lg, fontWeight: T.weight.semibold }}>{a.name}</div>
            <div style={{ fontSize: T.text.base, color: C.muted2, marginTop: 2, lineHeight: 1.5 }}>{friendlyDate(a.date)} · {details(a)}</div>
            {a.device && <div style={{ fontSize: T.text.sm, color: C.muted2, marginTop: 2 }}>{a.device}</div>}
          </div>
          <a href={`https://www.strava.com/activities/${a.id}`} target="_blank" rel="noreferrer"
            style={{ color: '#FC5200', fontWeight: T.weight.bold, fontSize: T.text.base, whiteSpace: 'nowrap' }}>
            Ver no Strava
          </a>
        </div>
      ))}
    </Card>
  )
}
