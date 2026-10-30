/**
 * @dsh-external/dsh-plugin-workboard — host half (data fetching, scheduled refresh, same-origin HTTP API).
 *
 *   - Jira Cloud: POST /rest/api/3/search/jql (Basic auth: email + API token).
 *   - GitHub: GraphQL search (token precedence: settings token -> GITHUB_TOKEN/GH_TOKEN -> `gh auth token`).
 *
 * When a source fails, the previous data is kept and the error is reported, so the board stays usable.
 */
import { execFile } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import {
  DATA_API_PATH,
  PLUGIN_ID,
  REFRESH_API_PATH,
  SETTINGS_API_PATH,
  effectiveGithubQuery,
  extractJiraKeys,
  splitList,
  normalizeSettings,
  type CheckItem,
  type CheckState,
  type CiState,
  type DataPayload,
  type JiraIssue,
  type PublicSettings,
  type PullRequest,
  type SettingsUpdate,
  type StatusCategory,
  type WorkboardSettings,
  type WorkboardSnapshot,
} from './shared.js'

export const name = PLUGIN_ID
export const inject = ['webServer']

interface StoredSettings extends WorkboardSettings {
  jiraToken?: string
  githubToken?: string
}

const USER_AGENT = 'dsh-plugin-workboard (DSH plugin)'

/* ─────────────────────────── Utilities ─────────────────────────── */

let logger: ((line: string) => void) | null = null
function log(message: string): void {
  logger?.(message)
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.name === 'AbortError' ? 'Request timed out' : error.message
  return String(error).slice(0, 300)
}

async function fetchJson<T>(url: string, init: RequestInit, timeoutMs = 30_000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) },
      signal: controller.signal,
    })
    const text = await response.text()
    if (!response.ok) {
      let detail = text.slice(0, 300)
      try {
        const body = JSON.parse(text) as { errorMessages?: string[]; message?: string; errors?: unknown }
        detail = body.errorMessages?.join('; ') || body.message || JSON.stringify(body.errors ?? body).slice(0, 300)
      } catch {
        /* non-JSON error body */
      }
      const error = new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`) as Error & { status?: number }
      error.status = response.status
      throw error
    }
    return JSON.parse(text) as T
  } finally {
    clearTimeout(timer)
  }
}

/* ─────────────────────────── Jira ─────────────────────────── */

interface JiraSearchResponse {
  issues?: Array<{
    key: string
    fields: {
      summary?: string
      updated?: string
      status?: { name?: string; statusCategory?: { key?: string } }
      issuetype?: { name?: string; iconUrl?: string }
      priority?: { name?: string; iconUrl?: string }
      project?: { key?: string; name?: string }
      [field: string]: unknown
    }
  }>
  total?: number
}

const JIRA_FIELDS = ['summary', 'status', 'issuetype', 'priority', 'project', 'updated']

/** The sprint custom field id differs per site: discover it once per site and cache it. */
const sprintFieldCache = new Map<string, string | null>()

async function sprintFieldId(base: string, headers: Record<string, string>): Promise<string | null> {
  if (sprintFieldCache.has(base)) return sprintFieldCache.get(base) ?? null
  try {
    const fields = await fetchJson<Array<{ id: string; name?: string; schema?: { custom?: string } }>>(
      `${base}/rest/api/3/field`, { method: 'GET', headers }, 20_000)
    const field = fields.find((f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint') ??
      fields.find((f) => f.name?.toLowerCase() === 'sprint')
    sprintFieldCache.set(base, field?.id ?? null)
    return field?.id ?? null
  } catch (error) {
    log(`Sprint field discovery failed: ${errorText(error)}`)
    return null
  }
}

const CANCELED_STATUS = /^(cancel+ed|won'?t do|rejected)$/i

async function fetchJira(
  creds: JiraCreds,
  jql: string,
  hiddenTypes: string[],
): Promise<{ items: JiraIssue[]; total?: number; activeSprints: string[]; hidden: number }> {
  const base = creds.baseUrl
  const auth = Buffer.from(`${creds.email}:${creds.token}`).toString('base64')
  const headers = { authorization: `Basic ${auth}`, 'content-type': 'application/json' }
  // With bad credentials Jira treats the request as anonymous and returns 200 with no issues,
  // so verify the identity explicitly first.
  try {
    await fetchJson<{ accountId?: string }>(`${base}/rest/api/3/myself`, { method: 'GET', headers }, 20_000)
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 401 || status === 403) throw new Error(`Jira authentication failed (HTTP ${status}): check the email and API token`)
    throw error
  }
  const sprintField = await sprintFieldId(base, headers)
  const fields = sprintField ? [...JIRA_FIELDS, sprintField] : JIRA_FIELDS
  let data: JiraSearchResponse
  try {
    // Enhanced search endpoint (the legacy /rest/api/3/search is being retired on Cloud).
    data = await fetchJson<JiraSearchResponse>(`${base}/rest/api/3/search/jql`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jql, maxResults: 100, fields }),
    })
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status !== 404 && status !== 405) throw error
    const query = new URLSearchParams({ jql, maxResults: '100', fields: fields.join(',') })
    data = await fetchJson<JiraSearchResponse>(`${base}/rest/api/3/search?${query}`, { method: 'GET', headers })
  }
  const hiddenTypeSet = new Set(hiddenTypes.map((t) => t.toLowerCase()))
  const activeSprints = new Set<string>()
  let hidden = 0
  const items: JiraIssue[] = []
  for (const issue of data.issues ?? []) {
    const f = issue.fields ?? {}
    if (hiddenTypeSet.has((f.issuetype?.name ?? '').toLowerCase()) || CANCELED_STATUS.test(f.status?.name ?? '')) {
      hidden += 1
      continue
    }
    const cat = f.status?.statusCategory?.key
    const statusCategory: StatusCategory = cat === 'done' ? 'done' : cat === 'indeterminate' ? 'indeterminate' : 'new'
    const rawSprints = sprintField ? f[sprintField] : null
    const sprints = Array.isArray(rawSprints) ? (rawSprints as Array<{ name?: string; state?: string }>) : []
    const sprint = sprints.find((s) => s?.state === 'active')
    if (sprint?.name) activeSprints.add(sprint.name)
    items.push({
      key: issue.key,
      url: `${base}/browse/${issue.key}`,
      summary: f.summary ?? '',
      status: f.status?.name ?? 'Unknown',
      statusCategory,
      issueType: f.issuetype?.name ?? '',
      issueTypeIcon: f.issuetype?.iconUrl,
      priority: f.priority?.name,
      priorityIcon: f.priority?.iconUrl,
      project: f.project?.key ?? issue.key.split('-')[0],
      sprint: sprint?.name,
      updated: f.updated ?? '',
    })
  }
  return { items, total: data.total, activeSprints: [...activeSprints], hidden }
}

/* ─────────────────────────── GitHub ─────────────────────────── */

const GH_CANDIDATES = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']
let ghTokenCache: string | null = null

function ghAuthToken(): Promise<string | null> {
  return new Promise((resolve) => {
    const tryAt = (index: number): void => {
      if (index >= GH_CANDIDATES.length) {
        resolve(null)
        return
      }
      execFile(GH_CANDIDATES[index], ['auth', 'token', '--hostname', 'github.com'], { timeout: 10_000 }, (error, stdout) => {
        const token = String(stdout ?? '').trim()
        if (!error && token) resolve(token)
        else tryAt(index + 1)
      })
    }
    tryAt(0)
  })
}

async function resolveGithubToken(settings: StoredSettings, fresh = false): Promise<{ token: string; source: string } | null> {
  if (settings.githubToken) return { token: settings.githubToken, source: 'settings token' }
  const env = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (env) return { token: env, source: 'environment variable' }
  if (fresh || !ghTokenCache) ghTokenCache = await ghAuthToken()
  return ghTokenCache ? { token: ghTokenCache, source: 'gh CLI login' } : null
}

/* ─────────────────────────── Jira credential discovery ─────────────────────────── */

interface JiraCreds {
  baseUrl: string
  email: string
  token: string
  source: string
}

const ENV_PATTERN = /^(ATLASSIAN_|JIRA_)[A-Z0-9_]*$/
const SHELL_ENV_TTL_MS = 10 * 60_000
let shellEnvCache: { at: number; env: Record<string, string> } | null = null

/**
 * Desktop apps launched from the Dock do not inherit variables exported in shell rc files,
 * so read the ATLASSIAN_* / JIRA_* variables from an interactive login shell (cached).
 */
function loginShellEnv(): Promise<Record<string, string>> {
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

function envCreds(env: Record<string, string | undefined>): Partial<JiraCreds> {
  const site = env.ATLASSIAN_SITE_NAME?.trim()
  const url = env.JIRA_URL?.trim() || env.ATLASSIAN_BASE_URL?.trim() || (site ? (/^https?:\/\//.test(site) ? site : `https://${site}.atlassian.net`) : '')
  return {
    baseUrl: url.replace(/\/+$/, ''),
    email: env.ATLASSIAN_USER_EMAIL?.trim() || env.JIRA_USERNAME?.trim() || env.JIRA_EMAIL?.trim() || '',
    token: env.ATLASSIAN_API_TOKEN?.trim() || env.JIRA_API_TOKEN?.trim() || '',
  }
}

/** Settings fields win; empty fields fall back to process env, then to the login shell env. */
async function resolveJira(settings: StoredSettings): Promise<JiraCreds | null> {
  const fromSettings = { baseUrl: settings.jiraBaseUrl, email: settings.jiraEmail, token: settings.jiraToken ?? '' }
  if (fromSettings.baseUrl && fromSettings.email && fromSettings.token) return { ...fromSettings, source: 'settings' }
  const processEnv = envCreds(process.env)
  const needShell = !(fromSettings.baseUrl || processEnv.baseUrl) || !(fromSettings.email || processEnv.email) || !(fromSettings.token || processEnv.token)
  const shellEnv = needShell ? envCreds(await loginShellEnv()) : {}
  const pick = (key: keyof Omit<JiraCreds, 'source'>): [string, string] => {
    if (fromSettings[key]) return [fromSettings[key], 'settings']
    if (processEnv[key]) return [processEnv[key]!, 'environment']
    if (shellEnv[key]) return [shellEnv[key]!, 'login shell environment']
    return ['', '']
  }
  const [baseUrl, s1] = pick('baseUrl')
  const [email, s2] = pick('email')
  const [token, s3] = pick('token')
  if (!baseUrl || !email || !token) return null
  const sources = [...new Set([s1, s2, s3])]
  return { baseUrl, email, token, source: sources.join(' + ') }
}

const PR_QUERY = `
query Workboard($q: String!) {
  viewer { login }
  search(query: $q, type: ISSUE, first: 40) {
    issueCount
    nodes {
      ... on PullRequest {
        id number title url isDraft createdAt updatedAt headRefName
        reviewDecision mergeable mergeStateStatus additions deletions
        repository { nameWithOwner }
        comments { totalCount }
        reviews(states: APPROVED) { totalCount }
        commits(last: 1) {
          nodes { commit { statusCheckRollup {
            state
            contexts(first: 80) {
              nodes {
                __typename
                ... on CheckRun { name status conclusion detailsUrl checkSuite { workflowRun { workflow { name } } } }
                ... on StatusContext { context state targetUrl }
              }
            }
          } } }
        }
      }
    }
  }
}`

interface GqlContext {
  __typename: 'CheckRun' | 'StatusContext'
  name?: string
  status?: string
  conclusion?: string | null
  detailsUrl?: string
  checkSuite?: { workflowRun?: { workflow?: { name?: string } } | null } | null
  context?: string
  state?: string
  targetUrl?: string
}

interface GqlPr {
  id?: string
  number: number
  title: string
  url: string
  isDraft: boolean
  createdAt: string
  updatedAt: string
  headRefName: string
  reviewDecision: string | null
  mergeable: string
  mergeStateStatus?: string
  additions: number
  deletions: number
  repository: { nameWithOwner: string }
  comments: { totalCount: number }
  reviews: { totalCount: number }
  commits: { nodes: Array<{ commit: { statusCheckRollup: { state: string; contexts: { nodes: GqlContext[] } } | null } }> }
}

interface GqlResponse {
  data?: { viewer: { login: string }; search: { issueCount: number; nodes: Array<GqlPr | Record<string, never>> } }
  errors?: Array<{ message: string; type?: string }>
}

function checkState(ctx: GqlContext): CheckState {
  if (ctx.__typename === 'StatusContext') {
    switch (ctx.state) {
      case 'SUCCESS': return 'success'
      case 'FAILURE': return 'failure'
      case 'ERROR': return 'error'
      default: return 'pending'
    }
  }
  if (ctx.status !== 'COMPLETED') return 'pending'
  switch (ctx.conclusion) {
    case 'SUCCESS': return 'success'
    case 'FAILURE':
    case 'TIMED_OUT':
    case 'STARTUP_FAILURE':
    case 'ACTION_REQUIRED': return 'failure'
    case 'CANCELLED': return 'error'
    case 'SKIPPED': return 'skipped'
    default: return 'neutral'
  }
}

function rollupState(state: string | undefined): CiState {
  switch (state) {
    case 'SUCCESS': return 'success'
    case 'FAILURE':
    case 'ERROR': return 'failure'
    case 'PENDING':
    case 'EXPECTED': return 'pending'
    default: return 'none'
  }
}

const CHECK_ORDER: Record<CheckState, number> = { failure: 0, error: 1, pending: 2, success: 3, neutral: 4, skipped: 5 }

async function fetchGithub(settings: StoredSettings): Promise<{ items: PullRequest[]; total: number; login: string; tokenSource: string }> {
  let auth = await resolveGithubToken(settings)
  if (!auth) throw new Error('No GitHub token found: run `gh auth login` or set a Personal Access Token in settings')
  const run = (token: string): Promise<GqlResponse> =>
    fetchJson<GqlResponse>('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: PR_QUERY, variables: { q: effectiveGithubQuery(settings.githubQuery, settings.prActiveDays) } }),
    }, 45_000)
  let response: GqlResponse | undefined
  for (let attempt = 0; response === undefined; attempt += 1) {
    try {
      response = await run(auth.token)
    } catch (error) {
      const status = (error as { status?: number }).status ?? 0
      if (status === 401 && auth.source === 'gh CLI login' && attempt === 0) {
        // The gh token may have been rotated: read it again and retry once.
        auth = (await resolveGithubToken(settings, true)) ?? auth
        continue
      }
      // GraphQL occasionally returns 502/503/504 for heavy queries: retry twice with backoff.
      if (status >= 500 && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)))
        continue
      }
      if (status >= 500) throw new Error(`GitHub is temporarily unavailable (HTTP ${status}); will retry automatically`)
      throw error
    }
  }
  if (!response.data) throw new Error(response.errors?.map((e) => e.message).join('; ') || 'GitHub GraphQL returned no data')
  if (response.errors?.length) log(`GitHub GraphQL partial errors: ${response.errors.map((e) => e.message).join('; ')}`)

  const items: PullRequest[] = []
  for (const node of response.data.search.nodes) {
    if (!node || !('number' in node)) continue
    const pr = node as GqlPr
    const rollup = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup ?? null
    const checks: CheckItem[] = (rollup?.contexts?.nodes ?? []).map((ctx) => {
      const workflow = ctx.checkSuite?.workflowRun?.workflow?.name
      const base = ctx.__typename === 'StatusContext' ? ctx.context ?? 'status' : ctx.name ?? 'check'
      return {
        name: workflow && workflow !== base ? `${workflow} / ${base}` : base,
        state: checkState(ctx),
        url: ctx.__typename === 'StatusContext' ? ctx.targetUrl ?? undefined : ctx.detailsUrl ?? undefined,
      }
    })
    checks.sort((a, b) => CHECK_ORDER[a.state] - CHECK_ORDER[b.state] || a.name.localeCompare(b.name))
    items.push({
      id: pr.id ?? `${pr.repository.nameWithOwner}#${pr.number}`,
      number: pr.number,
      title: pr.title,
      url: pr.url,
      repo: pr.repository.nameWithOwner,
      branch: pr.headRefName,
      isDraft: pr.isDraft,
      reviewDecision: pr.reviewDecision,
      mergeable: pr.mergeable,
      mergeStateStatus: pr.mergeStateStatus,
      ciState: rollupState(rollup?.state),
      checks,
      approvals: pr.reviews?.totalCount ?? 0,
      comments: pr.comments?.totalCount ?? 0,
      additions: pr.additions,
      deletions: pr.deletions,
      createdAt: pr.createdAt,
      updatedAt: pr.updatedAt,
      jiraKeys: extractJiraKeys(pr.title, pr.headRefName),
    })
  }
  return { items, total: response.data.search.issueCount, login: response.data.viewer.login, tokenSource: auth.source }
}

/* ─────────────────────────── Plugin ─────────────────────────── */

export function apply(ctx: Context): void {
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const pluginDir = join(dshHome, 'plugins', 'dsh-plugin-workboard')
  const dataFile = join(pluginDir, 'data.json')
  const settingsFile = join(pluginDir, 'settings.json')
  const logFile = join(dshHome, 'super-injector', 'dsh-plugin-workboard.log')

  logger = (line: string): void => {
    try {
      mkdirSync(dirname(logFile), { recursive: true })
      appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`)
    } catch {
      /* logging failures must not break the main flow */
    }
    ctx.logger?.info?.(`[${PLUGIN_ID}] ${line}`)
  }

  const readSettings = (): StoredSettings => {
    try {
      const raw = JSON.parse(readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
      return {
        ...normalizeSettings(raw),
        jiraToken: typeof raw.jiraToken === 'string' && raw.jiraToken ? raw.jiraToken : undefined,
        githubToken: typeof raw.githubToken === 'string' && raw.githubToken ? raw.githubToken : undefined,
      }
    } catch {
      return normalizeSettings({})
    }
  }

  const writeSettings = (value: StoredSettings): void => {
    mkdirSync(pluginDir, { recursive: true })
    const tmp = `${settingsFile}.tmp`
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, settingsFile)
    try {
      chmodSync(settingsFile, 0o600)
    } catch {
      /* ignore */
    }
  }

  const readSnapshot = (): WorkboardSnapshot | null => {
    try {
      const parsed = JSON.parse(readFileSync(dataFile, 'utf8')) as WorkboardSnapshot
      return parsed?.version === 1 && parsed.jira && parsed.github ? parsed : null
    } catch {
      return null
    }
  }

  const writeSnapshot = (value: WorkboardSnapshot): void => {
    try {
      mkdirSync(pluginDir, { recursive: true })
      const tmp = `${dataFile}.tmp`
      writeFileSync(tmp, JSON.stringify(value), 'utf8')
      renameSync(tmp, dataFile)
    } catch (error) {
      log(`Failed to write snapshot: ${errorText(error)}`)
    }
  }

  let settings = readSettings()
  let snapshot = readSnapshot()
  let refreshing: Promise<void> | null = null

  const publicSettings = (): PublicSettings => {
    const { jiraToken, githubToken, ...rest } = settings
    return { ...rest, hasJiraToken: Boolean(jiraToken), hasGithubToken: Boolean(githubToken) }
  }

  const refresh = (): Promise<void> => {
    if (refreshing) return refreshing
    refreshing = (async () => {
      const started = Date.now()
      const prev = snapshot
      const now = new Date().toISOString()
      const current = settings
      const creds = await resolveJira(current)
      const [jira, github] = await Promise.allSettled([
        creds
          ? fetchJira(creds, current.jql, splitList(current.hiddenIssueTypes))
          : Promise.reject(new Error('Jira is not configured: set site, email and API token in settings, or export ATLASSIAN_SITE_NAME / ATLASSIAN_USER_EMAIL / ATLASSIAN_API_TOKEN')),
        fetchGithub(current),
      ])
      const next: WorkboardSnapshot = {
        version: 1,
        generatedAt: now,
        jira: jira.status === 'fulfilled'
          ? { ok: true, items: jira.value.items, total: jira.value.total, fetchedAt: now, configured: true, authSource: creds?.source, site: creds?.baseUrl,
            activeSprints: jira.value.activeSprints, hidden: jira.value.hidden }
          : {
            ok: false,
            items: prev?.jira.items ?? [],
            fetchedAt: prev?.jira.fetchedAt,
            error: errorText(jira.reason),
            configured: creds !== null,
            authSource: creds?.source,
            site: creds?.baseUrl,
          },
        github: github.status === 'fulfilled'
          ? {
            ok: true,
            items: github.value.items,
            total: github.value.total,
            fetchedAt: now,
            login: github.value.login,
            tokenSource: github.value.tokenSource,
          }
          : {
            ok: false,
            items: prev?.github.items ?? [],
            fetchedAt: prev?.github.fetchedAt,
            login: prev?.github.login,
            error: errorText(github.reason),
          },
      }
      snapshot = next
      writeSnapshot(next)
      log(
        `Refresh done (${Date.now() - started}ms): Jira ${next.jira.ok ? `${next.jira.items.length} issues` : `failed - ${next.jira.error}`}; ` +
        `GitHub ${next.github.ok ? `${next.github.items.length} PRs` : `failed - ${next.github.error}`}`,
      )
    })().finally(() => {
      refreshing = null
    })
    return refreshing
  }

  const payload = (): DataPayload => ({ snapshot, refreshing: refreshing !== null, settings: publicSettings() })

  /* ─────────── HTTP API ─────────── */

  ctx.inject(['webServer'], (httpCtx) => {
    const web = (httpCtx as typeof httpCtx & {
      webServer: { register: (route: {
        kind: 'exact'
        path: string
        handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
      }) => () => void }
    }).webServer

    httpCtx.effect(() => {
      const disposers: Array<() => void> = []
      disposers.push(web.register({
        kind: 'exact',
        path: DATA_API_PATH,
        handler: (_req, res) => sendJson(res, 200, payload()),
      }))
      disposers.push(web.register({
        kind: 'exact',
        path: SETTINGS_API_PATH,
        handler: async (req, res) => {
          if (req.method === 'GET') {
            sendJson(res, 200, publicSettings())
            return
          }
          if (req.method !== 'PUT') {
            res.setHeader('allow', 'GET, PUT')
            sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' })
            return
          }
          try {
            const update = JSON.parse(await readBody(req, 64 * 1024)) as SettingsUpdate
            const merged: StoredSettings = {
              ...normalizeSettings({ ...settings, ...update }),
              jiraToken: update.clearJiraToken ? undefined : update.jiraToken?.trim() || settings.jiraToken,
              githubToken: update.clearGithubToken ? undefined : update.githubToken?.trim() || settings.githubToken,
            }
            const sourcesChanged =
              merged.jiraBaseUrl !== settings.jiraBaseUrl || merged.jiraEmail !== settings.jiraEmail ||
              merged.jql !== settings.jql || merged.githubQuery !== settings.githubQuery ||
              merged.prActiveDays !== settings.prActiveDays || merged.hiddenIssueTypes !== settings.hiddenIssueTypes ||
              merged.jiraToken !== settings.jiraToken || merged.githubToken !== settings.githubToken
            settings = merged
            writeSettings(merged)
            if (sourcesChanged) void refresh()
            sendJson(res, 200, publicSettings())
          } catch (error) {
            sendJson(res, 400, { error: 'INVALID_SETTINGS', message: errorText(error) })
          }
        },
      }))
      disposers.push(web.register({
        kind: 'exact',
        path: REFRESH_API_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') {
            res.setHeader('allow', 'POST')
            sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' })
            return
          }
          // Wait for this refresh to finish and return the latest data (no client polling needed).
          await refresh()
          sendJson(res, 200, payload())
        },
      }))
      return () => {
        for (const dispose of disposers) dispose()
      }
    }, `${PLUGIN_ID}: http api`)
  })

  /* ─────────── Scheduled refresh ─────────── */

  ctx.effect(() => {
    const tick = (): void => {
      if (!settings.autoRefresh || refreshing) return
      const last = snapshot ? Date.parse(snapshot.generatedAt) : 0
      if (Date.now() - last >= settings.refreshMinutes * 60_000) void refresh()
    }
    tick()
    const timer = setInterval(tick, 60_000)
    timer.unref?.()
    return () => clearInterval(timer)
  }, `${PLUGIN_ID}: scheduler`)

  log(`host half started (jira settings=${settings.jiraToken ? 'set' : 'empty, env fallback'}, refreshMinutes=${settings.refreshMinutes})`)
}

/* ─────────────────────────── HTTP helpers ─────────────────────────── */

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}
