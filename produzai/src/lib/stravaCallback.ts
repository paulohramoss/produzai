// A volta da autorização do Strava: `/?state=strava...&code=...&scope=...`.
//
// Módulo separado e sem Firebase porque roda no App, antes da tela de entrada:
// o código precisa sair da barra de endereço (e do histórico) imediatamente.

export interface StravaCallback { state: string; code: string | null; scope: string; denied: boolean }

let pending: StravaCallback | null = null

export function captureStravaCallback(): void {
  const url = new URL(window.location.href)
  const q = url.searchParams
  const state = q.get('state')
  if (!state?.startsWith('strava.')) return
  pending = { state, code: q.get('code'), scope: q.get('scope') ?? '', denied: q.has('error') }
  for (const k of ['state', 'code', 'scope', 'error']) q.delete(k)
  window.history.replaceState(null, '', url)
}

/** Entrega uma vez só: o código do Strava não pode ser usado de novo. */
export function takeStravaCallback(): StravaCallback | null {
  const p = pending
  pending = null
  return p
}
