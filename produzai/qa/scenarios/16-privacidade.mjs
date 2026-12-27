// A política precisa abrir sem login: Garmin e Strava conferem o endereço.

import { openSession } from '../lib/app.mjs'

export default {
  name: 'Política de privacidade pública',

  async run({ browser, baseUrl, slug, track, check }) {
    const s = track(await openSession(browser, { baseUrl, scenarioSlug: slug, viewport: { width: 390, height: 844 } }))
    await s.page.goto(`${baseUrl}/privacidade`)
    await s.page.getByRole('heading', { name: 'Política de Privacidade' }).waitFor()
    const text = await s.page.locator('main').innerText()
    check('abre sem login, com quem trata os dados', /Garmin/.test(text) && /Vercel/.test(text) && /Anthropic/.test(text))
    check('cabe na tela do celular', await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await s.shot('01-politica')
  },
}
