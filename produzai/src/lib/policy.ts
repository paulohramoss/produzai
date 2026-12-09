// Versão vigente da Política de Privacidade.
//
// O consentimento é um timestamp (`profile.consentAt`). Quem aceitou ANTES de
// `POLICY_UPDATED_AT` aceitou um texto que não descrevia o tratamento atual —
// então o app pede o aceite de novo. Mudou o QUE se faz com os dados (novo
// destinatário, nova finalidade)? Suba a versão e a data aqui. Correção de
// texto que não muda o tratamento não precisa.

export const POLICY_VERSION = '1.1'

/** 9 de dezembro de 2026, 00:00 UTC — entrada do Muse (api/muse). */
export const POLICY_UPDATED_AT = Date.UTC(2026, 11, 9)

export const POLICY_UPDATED_LABEL = 'dezembro de 2026'

/** O consentimento gravado cobre a versão vigente da política? */
export function consentIsCurrent(consentAt: number | undefined | null): boolean {
  return typeof consentAt === 'number' && consentAt >= POLICY_UPDATED_AT
}
