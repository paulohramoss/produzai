// Dublê de `firebase/app`. Só existe sob o alias de qa/lib/browser.mjs —
// nunca entra no bundle de produção.

// Marca que o app está rodando sob os dublês do QA, não contra o Firebase de
// verdade. `src/lib/billing.ts` lê isto para não cair no paywall: o QA não
// sobe `/api/*` (ver README), então sem este sinal `fetchBilling()` nunca
// acharia a rota e todo usuário semeado veria o Paywall em vez do app.
if (typeof window !== 'undefined') (window as unknown as { __qaFirebaseFakes?: boolean }).__qaFirebaseFakes = true

export function initializeApp() {
  return { name: 'qa' }
}
