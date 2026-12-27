// Painel do atleta: o que o relógio mediu, a fadiga estimada e o ritmo dos treinos.
//
// Fadiga e treinos funcionam sem relógio nenhum, por isso a página existe para todos. A
// parte do Garmin só aparece para quem pode vincular.

import { useContext, useMemo } from 'react'
import { Watch } from 'lucide-react'
import { ResponsiveContainer, LineChart, Line, YAxis } from 'recharts'
import { T, C, type Page, displayStyle } from '../data'
import { Card, Bar, Dot } from '../primitives'
import { BodyMap } from '../components/BodyMap'
import { TrainingOverview } from '../components/TrainingOverview'
import { FATIGUE_SCALE, fatigueColor } from '../../lib/fatigueColor'
import { LayoutContext } from '../LayoutContext'
import { useGarminStore } from '../../store/useGarminStore'
import { useWorkoutStore } from '../../store/useWorkoutStore'
import type { GarminDay } from '../../lib/garmin'
import { lastNDays, todayKey, yesterdayKey } from '../../lib/date'
import { computeMuscleFatigue } from '../../lib/muscleFatigue'

const TREND_DAYS = 14

const HRV_LABEL: Record<string, string> = {
  BALANCED: 'equilibrado', UNBALANCED: 'desequilibrado', LOW: 'baixo', POOR: 'ruim',
}

const hm = (min: number) => `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}`
const dm = (day: string) => day.split('-').slice(1).reverse().join('/')

interface Metric {
  label: string
  field: keyof GarminDay
  color: string
  format: (v: number) => string
  detail?: (d: GarminDay) => string | null
}

const METRICS: Metric[] = [
  { label: 'Sono', field: 'sleepMin', color: C.blue, format: hm,
    detail: d => [d.sleepScore && `nota ${d.sleepScore}`, d.deepMin && `profundo ${hm(d.deepMin)}`].filter(Boolean).join(' · ') || null },
  { label: 'HRV noturno', field: 'hrv', color: C.purple, format: v => `${v} ms`,
    detail: d => (d.hrvStatus ? HRV_LABEL[d.hrvStatus] ?? null : null) },
  { label: 'FC de repouso', field: 'restingHr', color: C.red, format: v => `${v} bpm` },
  { label: 'Estresse médio', field: 'stress', color: C.orange, format: v => `${v}/100` },
  { label: 'Passos', field: 'steps', color: C.green, format: v => v.toLocaleString('pt-BR'),
    detail: d => (d.stepGoal ? `meta ${d.stepGoal.toLocaleString('pt-BR')}` : null) },
  { label: 'VO₂ máx', field: 'vo2max', color: C.pink, format: v => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) },
]

function MetricCard({ metric, days, dates }: { metric: Metric; days: Record<string, GarminDay>; dates: string[] }) {
  const points = dates.map(date => ({ date, v: days[date]?.[metric.field] as number | undefined }))
  const last = [...points].reverse().find(p => p.v !== undefined)
  // Valor velho sem data passaria por medida de hoje.
  const age = !last || last.date === todayKey() ? null : last.date === yesterdayKey() ? 'ontem' : dm(last.date)
  const detail = last ? metric.detail?.(days[last.date]) : null

  return (
    <Card style={{ padding: T.space.lg }}>
      <div style={{ fontSize: T.text.base, color: C.muted2 }}>{metric.label}</div>
      <div style={{ fontSize: T.text['6xl'], margin: '4px 0', ...displayStyle, color: last ? C.text : C.muted }}>
        {last ? metric.format(last.v!) : '—'}
      </div>
      <div style={{ fontSize: T.text.sm, color: C.muted2, minHeight: 16 }}>
        {last ? [age, detail].filter(Boolean).join(' · ') : 'sem medida em 14 dias'}
      </div>
      {points.filter(p => p.v !== undefined).length > 1 && (
        <div aria-hidden style={{ height: 40, marginTop: 8 }}>
          <ResponsiveContainer>
            <LineChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
              <YAxis hide domain={['dataMin', 'dataMax']} />
              <Line dataKey="v" stroke={metric.color} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}

function EnergyCard({ day }: { day?: GarminDay }) {
  const energy = day?.energy
  const color = energy === undefined ? C.muted : energy >= 60 ? C.green : energy >= 30 ? C.orange : C.red
  const at = day?.energyAt
    ? new Date(day.energyAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : null
  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: T.text.xl, ...displayStyle }}>Energia (Body Battery)</div>
          <div style={{ fontSize: T.text.sm, color: C.muted2, marginTop: 4 }}>
            {energy === undefined
              ? 'Sem leitura hoje. Sincronize o relógio com o Garmin Connect.'
              : [`leitura das ${at}`, day?.energyCharged != null && `+${day.energyCharged} carregou`, day?.energyDrained != null && `−${day.energyDrained} gastou`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div style={{ fontSize: 38, lineHeight: 1, ...displayStyle, color }}>{energy ?? '—'}</div>
      </div>
      <Bar pct={energy ?? 0} color={color} h={8} />
    </Card>
  )
}

export function Corpo({ setPage }: { setPage: (p: Page) => void }) {
  const { isMobile } = useContext(LayoutContext)
  const { available, linked, keyInvalid, days } = useGarminStore()
  const workouts = useWorkoutStore(s => s.workouts)
  const fatigue = useMemo(() => computeMuscleFatigue(workouts), [workouts])
  const tired = fatigue.some(f => f.pct > 0)
  const dates = lastNDays(TREND_DAYS)

  return (
    <div>
      <div style={{ marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: isMobile ? 22 : 26, ...displayStyle }}>
          <Watch size={20} color={C.orange} /> Painel do atleta
        </div>
        <div style={{ fontSize: T.text.md, color: C.muted2, marginTop: 4 }}>Recuperação, fadiga e o ritmo dos seus treinos.</div>
      </div>

      {available && (!linked || keyInvalid) && (
        <Card onClick={() => setPage('perfil')} style={{ marginBottom: 16 }}>
          <div style={{ fontSize: T.text.xl, ...displayStyle }}>{keyInvalid ? 'Sua chave do Garmin não vale mais' : 'Vincule seu Garmin'}</div>
          <div style={{ fontSize: T.text.md, color: C.muted2, marginTop: 4 }}>
            {keyInvalid ? 'Crie outra e atualize no Perfil →' : 'Sono, energia e HRV aparecem aqui. Abrir o Perfil →'}
          </div>
        </Card>
      )}

      {linked && (
        <>
          <EnergyCard day={days[todayKey()]} />
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(3, 1fr)', gap: isMobile ? 10 : 16, marginBottom: 16 }}>
            {METRICS.map(m => <MetricCard key={m.field} metric={m} days={days} dates={dates} />)}
          </div>
        </>
      )}

      <Card style={{ marginBottom: 16 }}>
        <div style={{ fontSize: T.text.xl, ...displayStyle }}>Fadiga muscular</div>
        <div style={{ fontSize: T.text.base, color: C.muted2, lineHeight: 1.6, margin: '4px 0 16px' }}>
          {tired
            ? 'Estimativa pelos treinos dos últimos 7 dias. Exercícios sem nome conhecido não entram.'
            : 'Nenhum treino com carga muscular nos últimos 7 dias. Registre os exercícios para ver o que ainda está cansado.'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 24, alignItems: 'center' }}>
          <div>
            <BodyMap fatigue={fatigue} />
            <div style={{ display: 'flex', justifyContent: 'center', gap: 14, marginTop: 12, fontSize: T.text.sm, color: C.muted2 }}>
              {[...FATIGUE_SCALE].reverse().map(s => (
                <span key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Dot color={s.color} /> {s.label}</span>
              ))}
            </div>
          </div>
          <div>
            {fatigue.map(f => (
              <div key={f.muscle} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0' }}>
                <span style={{ fontSize: T.text.md, width: 140, flexShrink: 0 }}>{f.muscle}</span>
                <Bar pct={f.pct} color={fatigueColor(f.pct)} h={6} />
                <span style={{ fontSize: T.text.base, color: C.muted2, width: 40, textAlign: 'right' }}>{f.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <TrainingOverview />
    </div>
  )
}
