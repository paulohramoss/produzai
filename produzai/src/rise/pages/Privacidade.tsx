import { useEffect } from 'react'
import { T, C, safeInset, displayStyle } from '../data'
import { PrivacyPolicyText } from '../components/PrivacyPolicyText'

/** Página pública: abre sem login, em /privacidade. */
export default function Privacidade() {
  useEffect(() => { document.title = 'Política de Privacidade | The Rise Plan' }, [])
  return (
    <main style={{ background: C.bg, minHeight: '100dvh', padding: `${safeInset('top', 32)} 20px ${safeInset('bottom', 48)}` }}>
      <div style={{ maxWidth: 680, margin: '0 auto', fontSize: T.text.lg, color: C.muted2, lineHeight: 1.75 }}>
        <a href="/" style={{ color: C.orange, fontSize: T.text.md }}>← The Rise Plan</a>
        <h1 style={{ fontSize: T.text['6xl'], color: C.text, margin: '16px 0 8px', ...displayStyle }}>Política de Privacidade</h1>
        <PrivacyPolicyText />
      </div>
    </main>
  )
}
