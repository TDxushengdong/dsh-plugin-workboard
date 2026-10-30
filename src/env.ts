/**
 * Credential discovery from the environment.
 *
 * Desktop apps launched from the Dock do not inherit variables exported in shell rc files, so the
 * relevant variables are also read from an interactive login shell (cached for 10 minutes).
 * Only names matching ENV_PATTERN are kept.
 */
import { execFile } from 'node:child_process'

const ENV_PATTERN = /^(ATLASSIAN_|JIRA_|KCI_|JENKINS_)[A-Z0-9_]*$/
const SHELL_ENV_TTL_MS = 10 * 60_000
let shellEnvCache: { at: number; env: Record<string, string> } | null = null

export function loginShellEnv(): Promise<Record<string, string>> {
  if (shellEnvCache && Date.now() - shellEnvCache.at < SHELL_ENV_TTL_MS) return Promise.resolve(shellEnvCache.env)
  const shell = process.env.SHELL || '/bin/zsh'
  const marker = '__WORKBOARD_ENV__'
  return new Promise((resolve) => {
    execFile(shell, ['-lic', `printf '%s\\n' ${marker}; env; printf '%s\\n' ${marker}`],
      { timeout: 8_000, maxBuffer: 1024 * 1024, env: { ...process.env, TERM: 'dumb' } },
      (_error, stdout) => {
        const env: Record<string, string> = {}
        const text = String(stdout ?? '')
        const start = text.indexOf(marker)
        const end = text.lastIndexOf(marker)
        if (start !== -1 && end > start) {
          for (const line of text.slice(start + marker.length, end).split('\n')) {
            const eq = line.indexOf('=')
            if (eq <= 0) continue
            const key = line.slice(0, eq)
            if (ENV_PATTERN.test(key)) env[key] = line.slice(eq + 1)
          }
        }
        shellEnvCache = { at: Date.now(), env }
        resolve(env)
      })
  })
}

/** Process env first, then the login shell env (only read when needed). */
export async function lookupEnv(names: string[]): Promise<{ value: string; source: string } | null> {
  for (const name of names) {
    const value = process.env[name]?.trim()
    if (value) return { value, source: 'environment' }
  }
  const shell = await loginShellEnv()
  for (const name of names) {
    const value = shell[name]?.trim()
    if (value) return { value, source: 'login shell environment' }
  }
  return null
}
