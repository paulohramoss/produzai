// Vincular, sincronizar e desvincular o Garmin — seção do Perfil.

import { useState } from 'react'
import { Watch } from 'lucide-react'
import { T, C, type Page } from '../data'
import { useGarminStore } from '../../store/useGarminStore'
import { useWorkoutStore } from '../../store/useWorkoutStore'
import { toast } from '../../lib/toast'

const KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken'

const button = (background: string, color = '#fff', border = 'none'): React.CSSProperties => ({
  padding: '10px 16px', borderRadius: T.radius.md, background, color, border,
  fontSize: T.text.md, fontWeight: T.weight.bold, cursor: 'pointer',
})

function when(ms: number | null): string {
  if (!ms) return 'ainda não sincronizado'
  return new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function GarminCard({ setPage }: { setPage: (p: Page) => void }) {
  const { linked, keyHint, lastSyncAt, keyInvalid, syncing, days, connect, sync, disconnect } = useGarminStore()
  const ready = useWorkoutStore(s => s.ready)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await task() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function syncAndReport() {
    const { imported, failed } = await sync()
    const synced = imported === 0 ? 'Garmin sincronizado' : `Garmin sincronizado: ${imported} ${imported === 1 ? 'treino' : 'treinos'}`
    if (failed.length) toast.info(`${synced}. Não vieram: ${failed.join(', ')}`)
    else toast.success(`⌚ ${synced}`)
  }

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      await connect(apiKey.trim())
      setApiKey('')
      await syncAndReport()
    })
  }

  const showForm = !linked || keyInvalid
  const working = busy || syncing

  return (
    <div>
      {linked && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <Watch size={22} color={keyInvalid ? C.red : C.green} />
          <div>
            <div style={{ fontSize: T.text.lg, fontWeight: T.weight.bold, color: keyInvalid ? C.red : C.text }}>
              {keyInvalid ? 'A chave não vale mais' : 'Garmin vinculado'}
            </div>
            <div style={{ fontSize: T.text.sm, color: C.muted2, marginTop: 2 }}>
              Chave terminada em {keyHint} · última sincronização: {when(lastSyncAt)}
            </div>
          </div>
        </div>
      )}

      {linked && !keyInvalid && lastSyncAt && Object.keys(days).length === 0 && (
        <div style={{ fontSize: T.text.base, color: C.orange, lineHeight: 1.6, marginBottom: 14 }}>
          A conta respondeu, mas não tem nenhum dado. Abra o Garmin Connect no celular e
          confira se o relógio está pareado nesta mesma conta.
        </div>
      )}

      {showForm && (
        <form onSubmit={handleConnect}>
          <div style={{ fontSize: T.text.base, color: C.muted2, lineHeight: 1.65, marginBottom: 12 }}>
            Traz sono, energia, HRV, FC de repouso, estresse, passos e atividades.{' '}
            <a href={KEY_PAGE} target="_blank" rel="noreferrer" style={{ color: C.orange }}>Crie uma chave no Garmin Connect</a>{' '}
            e cole abaixo. Ela fica cifrada no servidor.
          </div>
          <label htmlFor="garmin-key" style={{ fontSize: T.text.sm, color: C.muted2, display: 'block', marginBottom: 6 }}>
            Chave da Garmin
          </label>
          <input
            id="garmin-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
            placeholder="GCDC_..."
            style={{
              width: '100%', background: C.card2, border: `1px solid ${C.border2}`, borderRadius: T.radius.md,
              padding: '11px 14px', color: C.text, fontSize: T.text['2xl'], boxSizing: 'border-box', marginBottom: 12,
            }}
          />
          <button type="submit" disabled={working || !apiKey.trim() || !ready}
            style={{ ...button(C.orange), opacity: working || !apiKey.trim() || !ready ? 0.5 : 1 }}>
            {working ? 'Vinculando...' : 'Vincular Garmin'}
          </button>
        </form>
      )}

      {error && <div role="alert" style={{ fontSize: T.text.base, color: C.red, marginTop: 12 }}>{error}</div>}

      {linked && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: showForm ? 14 : 0 }}>
          {!keyInvalid && (
            <>
              <button onClick={() => run(syncAndReport)} disabled={working || !ready}
                style={{ ...button(C.orange), opacity: working || !ready ? 0.5 : 1 }}>
                {syncing ? 'Sincronizando...' : 'Sincronizar agora'}
              </button>
              <button onClick={() => setPage('corpo')} style={button('transparent', C.text, `1px solid ${C.border2}`)}>
                Ver painel do atleta
              </button>
            </>
          )}
          <button
            onClick={() => confirming ? run(async () => { await disconnect(); setConfirming(false); toast.info('Garmin desvinculado') }) : setConfirming(true)}
            disabled={working}
            style={button('transparent', confirming ? C.red : C.muted2, `1px solid ${confirming ? C.red : C.border2}`)}
          >
            {confirming ? 'Confirmar: apagar chave e métricas' : 'Desvincular'}
          </button>
        </div>
      )}
      {linked && confirming && (
        <div style={{ fontSize: T.text.sm, color: C.muted2, marginTop: 10 }}>Os treinos já importados continuam no app.</div>
      )}
    </div>
  )
}
