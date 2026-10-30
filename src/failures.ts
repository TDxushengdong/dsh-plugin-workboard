/**
 * Failure reasons for a PR:
 *   - GitHub Actions jobs: failure annotations, then the tail of the job log;
 *   - Jenkins builds: failed pipeline stages (wfapi) and error lines from the console output.
 *     Credentials are only sent when the build URL is on the configured Jenkins origin;
 *   - other statuses and deployments: their description.
 * Results for finished failures are cached per commit, so logs are not downloaded again.
 */
import { errorText, extractErrorLines, fetchJson, fetchTextTail, log } from './util.js'
import type { FailureReason } from './shared.js'

export interface JenkinsAccess {
  state: 'configured' | 'missing-credentials' | 'missing-url'
  origin?: string
  auth?: string
}

export interface RawFailure {
  kind: 'actions' | 'jenkins' | 'status' | 'deployment'
  name: string
  url?: string
  description?: string
  jobId?: number
}

const MAX_FAILURES_PER_PR = 4
const CACHE_LIMIT = 300
const cache = new Map<string, FailureReason>()

function remember(key: string, value: FailureReason): FailureReason {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  cache.set(key, value)
  return value
}

/** Annotations that carry no information on their own. */
const GENERIC_ANNOTATION = /^(process completed with exit code \d+\.?|the job (was|has been) (cancelled|canceled).*|the operation was canceled\.?)$/i

async function actionsReason(repo: string, failure: RawFailure, token: string): Promise<FailureReason> {
  const headers = { authorization: `bearer ${token}`, accept: 'application/vnd.github+json' }
  const reason: FailureReason = { source: failure.name, url: failure.url, summary: failure.description || 'Job failed', lines: [] }
  try {
    const annotations = await fetchJson<Array<{ annotation_level?: string; message?: string; path?: string; start_line?: number }>>(
      `https://api.github.com/repos/${repo}/check-runs/${failure.jobId}/annotations?per_page=20`, { headers }, 20_000)
    const useful = annotations
      .filter((a) => a.annotation_level === 'failure' && a.message && !GENERIC_ANNOTATION.test(a.message.trim()))
      .map((a) => {
        const where = a.path && a.path !== '.github' ? `${a.path}${a.start_line ? `:${a.start_line}` : ''}: ` : ''
        return `${where}${a.message!.trim().split('\n')[0]}`.slice(0, 300)
      })
    if (useful.length) {
      reason.summary = useful[0]
      reason.lines = useful.slice(1, 6)
      // "... failed with exit code 1" says little: also read the job log below.
      if (!useful.every((message) => /exit code \d+/i.test(message))) return reason
    }
  } catch (error) {
    log(`Annotations for ${repo} job ${failure.jobId} unavailable: ${errorText(error)}`)
  }
  try {
    // Redirects to a signed blob URL; fetch drops the authorization header on the cross-origin hop.
    const text = await fetchTextTail(`https://api.github.com/repos/${repo}/actions/jobs/${failure.jobId}/logs`, { headers }, 120_000, 30_000)
    const lines = extractErrorLines(text, 8).filter((line) => line !== reason.summary)
    if (lines.length && reason.summary === (failure.description || 'Job failed')) {
      reason.summary = lines[lines.length - 1]
      reason.lines = lines.slice(0, -1)
    } else if (lines.length) {
      reason.lines = [...reason.lines, ...lines].slice(-8)
    }
  } catch (error) {
    reason.lines = [...reason.lines, `Job log unavailable: ${errorText(error)}`]
  }
  return reason
}

async function jenkinsReason(failure: RawFailure, jenkins: JenkinsAccess): Promise<FailureReason> {
  const reason: FailureReason = { source: failure.name, url: failure.url, summary: failure.description || 'Build failed', lines: [] }
  const build = failure.url?.replace(/\/display\/redirect\/?$/, '').replace(/\/+$/, '')
  if (!build) return reason
  let origin = ''
  try {
    origin = new URL(build).origin
  } catch {
    return reason
  }
  if (jenkins.state !== 'configured' || !jenkins.auth || origin !== jenkins.origin) {
    reason.needsAuth = true
    return reason
  }
  const headers = { authorization: `Basic ${jenkins.auth}` }
  try {
    const describe = await fetchJson<{ status?: string; stages?: Array<{ name?: string; status?: string }> }>(
      `${build}/wfapi/describe`, { headers }, 20_000)
    reason.stages = (describe.stages ?? [])
      .filter((s) => s.status === 'FAILED' || s.status === 'UNSTABLE' || s.status === 'ABORTED')
      .map((s) => s.name ?? 'stage')
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 401 || status === 403) {
      reason.needsAuth = true
      reason.lines = [`Jenkins rejected the credentials (HTTP ${status})`]
      return reason
    }
    // Freestyle jobs have no wfapi; continue with the console output.
  }
  try {
    const text = await fetchTextTail(`${build}/consoleText`, { headers }, 200_000, 30_000)
    const lines = extractErrorLines(text, 8)
    if (lines.length) reason.lines = lines
  } catch (error) {
    reason.lines = [`Console output unavailable: ${errorText(error)}`]
  }
  if (reason.stages?.length) reason.summary = `Failed at stage: ${reason.stages.join(', ')}`
  else if (reason.lines.length) reason.summary = reason.lines[reason.lines.length - 1]
  return reason
}

export async function analyzeFailures(
  repo: string,
  sha: string,
  failures: RawFailure[],
  githubToken: string,
  jenkins: JenkinsAccess,
): Promise<FailureReason[]> {
  const out: FailureReason[] = []
  for (const failure of failures.slice(0, MAX_FAILURES_PER_PR)) {
    const key = `${repo}@${sha}#${failure.kind}:${failure.name}:${failure.url ?? ''}:${jenkins.state}`
    const cached = cache.get(key)
    if (cached) {
      out.push(cached)
      continue
    }
    switch (failure.kind) {
      case 'actions':
        out.push(remember(key, await actionsReason(repo, failure, githubToken)))
        break
      case 'jenkins': {
        const reason = await jenkinsReason(failure, jenkins)
        // Do not cache auth problems: they resolve once credentials are configured.
        out.push(reason.needsAuth ? reason : remember(key, reason))
        break
      }
      default:
        out.push({ source: failure.name, url: failure.url, summary: failure.description || 'Failed', lines: [] })
    }
  }
  return out
}
