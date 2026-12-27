// Painel do atleta, sem relógio nenhum: só com os treinos registrados no app.

import { openSession, seededUser } from '../lib/app.mjs'
import { todayIso, isoDaysAgo } from '../lib/dates.mjs'

export default {
  name: 'Painel do atleta',

  async run({ browser, baseUrl, slug, track, check }) {
    const w = (id, type, day, time, dist = 0, extra = {}) => ({ id, type, name: `${type} ${id}`, rawDate: day, date: 'x', dist, pace: '', time, cal: 0, hr: 0, elev: 0, source: 'manual', ...extra })
    const bench = { exercises: [{ name: 'Supino reto', sets: Array.from({ length: 5 }, () => ({ reps: 10, weightKg: 60 })) }] }
    const items = [
      w('a', 'Academia', todayIso(), '1h00', 0, bench),
      w('b', 'Corrida', isoDaysAgo(2), '45min', 8.5),
      w('c', 'Corrida', isoDaysAgo(2), '30min', 5),
      w('d', 'Ciclismo', isoDaysAgo(60), '2h00', 40),
      w('e', 'Corrida', isoDaysAgo(200), '1h30', 15),
    ]
    const start = async (list, viewport) => {
      const user = seededUser({ email: 'painel@qa.dev', name: 'Atleta QA' })
      user.db[`users/${user.uid}/data/workouts`] = { items: list }
      const s = track(await openSession(browser, { baseUrl, scenarioSlug: slug, user, viewport }))
      await s.ctx.addInitScript(() => localStorage.setItem('qa_id_token', 'token-de-qa'))
      await s.ctx.route('**/api/billing/**', r => r.fulfill({ json: { active: true, reason: 'free-access', freeAccess: true } }))
      await s.ctx.route(/\/api\/(garmin|strava)$/, r => r.fulfill({ json: { available: false, linked: false } }))
      await s.goto('/')
      return s
    }

    const s = await start(items)
    const { page } = s
    await s.open('Painel do atleta')
    await page.getByText('Constância', { exact: true }).waitFor()
    await page.waitForTimeout(500)
    const main = () => page.locator('main').innerText()

    let text = await main()
    check('12 semanas: 4 treinos em 3 dias', /Treinos\s+4\s+Dias ativos\s+3/.test(text))
    check('soma tempo, distância e peso', /Tempo\s+4h15/.test(text) && /Distância\s+53,5 km/.test(text) && /Peso total\s+3 t/.test(text))
    check('corrida soma as duas sessões', /Corrida\s+2 treinos · 1h15 · 13,5 km/.test(text))
    check('mapa do corpo pinta o peito treinado hoje', await page.locator('svg title', { hasText: /^Peito: [1-9]\d*%$/ }).count() === 2)
    await s.shot('01-painel')

    await page.getByRole('button', { name: '4 semanas', exact: true }).click()
    check('4 semanas deixa o pedal de fora', /Treinos\s+3\s/.test(await main()) && !/Ciclismo/.test(await main()))
    await page.getByRole('button', { name: '1 ano' }).click()
    check('1 ano traz a corrida antiga', /Treinos\s+5\s/.test(await main()))

    const day = isoDaysAgo(2)
    if (day.slice(0, 4) !== todayIso().slice(0, 4)) await page.getByRole('button', { name: 'Ano anterior' }).click()
    await page.locator(`[data-day="${day}"]`).click()
    check('tocar num dia mostra o que foi feito', /2 treinos, 1h15/.test(await main()))

    // Bissexto e alinhamento: o calendário não pode escorregar um dia.
    const grid = await page.evaluate(async () => {
      const { yearGrid } = await import('/src/lib/athletePanel.ts')
      return [2024, 2026, 2028].map(y => {
        const g = yearGrid([], y)
        const ok = g.every(week => week.length === 7 && week.every((c, i) => !c || (new Date(`${c.date}T12:00`).getDay() + 6) % 7 === i))
        return `${y}:${g.flat().filter(Boolean).length}:${ok}`
      }).join(' ')
    })
    check('ano tem todos os dias, cada um na sua linha', grid === '2024:366:true 2026:365:true 2028:366:true', grid)

    const empty = await start([])
    await empty.open('Painel do atleta')
    await empty.page.getByText('Constância', { exact: true }).waitFor()
    const none = await empty.page.locator('main').innerText()
    check('conta nova explica o vazio em vez de quebrar', /Nenhum treino neste período/.test(none) && /0 dias ativos/.test(none))

    const m = await start(items, { width: 390, height: 844 })
    await m.page.getByRole('button', { name: 'Mais páginas' }).click()
    await m.page.getByRole('button', { name: 'Mais', exact: true }).click()
    await m.page.getByText('Painel do atleta').last().click()
    await m.page.getByText('Constância', { exact: true }).waitFor()
    await m.page.waitForTimeout(500)
    check('cabe na tela do celular', await m.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    check('o dia de hoje aparece sem rolar de lado', await m.page.locator(`[data-day="${todayIso()}"]`).evaluate(el => {
      const box = el.parentElement.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect()
      return r.left >= box.left && r.right <= box.right + 1
    }))
    await m.shot('02-celular')
  },
}
