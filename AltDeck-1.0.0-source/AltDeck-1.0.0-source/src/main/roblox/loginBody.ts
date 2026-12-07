export interface LoginBody {
  username: string
  password: string
}

/**
 * Roblox's web sign-in submits either JSON (`cvalue` / `password`) or a
 * form-encoded body (`username` / `password`). Both shapes are supported here.
 * This function is deliberately pure so it can be tested without Electron.
 */
export function parseLoginBody(body: string): LoginBody {
  let username = ''
  let password = ''

  try {
    const json = JSON.parse(body) as Record<string, unknown>
    username = String(json.cvalue ?? json.username ?? '')
    password = String(json.password ?? '')
  } catch {
    const params = new URLSearchParams(body)
    username = params.get('cvalue') ?? params.get('username') ?? ''
    password = params.get('password') ?? ''
  }

  return { username: username.slice(0, 80), password }
}
