// Visão geral do período, desempenho por modalidade e constância do ano.

import { useContext, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { T, C, displayStyle } from '../data'
import { Card, Bar } from '../primitives'
import { LayoutContext } from '../LayoutContext'
import { useWorkoutStore } from '../../store/useWorkoutStore'
import { byType, inLastWeeks, totals, yearGrid, type DayCell } from '../../lib/athletePanel'
import { formatDuration } from '../../lib/performance'
import { todayKey } from '../../lib/date'

const PERIODS = [4, 12, 52]
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const WEEKDAYS = ['Seg', '', 'Qua', '', 'Sex', '', '']
/** Um matiz só, do apagado ao claro: mais forte é mais tempo de treino. */
const LEVELS = [C.card3, '#6B3410', '#A84F12', '#F97316', '#FDBA74']
const LEVEL_LABEL = ['Sem treino', 'Até 30 min', '30 a 59 min', '60 a 89 min', '90 min ou mais']

const num = (v: number) => v.toLocaleString('pt-BR')
const time = (min: number) => (min > 0 ? formatDuration(min) : '—')
const weight = (kg: number) => (kg >= 1000 ? `${num(Math.round(kg / 100) / 10)} t` : `${num(kg)} kg`)
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`
const title: React.CSSProperties = { fontSize: T.text.xl, ...displayStyle }

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: T.text.sm, color: C.muted2 }}>{label}</div>
      <div style={{ fontSize: T.text['5xl'], ...displayStyle }}>{value}</div>
    </div>
  )
}

function Period({ isMobile }: { isMobile: boolean }) {
  const workouts = useWorkoutStore(s => s.workouts)
  const [weeks, setWeeks] = useState(12)
  const list = useMemo(() => inLastWeeks(workouts, weeks), [workouts, weeks])
  const all = totals(list)
  const types = byType(list)
  const most = Math.max(1, ...types.map(t => t.minutes))

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        <div style={title}>Visão geral</div>
        <div role="group" aria-label="Período" style={{ display: 'flex', gap: 6 }}>
          {PERIODS.map(p => (
            <button key={p} onClick={() => setWeeks(p)} aria-pressed={p === weeks}
              style={{
                padding: '6px 10px', borderRadius: T.radius.sm, fontSize: T.text.base, cursor: 'pointer',
                border: `1px solid ${p === weeks ? C.orange : C.border2}`, background: p === weeks ? C.od : 'none',
                color: p === weeks ? C.text : C.muted2,
              }}>
              {p === 52 ? '1 ano' : `${p} semanas`}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(5, 1fr)', gap: 14 }}>
        <Stat label="Treinos" value={num(all.workouts)} />
        <Stat label="Dias ativos" value={num(all.activeDays)} />
        <Stat label="Tempo" value={time(all.minutes)} />
        <Stat label="Distância" value={all.km ? `${num(all.km)} km` : '—'} />
        <Stat label="Peso total" value={all.volumeKg ? weight(all.volumeKg) : '—'} />
      </div>

      <div style={{ fontSize: T.text.lg, fontWeight: T.weight.semibold, margin: '22px 0 6px' }}>Por modalidade</div>
      {types.length === 0 && <div style={{ fontSize: T.text.md, color: C.muted2 }}>Nenhum treino neste período.</div>}
      {types.map(t => (
        <div key={t.type} style={{ padding: '10px 0', borderTop: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
            <span style={{ fontSize: T.text.md, fontWeight: T.weight.semibold }}>{t.type}</span>
            <span style={{ fontSize: T.text.base, color: C.muted2, textAlign: 'right' }}>
              {[plural(t.workouts, 'treino', 'treinos'), t.minutes > 0 && time(t.minutes), t.km > 0 && `${num(t.km)} km`, t.volumeKg > 0 && weight(t.volumeKg)].filter(Boolean).join(' · ')}
            </span>
          </div>
          <div style={{ display: 'flex' }}><Bar pct={(t.minutes / most) * 100} color={C.orange} h={6} /></div>
        </div>
      ))}
    </Card>
  )
}

function describe(c: DayCell): string {
  const [y, m, d] = c.date.split('-').map(Number)
  const day = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  return c.workouts === 0 ? `${day}: sem treino`
    : `${day}: ${plural(c.workouts, 'treino', 'treinos')}${c.minutes ? `, ${formatDuration(c.minutes)}` : ''}`
}

function Constancy() {
  const workouts = useWorkoutStore(s => s.workouts)
  const today = todayKey()
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const [picked, setPicked] = useState<DayCell | null>(null)
  const grid = useMemo(() => yearGrid(workouts, year), [workouts, year])
  const sum = useMemo(() => totals(workouts.filter(w => w.rawDate.startsWith(`${year}-`) && w.rawDate <= today)), [workouts, year, today])
  const firstYear = Math.min(thisYear, ...workouts.map(w => Number(w.rawDate.slice(0, 4))).filter(Boolean))

  const go = (y: number) => { setYear(y); setPicked(null) }
  const arrow = (enabled: boolean): React.CSSProperties => ({
    background: 'none', border: 'none', color: enabled ? C.text : C.muted, padding: 8, display: 'flex', cursor: enabled ? 'pointer' : 'default',
  })

  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={title}>Constância</div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <button aria-label="Ano anterior" disabled={year <= firstYear} onClick={() => go(year - 1)} style={arrow(year > firstYear)}><ChevronLeft size={16} /></button>
          <span style={{ fontSize: T.text.md }}>{year}</span>
          <button aria-label="Próximo ano" disabled={year >= thisYear} onClick={() => go(year + 1)} style={arrow(year < thisYear)}><ChevronRight size={16} /></button>
        </div>
      </div>
      <div style={{ fontSize: T.text.base, color: C.muted2, margin: '4px 0 14px' }}>
        {plural(sum.activeDays, 'dia ativo', 'dias ativos')} · {plural(sum.workouts, 'treino', 'treinos')} em {year}
      </div>

      {/* No celular o ano rola de lado; começa no fim, onde está o presente. */}
      <div key={year} ref={el => { if (el) el.scrollLeft = year === thisYear ? (el.scrollWidth * Number(today.slice(5, 7))) / 12 - el.clientWidth : 0 }}
        style={{ overflowX: 'auto', paddingBottom: 6 }}>
        <div role="img" aria-label={`${sum.activeDays} dias ativos em ${year}`}
          style={{ display: 'grid', gridTemplateColumns: `28px repeat(${grid.length}, minmax(11px, 1fr))`, gap: 3, minWidth: 760 }}>
          {WEEKDAYS.map((d, i) => (
            <span key={`d${i}`} style={{ gridColumn: 1, gridRow: i + 1, fontSize: T.text.xs, color: C.muted2, alignSelf: 'center' }}>{d}</span>
          ))}
          {grid.flatMap((week, x) => week.map((c, y) => c && (
            <div key={c.date} data-day={c.date} title={describe(c)} onClick={() => setPicked(c)}
              style={{
                gridColumn: x + 2, gridRow: y + 1, aspectRatio: '1', borderRadius: 3, cursor: 'pointer',
                background: LEVELS[c.level], opacity: c.date > today ? 0.35 : 1,
                outline: picked?.date === c.date || c.date === today ? `1px solid ${C.text}` : 'none',
              }} />
          )))}
          {MONTHS.map((m, i) => (
            <span key={m} style={{ gridColumn: `${grid.findIndex(w => w.some(c => c?.date === `${year}-${String(i + 1).padStart(2, '0')}-01`)) + 2} / span 4`, gridRow: 8, fontSize: T.text.xs, color: C.muted2 }}>{m}</span>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 10, fontSize: T.text.sm, color: C.muted2 }}>
        <span aria-live="polite">{picked ? describe(picked) : 'Toque num dia para ver o que você fez.'}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          Menos tempo {LEVELS.map((c, i) => <span key={c} title={LEVEL_LABEL[i]} style={{ width: 11, height: 11, borderRadius: 3, background: c }} />)} Mais
        </span>
      </div>
    </Card>
  )
}

export function TrainingOverview() {
  const { isMobile } = useContext(LayoutContext)
  return <><Period isMobile={isMobile} /><Constancy /></>
}
