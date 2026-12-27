// Vínculo com o Garmin, da tela ao banco.
//
// Diferente dos outros cenários, aqui o /api/garmin de VERDADE responde: a rota
// é interceptada e entregue ao handler do servidor. De mentira são só o login, o
// banco do servidor e a própria Garmin.

import { openSession, seededUser } from '../lib/app.mjs'
import { todayIso, isoDaysAgo } from '../lib/dates.mjs'
import { createHandler } from '../../api/garmin/index.js'
import { GOOD_KEY, fakeGarmin, memoryDb } from '../../api/garmin/_fixtures.mjs'

export default {
  name: 'Vincular o Garmin e ver o painel do corpo',

  async run({ browser, baseUrl, slug, track, check }) {
    process.env.INTEGRATIONS_ENC_KEY = 'ab'.repeat(32)
    process.env.GARMIN_PERSONAL_EMAILS = 'garmin@qa.dev'

    const run = (id, name, day, min, extra = {}) => ({
      activityId: id, activityName: name, startTimeLocal: `${day} 06:10:00`, activityType: { typeKey: 'running' },
      distance: 10040, duration: min * 60, calories: 640, averageHR: 149, elevationGain: 80, aerobicTrainingEffect: 3.4, ...extra,
    })
    const garmin = fakeGarmin({
      today: todayIso(),
      activities: [run(1, 'Rodagem do relógio', isoDaysAgo(1), 52), run(2, 'Longão do relógio', isoDaysAgo(3), 90)],
    })
    const serverDb = memoryDb()

    const start = async (email, viewport) => {
      const user = seededUser({ email, name: 'Atleta QA', profile: { weightKg: 70 } })
      user.db[`users/${user.uid}/data/workouts`] = {
        items: [
          { id: 'm1', type: 'Corrida', name: 'Longão que anotei', rawDate: isoDaysAgo(3), date: 'x', dist: 15, pace: "6'00\"", time: '1h30', cal: 900, hr: 0, elev: 0, effort: 4, source: 'manual', notes: 'calor' },
          { id: 'm2', type: 'Academia', name: 'Pernas', rawDate: todayIso(), date: 'x', dist: 0, pace: '', time: '1h00', cal: 300, hr: 0, elev: 0, effort: 4, source: 'manual',
            exercises: [{ name: 'Agachamento', sets: Array.from({ length: 5 }, () => ({ reps: 8, weightKg: 80 })) }] },
        ],
      }
      const handler = createHandler({
        verify: async () => ({ localId: user.uid, email }), entitlement: async () => ({ active: true }),
        getDb: async () => serverDb, limit: async () => ({ allowed: true }), fetchFn: garmin.fetchFn,
      })
      const s = track(await openSession(browser, { baseUrl, scenarioSlug: slug, user, viewport }))
      await s.ctx.addInitScript(() => localStorage.setItem('qa_id_token', 'token-de-qa'))
      await s.ctx.route('**/api/billing/**', r => r.fulfill({ json: { active: true, reason: 'free-access', freeAccess: true } }))
      await s.ctx.route('**/api/garmin', async route => {
        let status = 200
        const res = { setHeader() {}, status(c) { status = c; return res }, json(b) { route.fulfill({ status, json: b }); return res } }
        await handler({ method: 'POST', body: route.request().postDataJSON() }, res)
      })
      await s.goto('/')
      return { s, user }
    }

    // ── Conta fora da lista ──────────────────────────────────────────────────
    const other = await start('assinante@qa.dev')
    await other.s.openProfile()
    check('assinante comum não vê a opção do Garmin', await other.s.page.getByText('Relógio Garmin').count() === 0)

    // ── Vincular ─────────────────────────────────────────────────────────────
    const { s, user } = await start('garmin@qa.dev')
    const { page } = s
    const workouts = async () => (await s.db())[`users/${user.uid}/data/workouts`].items
    await s.openProfile()
    await page.getByLabel('Chave da Garmin').fill('GCDC_errada-errada-errada-errada')
    await page.getByRole('button', { name: 'Vincular Garmin' }).click()
    await page.getByRole('alert').waitFor()
    check('chave recusada explica o motivo', /recusou a chave/.test(await page.getByRole('alert').innerText()))
    check('chave recusada não fica guardada', serverDb.store.size === 0)
    await s.shot('01-chave-recusada')

    await page.getByLabel('Chave da Garmin').fill(GOOD_KEY)
    await page.getByRole('button', { name: 'Vincular Garmin' }).click()
    await page.getByText('Garmin vinculado').waitFor()
    await page.getByRole('button', { name: 'Sincronizar agora' }).waitFor()
    await page.waitForTimeout(800)
    await page.getByText('Relógio Garmin').scrollIntoViewIfNeeded()
    await s.shot('02-vinculado')

    let list = await workouts()
    check('treino novo do relógio entra na lista', list.some(w => w.name === 'Rodagem do relógio' && w.source === 'garmin' && w.hr === 149))
    const mine = list.find(w => w.id === 'm1')
    check('treino que eu já tinha anotado não duplica', list.length === 3, `${list.length} treinos`)
    check('e é completado sem perder o que escrevi', mine?.hr === 149 && mine?.dist === 15 && mine?.notes === 'calor')

    const clientDump = JSON.stringify(await s.db()) + await page.evaluate(() => JSON.stringify(localStorage))
    check('a chave não fica no navegador', !clientDump.includes(GOOD_KEY))
    check('nem legível no servidor', !JSON.stringify([...serverDb.store.values()]).includes(GOOD_KEY))

    // ── Painel ───────────────────────────────────────────────────────────────
    await page.getByRole('button', { name: 'Ver painel do atleta' }).click()
    await page.getByText('Energia (Body Battery)').waitFor()
    await page.waitForTimeout(600)
    const body = await page.locator('main').innerText()
    for (const [what, re] of [['energia', /\b71\b/], ['sono', /7h30/], ['HRV', /63 ms/], ['FC de repouso', /52 bpm/], ['estresse', /28\/100/], ['passos', /9\.120/], ['VO₂', /51,3/]]) {
      check(`painel mostra ${what}`, re.test(body))
    }
    check('fadiga muscular vem dos meus treinos', /Quadríceps\s+\d+%/.test(body) && /Peito\s+0%/.test(body))
    await s.shot('03-painel')

    // ── Check-in ─────────────────────────────────────────────────────────────
    await s.open('Hoje')
    await page.getByText('Como você acordou?').click()
    check('check-in da manhã já vem com o que o relógio mediu',
      await page.getByText(/preenchidos pelo Garmin/).isVisible() && await page.getByPlaceholder('bpm ao acordar').inputValue() === '52')
    await s.shot('04-checkin')

    // ── Apagar e sincronizar de novo ─────────────────────────────────────────
    await page.evaluate(async () => {
      const { useWorkoutStore } = await import('/src/store/useWorkoutStore.ts')
      useWorkoutStore.getState().remove('garmin-1')
    })
    await page.waitForTimeout(400)
    await s.openProfile()
    await page.getByRole('button', { name: 'Sincronizar agora' }).click()
    await page.waitForTimeout(1200)
    list = await workouts()
    check('treino apagado não volta na próxima sincronização', list.length === 2 && !list.some(w => w.garminId === '1'))

    // ── Chave expirada ───────────────────────────────────────────────────────
    garmin.state.keyOk = false
    await page.getByRole('button', { name: 'Sincronizar agora' }).click()
    await page.getByText('A chave não vale mais').waitFor()
    check('chave expirada pede outra', await page.getByLabel('Chave da Garmin').isVisible())
    await s.shot('05-chave-expirada')

    // ── Desvincular ──────────────────────────────────────────────────────────
    await page.getByRole('button', { name: 'Desvincular' }).click()
    await page.getByRole('button', { name: /Confirmar: apagar/ }).click()
    await page.getByRole('button', { name: 'Vincular Garmin' }).waitFor()
    check('desvincular apaga chave e métricas do servidor', serverDb.store.size === 0)
    check('e mantém os treinos', (await workouts()).length === 2)

    // ── Celular ──────────────────────────────────────────────────────────────
    garmin.state.keyOk = true
    const mobile = await start('garmin@qa.dev', { width: 390, height: 844 })
    // No celular o primeiro botão de perfil é o da barra lateral, fora da tela.
    await mobile.s.page.getByRole('button', { name: 'Ir para perfil' }).last().click()
    await mobile.s.page.getByLabel('Chave da Garmin').fill(GOOD_KEY)
    await mobile.s.page.getByRole('button', { name: 'Vincular Garmin' }).click()
    await mobile.s.page.getByRole('button', { name: 'Ver painel do atleta' }).click()
    await mobile.s.page.getByText('Fadiga muscular').waitFor()
    await mobile.s.page.waitForTimeout(600)
    check('painel cabe na tela do celular', await mobile.s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await mobile.s.shot('06-celular')
  },
}
