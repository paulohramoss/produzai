// Corpo de frente e de costas, com cada grupo muscular pintado pela fadiga.
//
// Só metade é desenhada; a outra é o espelho. Cor nunca é a única pista: a lista
// com os percentuais fica ao lado (Corpo.tsx).

import { T, C } from '../data'
import type { Muscle, MuscleFatigue } from '../../lib/muscleFatigue'
import { fatigueColor } from '../../lib/fatigueColor'

type Shape = [d: string, muscle?: Muscle]

const NECK: Shape = ['M60 28 L66 28 L67 39 L77 44 L60 46 Z']
const ARM: Shape[] = [
  ['M76 45 C86 43 93 50 93 60 C89 62 84 60 81 56 C79 52 77 49 76 45 Z', 'Ombros'],
  ['M83 61 C87 63 91 63 94 62 C97 72 97 82 95 90 L88 90 C85 80 83 70 83 61 Z', 'Braços'],
  ['M88 92 L96 92 C100 102 101 112 101 122 L95 123 C91 112 88 102 88 92 Z', 'Braços'],
  ['M95 125 L102 124 C105 130 104 137 100 138 C96 137 94 131 95 125 Z'],
]
const FOOT: Shape = ['M69 246 L77 246 C81 249 84 252 82 254 L69 254 Z']

const FRONT: Shape[] = [
  NECK, ...ARM,
  ['M61 47 L75 46 C79 52 81 58 80 66 C74 72 66 72 61 69 Z', 'Peito'],
  ['M61 72 C67 75 74 74 79 70 C79 84 77 96 78 108 L61 118 Z', 'Core'],
  ['M61 120 L78 110 L82 124 L61 130 Z'],
  ['M62 132 L82 126 C87 145 85 166 79 184 L68 184 C64 168 61 150 62 132 Z', 'Quadríceps'],
  ['M68 186 L79 186 L79 195 L68 195 Z'],
  ['M67 197 L79 197 C82 212 79 230 76 244 L70 244 C67 230 65 212 67 197 Z'],
  FOOT,
]

const BACK: Shape[] = [
  NECK, ...ARM,
  ['M61 47 L75 46 C81 56 82 66 80 76 C78 90 77 98 78 106 L61 112 Z', 'Costas'],
  ['M61 114 L78 108 C86 118 86 132 80 138 L61 138 Z', 'Posterior e glúteos'],
  ['M62 141 L83 139 C86 156 83 172 79 184 L68 184 C64 170 61 156 62 141 Z', 'Posterior e glúteos'],
  ['M68 186 L79 186 L79 194 L68 194 Z'],
  ['M67 196 L79 196 C84 208 80 224 75 230 L71 230 C66 222 64 208 67 196 Z', 'Panturrilhas'],
  ['M70 232 L76 232 L76 244 L70 244 Z'],
  FOOT,
]

function Figure({ label, shapes, pct }: { label: string; shapes: Shape[]; pct: Record<string, number> }) {
  const half = shapes.map(([d, muscle], i) => (
    <path key={i} d={d} fill={muscle ? fatigueColor(pct[muscle]) : C.border2}
      fillOpacity={muscle ? 0.3 + 0.7 * (pct[muscle] / 100) : 1} stroke={C.card} strokeWidth={1}>
      {muscle && <title>{`${muscle}: ${pct[muscle]}%`}</title>}
    </path>
  ))
  return (
    <figure style={{ margin: 0, flex: 1, maxWidth: 170, textAlign: 'center' }}>
      <svg viewBox="12 0 96 258" role="img" aria-label={`Fadiga muscular, ${label}`} style={{ width: '100%', display: 'block' }}>
        <ellipse cx={60} cy={16} rx={10} ry={13} fill={C.border2} />
        {half}
        <g transform="translate(120 0) scale(-1 1)">{half}</g>
      </svg>
      <figcaption style={{ fontSize: T.text.sm, color: C.muted2, marginTop: 6 }}>{label}</figcaption>
    </figure>
  )
}

export function BodyMap({ fatigue }: { fatigue: MuscleFatigue[] }) {
  const pct = Object.fromEntries(fatigue.map(f => [f.muscle, f.pct]))
  return (
    <div style={{ display: 'flex', justifyContent: 'center', gap: 12 }}>
      <Figure label="Frente" shapes={FRONT} pct={pct} />
      <Figure label="Costas" shapes={BACK} pct={pct} />
    </div>
  )
}
