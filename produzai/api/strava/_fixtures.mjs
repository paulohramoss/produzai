// Strava de mentira, no formato documentado em developers.strava.com.

export function fakeStrava({ scope = 'activity:read', activities = [], state = {} } = {}) {
  Object.assign(state, { refresh: null, access: null, n: 0, revoked: [], fail: null, ttl: 21600, ...state })
  const calls = []
  const issue = () => {
    state.n++
    state.access = `acesso-${state.n}`; state.refresh = `renova-${state.n}`
    return { token_type: 'Bearer', access_token: state.access, refresh_token: state.refresh, expires_at: Math.floor(Date.now() / 1000) + state.ttl, expires_in: state.ttl }
  }
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url)
    calls.push(u.pathname)
    const json = (status, body) => new Response(JSON.stringify(body), { status })
    if (state.fail) return json(state.fail, { message: 'erro' })
    const form = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {}
    if (u.pathname === '/oauth/token') {
      if (form.client_secret !== 'segredo-de-teste') return json(401, {})
      if (form.grant_type === 'authorization_code') return form.code === 'codigo-bom' ? json(200, { ...issue(), scope, athlete: { id: 1, firstname: 'X' } }) : json(400, {})
      return form.refresh_token === state.refresh ? json(200, issue()) : json(400, {})
    }
    if (u.pathname === '/oauth/revoke') { state.revoked.push(form.token); state.access = state.refresh = null; return new Response(null, { status: 200 }) }
    if (u.pathname === '/api/v3/athlete/activities') return init.headers.Authorization === `Bearer ${state.access}` ? json(200, activities) : json(401, {})
    return json(404, {})
  }
  return { fetchFn, calls, state }
}

export const RUN = {
  id: 154504250376823, id_str: '154504250376823', name: 'Tiro no parque', type: 'Run', sport_type: 'TrailRun',
  start_date: '2026-12-26T09:00:00Z', start_date_local: '2026-12-26T06:00:00Z', distance: 8012.3, moving_time: 2520,
  elapsed_time: 2600, total_elevation_gain: 61.4, average_heartrate: 151.7, device_name: 'Garmin Forerunner 265',
}
