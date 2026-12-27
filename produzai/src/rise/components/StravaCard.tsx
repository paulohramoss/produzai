// Conectar e desconectar o Strava — seção do Perfil.

import { useState } from 'react'
import { T, C, type Page } from '../data'
import { useStravaStore } from '../../store/useStravaStore'

const button = (background: string, color = '#fff', border = 'none'): React.CSSProperties => ({
  padding: '10px 16px', borderRadius: T.radius.md, background, color, border,
  fontSize: T.text.md, fontWeight: T.weight.bold, cursor: 'pointer',
})

export function StravaCard({ setPage }: { setPage: (p: Page) => void }) {
  const { linked, connect, disconnect } = useStravaStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await task() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div>
      <div style={{ fontSize: T.text.base, color: C.muted2, lineHeight: 1.65, marginBottom: 14 }}>
        {linked
          ? 'Conectado. Suas atividades recentes aparecem na página Treino.'
          : 'Veja suas atividades do Strava na página Treino. Só você as vê: elas não são gravadas aqui, não entram no Coach nem no link do treinador. Usa Garmin? Ligue o Garmin Connect ao Strava e os treinos do relógio vêm junto.'}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {linked ? (
          <>
            <button onClick={() => setPage('treino')} style={button(C.orange)}>Ver atividades</button>
            <button onClick={() => run(disconnect)} disabled={busy} style={button('transparent', C.muted2, `1px solid ${C.border2}`)}>
              {busy ? 'Desconectando...' : 'Desconectar Strava'}
            </button>
          </>
        ) : (
          <button onClick={() => run(connect)} disabled={busy} style={button('#FC5200')}>
            {busy ? 'Abrindo o Strava...' : 'Conectar com o Strava'}
          </button>
        )}
      </div>
      {error && <div role="alert" style={{ fontSize: T.text.base, color: C.red, marginTop: 12 }}>{error}</div>}
    </div>
  )
}
