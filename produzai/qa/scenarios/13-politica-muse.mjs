// Política de Privacidade 1.1 — entrada do Muse.
//
// Quem consentiu com a versão anterior aceitou um texto que não falava do Muse.
// O que este cenário guarda: essa pessoa é parada na porta com "atualizamos",
// a tela e a política dizem o que o Muse faz, aceitar grava um consentimento
// novo e libera o app — e recusar NÃO grava consentimento nenhum.

import { openSession, seededUser } from '../lib/app.mjs'

// Mesmo corte de src/lib/policy.ts (POLICY_UPDATED_AT).
const POLICY_UPDATED_AT = Date.UTC(2026, 11, 9)
const OLD_CONSENT = 1_700_000_000_000

export default {
  name: 'Política atualizada pede novo consentimento (Muse)',

  async run({ browser, baseUrl, slug, track, check }) {
    // ── Consentimento antigo: aceitar ────────────────────────────────────────
    const user = seededUser({ email: 'politica@qa.dev', profile: { consentAt: OLD_CONSENT } })
    const s = track(await openSession(browser, { baseUrl, scenarioSlug: slug, user }))
    const { page } = s

    check('quem consentiu antes da versão nova é parado na porta',
      await page.getByText('Atualizamos nossa Política de Privacidade').isVisible())
    check('a tela diz o que mudou: o Muse lê e atualiza os dados',
      await page.getByText(/Muse.*lê e atualiza os seus dados/).isVisible())
    check('o app não abre por trás da tela',
      await page.getByRole('button', { name: 'Mais', exact: true }).count() === 0)
    await s.shot('01-atualizamos')

    await page.getByRole('button', { name: 'Ler a Política de Privacidade completa' }).click()
    const policy = page.getByRole('dialog', { name: 'Política de privacidade' })
    const text = await policy.innerText()
    check('política está na versão 1.1', /Versão 1\.1/.test(text))
    check('política descreve o acesso do Muse a todos os usuários',
      /Muse — sistema interno/.test(text) && /de todos os usuários/.test(text))
    check('política diz que o Muse pode gravar', /gravar no seu perfil/.test(text))
    check('política diz o que o Muse NÃO altera',
      /não\s+altera seu consentimento/.test(text))
    check('política informa a retenção dos registros de acesso', /180 dias/.test(text))
    await s.shot('02-politica')
    await policy.getByRole('button', { name: '×' }).click()

    await page.getByRole('button', { name: 'Aceitar e entrar no app' }).click()
    await page.getByRole('button', { name: 'Mais', exact: true }).first().waitFor()
    check('aceitar libera o app', true)

    const profile = (await s.db())[`users/${user.uid}/data/profile`]
    check('aceitar grava um consentimento da versão vigente',
      profile?.consentAt >= POLICY_UPDATED_AT, String(profile?.consentAt))

    await s.goto('/')
    check('depois de aceitar, não pede de novo ao recarregar',
      await page.getByText('Atualizamos nossa Política de Privacidade').count() === 0)

    // ── Consentimento antigo: recusar ────────────────────────────────────────
    const refuser = seededUser({ email: 'recusa@qa.dev', profile: { consentAt: OLD_CONSENT } })
    const r = track(await openSession(browser, { baseUrl, scenarioSlug: slug, user: refuser }))
    await r.page.getByRole('button', { name: /Não aceitar/ }).click()
    await r.page.waitForTimeout(800)
    const refProfile = (await r.db())[`users/${refuser.uid}/data/profile`]
    check('recusar não grava consentimento novo',
      refProfile?.consentAt === OLD_CONSENT, String(refProfile?.consentAt))
    check('recusar encerra a sessão',
      await r.page.evaluate(() => localStorage.getItem('qa_auth_user') === null))

    // ── Consentimento em dia: passa direto ───────────────────────────────────
    const current = track(await openSession(browser, { baseUrl, scenarioSlug: slug }))
    check('quem já consentiu com a versão vigente não vê a tela',
      await current.page.getByText('Atualizamos nossa Política de Privacidade').count() === 0
      && await current.page.getByText('Antes de continuar').count() === 0)
  },
}
