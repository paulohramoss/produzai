// Strava, da autorização à lista. O /api/strava é o de verdade; de mentira são o
// login, o banco do servidor e o próprio Strava.

import { openSession, seededUser } from '../lib/app.mjs'
import { createHandler } from '../../api/strava/index.js'
import { fakeStrava, RUN } from '../../api/strava/_fixtures.mjs'
import { memoryDb } from '../../api/garmin/_fixtures.mjs'

export default {
  name: 'Conectar o Strava e ver as atividades',

  async run({ browser, baseUrl, slug, track, check }) {
    Object.assign(process.env, { INTEGRATIONS_ENC_KEY: 'ab'.repeat(32), STRAVA_CLIENT_ID: '1', STRAVA_CLIENT_SECRET: 'segredo-de-teste', STRAVA_ALLOWED_EMAILS: 'strava@qa.dev' })
    const strava = fakeStrava({ activities: [RUN, { ...RUN, id: 2, id_str: '2', name: 'Pedal leve', sport_type: 'Ride', distance: 30500 }] })
    const serverDb = memoryDb()
    const user = seededUser({ email: 'strava@qa.dev', name: 'Atleta QA' })
    const handler = createHandler({
      verify: async () => ({ localId: user.uid, email: user.email }), entitlement: async () => ({ active: true }),
      getDb: async () => serverDb, limit: async () => ({ allowed: true }), fetchFn: strava.fetchFn,
    })

    const s = track(await openSession(browser, { baseUrl, scenarioSlug: slug, user }))
    const { page, ctx } = s
    await ctx.addInitScript(() => localStorage.setItem('qa_id_token', 'token-de-qa'))
    await ctx.route('**/api/billing/**', r => r.fulfill({ json: { active: true, reason: 'free-access', freeAccess: true } }))
    await ctx.route('**/api/garmin', r => r.fulfill({ json: { available: false, linked: false } }))
    await ctx.route('**/api/strava', async route => {
      let status = 200
      const res = { setHeader() {}, status(c) { status = c; return res }, json(b) { route.fulfill({ status, json: b }); return res } }
      await handler({ method: 'POST', headers: { origin: baseUrl }, body: route.request().postDataJSON() }, res)
    })
    // A tela de autorização: devolve a pessoa como o Strava faria.
    let answer = q => `code=codigo-bom&scope=read,activity:read&state=${q.get('state')}`
    await ctx.route('https://www.strava.com/oauth/authorize**', route => {
      const q = new URL(route.request().url()).searchParams
      route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?${answer(q)}` } })
    })
    const connect = async () => {
      await s.openProfile()
      await page.getByRole('button', { name: 'Conectar com o Strava' }).click()
      await page.waitForURL(u => u.origin === baseUrl)
      await page.waitForTimeout(2000)
    }

    await s.goto('/')
    const ok = answer
    answer = q => `error=access_denied&state=${q.get('state')}`
    await connect()
    check('cancelar no Strava não conecta e avisa', await page.getByText(/autorização foi cancelada/).isVisible() && serverDb.store.size === 0)

    answer = ok
    await connect()
    check('volta do Strava já conectado', await page.getByText(/Strava conectado/).isVisible())
    check('o código some da barra de endereço', !/code=|state=/.test(page.url()), page.url())

    await s.open('Treino')
    await page.getByText('Tiro no parque').waitFor()
    const text = await page.locator('main').innerText()
    check('mostra a atividade com distância, tempo e batimentos', /8,01 km/.test(text) && /152 bpm/.test(text) && /42/.test(text))
    check('credita o Garmin de origem', text.includes('Garmin Forerunner 265'))
    check('cada atividade abre no Strava', await page.getByRole('link', { name: 'Ver no Strava' }).first().getAttribute('href') === `https://www.strava.com/activities/${RUN.id_str}`)
    await s.shot('01-treino')

    const saved = JSON.stringify(await s.db()) + await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage)) + JSON.stringify([...serverDb.store])
    check('nenhuma atividade do Strava é gravada em lugar nenhum', !/Tiro no parque|Pedal leve/.test(saved))
    check('token não fica legível', !/acesso-\d|renova-\d/.test(saved))

    await s.openProfile()
    await page.getByRole('button', { name: 'Desconectar Strava' }).scrollIntoViewIfNeeded()
    await s.shot('02-perfil')
    await page.getByRole('button', { name: 'Desconectar Strava' }).click()
    await page.getByRole('button', { name: 'Conectar com o Strava' }).waitFor()
    check('desconectar revoga no Strava e apaga o token', strava.state.revoked.length === 1 && serverDb.store.size === 0)
    await s.open('Treino')
    check('e a lista some da página Treino', await page.getByText('Suas atividades no Strava').count() === 0)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(async () => {
      const { useStravaStore } = await import('/src/store/useStravaStore.ts')
      useStravaStore.setState({ linked: true, loadedAt: Date.now(), activities: [{ id: '1', name: 'Longão de domingo com nome bem comprido para testar', sport: 'Run', date: '2026-12-20', movingSec: 7200, distanceKm: 21.1, elevationM: 210, avgHr: 150, device: 'Garmin fēnix 8' }] })
    })
    await page.waitForTimeout(500)
    check('cabe na tela do celular', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await s.shot('03-celular')
  },
}
