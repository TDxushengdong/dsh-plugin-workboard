/**
 * GitHub: my pull requests via GraphQL with labels, checks, Jenkins statuses and deployments.
 * Token precedence: settings token -> GITHUB_TOKEN / GH_TOKEN -> `gh auth token`.
 */
import { execFile } from 'node:child_process'
import { lookupEnv } from './env.js'
import { analyzeFailures, type JenkinsAccess, type RawFailure } from './failures.js'
import { fetchJson, log, mapLimit } from './util.js'
import {
  effectiveGithubQuery,
  extractJiraKeys,
  parseEnvironments,
  splitList,
  type EnvSpec,
  type BuildStatus,
  type CheckItem,
  type CheckState,
  type CiState,
  type DeployEnv,
  type DeployState,
  type PullRequest,
  type WorkboardSettings,
} from './shared.js'

type Settings = WorkboardSettings & { githubToken?: string }

/* ─────────────────────────── Token ─────────────────────────── */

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

export async function resolveGithubToken(settings: Settings, fresh = false): Promise<{ token: string; source: string } | null> {
  if (settings.githubToken) return { token: settings.githubToken, source: 'settings token' }
  const env = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (env) return { token: env, source: 'environment variable' }
  if (fresh || !ghTokenCache) ghTokenCache = await ghAuthToken()
  return ghTokenCache ? { token: ghTokenCache, source: 'gh CLI login' } : null
}

/* ─────────────────────────── Jenkins access ─────────────────────────── */

async function resolveJenkins(settings: Settings): Promise<JenkinsAccess> {
  // KCI_* names are still read for compatibility with existing shell setups.
  const url = settings.jenkinsUrl || (await lookupEnv(['JENKINS_URL', 'KCI_URL']))?.value || ''
  const user = (await lookupEnv(['JENKINS_USER', 'JENKINS_USERNAME', 'KCI_USERNAME']))?.value
  const token = (await lookupEnv(['JENKINS_API_TOKEN', 'JENKINS_TOKEN', 'KCI_TOKEN']))?.value
  let origin: string | undefined
  try {
    origin = url ? new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).origin : undefined
  } catch {
    origin = undefined
  }
  if (!origin) return { state: 'missing-url' }
  if (!user || !token) return { state: 'missing-credentials', origin }
  return { state: 'configured', origin, auth: Buffer.from(`${user}:${token}`).toString('base64') }
}

/** "ci.example.com" -> "CI"; falls back to "Jenkins". */
function jenkinsLabelFrom(url: string | undefined): string {
  try {
    const host = url ? new URL(url).hostname : ''
    const first = host.split('.')[0]
    return first && first !== 'www' && host.includes('.') ? first.toUpperCase() : 'Jenkins'
  } catch {
    return 'Jenkins'
  }
}

/* ─────────────────────────── GraphQL ─────────────────────────── */

const PR_QUERY = `
query Workboard($q: String!, $first: Int!) {
  viewer { login }
  search(query: $q, type: ISSUE, first: $first) {
    issueCount
    nodes {
      ... on PullRequest {
        id number title url state isDraft createdAt updatedAt mergedAt headRefName
        reviewDecision mergeable mergeStateStatus additions deletions
        repository { nameWithOwner }
        labels(first: 20) { nodes { name color } }
        comments { totalCount }
        reviews(states: APPROVED) { totalCount }
        mergeCommit { oid deployments(last: 30) { nodes { ...Dep } } }
        commits(last: 1) {
          nodes { commit {
            oid
            deployments(last: 30) { nodes { ...Dep } }
            statusCheckRollup {
              state
              contexts(first: 80) {
                nodes {
                  __typename
                  ... on CheckRun {
                    databaseId name status conclusion detailsUrl title
                    checkSuite { app { slug } workflowRun { workflow { name } } }
                  }
                  ... on StatusContext { context state description targetUrl }
                }
              }
            }
          } }
        }
      }
    }
  }
}
fragment Dep on Deployment {
  environment state createdAt
  latestStatus { state description logUrl environmentUrl createdAt }
}`

interface GqlContext {
  __typename: 'CheckRun' | 'StatusContext'
  databaseId?: number
  name?: string
  status?: string
  conclusion?: string | null
  detailsUrl?: string
  title?: string | null
  checkSuite?: { app?: { slug?: string } | null; workflowRun?: { workflow?: { name?: string } } | null } | null
  context?: string
  state?: string
  description?: string | null
  targetUrl?: string | null
}

interface GqlDeployment {
  environment: string
  state: string
  createdAt: string
  latestStatus?: { state: string; description?: string | null; logUrl?: string | null; environmentUrl?: string | null; createdAt: string } | null
}

interface GqlPr {
  id?: string
  number: number
  title: string
  url: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  isDraft: boolean
  createdAt: string
  updatedAt: string
  mergedAt?: string | null
  headRefName: string
  reviewDecision: string | null
  mergeable: string
  mergeStateStatus?: string
  additions: number
  deletions: number
  repository: { nameWithOwner: string }
  labels: { nodes: Array<{ name: string; color?: string }> }
  comments: { totalCount: number }
  reviews: { totalCount: number }
  mergeCommit?: { oid: string; deployments: { nodes: GqlDeployment[] } } | null
  commits: {
    nodes: Array<{ commit: {
      oid: string
      deployments: { nodes: GqlDeployment[] }
      statusCheckRollup: { state: string; contexts: { nodes: GqlContext[] } } | null
    } }>
  }
}

interface GqlResponse {
  data?: { viewer: { login: string }; search: { issueCount: number; nodes: Array<GqlPr | Record<string, never>> } }
  errors?: Array<{ message: string }>
}

/* ─────────────────────────── Mapping ─────────────────────────── */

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
    // Cancelled runs are usually superseded by a newer run; do not count them as failures.
    case 'SKIPPED': return 'skipped'
    default: return 'neutral'
  }
}

const isFailing = (state: CheckState): boolean => state === 'failure' || state === 'error'

function summarize(states: CheckState[]): CiState {
  if (states.some(isFailing)) return 'failure'
  if (states.some((s) => s === 'pending')) return 'pending'
  if (states.some((s) => s === 'success')) return 'success'
  return 'none'
}

function deployState(dep: GqlDeployment): DeployState {
  switch (dep.latestStatus?.state ?? dep.state) {
    case 'SUCCESS':
    case 'ACTIVE': return 'success'
    case 'FAILURE':
    case 'ERROR': return 'failure'
    case 'PENDING':
    case 'QUEUED':
    case 'IN_PROGRESS':
    case 'WAITING': return 'pending'
    default: return 'inactive'
  }
}

const escapeRe = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Environment grouping and order from the `deployEnvironments` setting. */
function environmentMatcher(specs: EnvSpec[]): { base: (environment: string) => string; rank: (name: string) => number } {
  const canonical = new Map<string, string>()
  for (const spec of specs) for (const word of [spec.name, ...spec.aliases]) if (!canonical.has(word)) canonical.set(word, spec.name)
  // Longest words first, so "production" wins over "prod".
  const words = [...canonical.keys()].sort((a, b) => b.length - a.length).map(escapeRe)
  const token = words.length ? new RegExp(`(?:^|[^a-z])(${words.join('|')})(?=$|[^a-z])`, 'i') : null
  const order = specs.map((s) => s.name)
  return {
    /** "qa(region-1)" -> "qa", "routing-production-region-1" -> "prd"; unknown names are kept as they are. */
    base: (environment) => {
      const word = token ? environment.toLowerCase().match(token)?.[1] : undefined
      if (word) return canonical.get(word) ?? word
      return environment.replace(/\(.*$/, '').trim().toLowerCase() || environment
    },
    rank: (name) => {
      const index = order.indexOf(name)
      return index === -1 ? order.length : index
    },
  }
}

function groupDeployments(deployments: GqlDeployment[], envs: ReturnType<typeof environmentMatcher>): DeployEnv[] {
  const baseEnvironment = envs.base
  const rank = envs.rank
  const groups = new Map<string, { latest: GqlDeployment; environments: Set<string> }>()
  for (const dep of deployments) {
    const base = baseEnvironment(dep.environment)
    const group = groups.get(base)
    if (!group) {
      groups.set(base, { latest: dep, environments: new Set([dep.environment]) })
      continue
    }
    group.environments.add(dep.environment)
    if (Date.parse(dep.createdAt) > Date.parse(group.latest.createdAt)) group.latest = dep
  }
  return [...groups.entries()]
    .map(([name, { latest, environments }]) => ({
      name,
      state: deployState(latest),
      environments: [...environments].sort(),
      updatedAt: latest.latestStatus?.createdAt ?? latest.createdAt,
      url: latest.latestStatus?.logUrl ?? latest.latestStatus?.environmentUrl ?? undefined,
      description: latest.latestStatus?.description ?? undefined,
    }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
}

const CHECK_ORDER: Record<CheckState, number> = { failure: 0, error: 1, pending: 2, success: 3, neutral: 4, skipped: 5 }

/* ─────────────────────────── Fetch ─────────────────────────── */

export async function fetchGithub(settings: Settings): Promise<{
  items: PullRequest[]
  total: number
  login: string
  tokenSource: string
  jenkinsAuth: JenkinsAccess['state']
  jenkinsLabel: string
  truncated: boolean
}> {
  let auth = await resolveGithubToken(settings)
  if (!auth) throw new Error('No GitHub token found: run `gh auth login` or set a Personal Access Token in settings')
  const run = (token: string): Promise<GqlResponse> =>
    fetchJson<GqlResponse>('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        query: PR_QUERY,
        variables: { q: effectiveGithubQuery(settings.githubQuery, settings.windowDays, settings.includeMerged), first: settings.maxPullRequests },
      }),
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

  const jenkins = await resolveJenkins(settings)
  let jenkinsLabel = settings.jenkinsName || (jenkins.origin ? jenkinsLabelFrom(jenkins.origin) : '')
  const prefixes = splitList(settings.jenkinsContexts).map((p) => p.toLowerCase())
  const jenkinsPrefix = (ctx: GqlContext): string | undefined => {
    const context = (ctx.context ?? '').toLowerCase()
    return prefixes.find((p) => context.startsWith(p))
  }
  const isJenkins = (ctx: GqlContext): boolean =>
    ctx.__typename === 'StatusContext' &&
    (jenkinsPrefix(ctx) !== undefined || Boolean(jenkins.origin && ctx.targetUrl?.startsWith(jenkins.origin)))
  const envs = environmentMatcher(parseEnvironments(settings.deployEnvironments))

  const prepared: Array<{ pr: PullRequest; raw: RawFailure[]; sha: string }> = []
  for (const node of response.data.search.nodes) {
    if (!node || !('number' in node)) continue
    const pr = node as GqlPr
    if (pr.state === 'CLOSED') continue // closed without merging
    if (pr.state === 'MERGED' && !settings.includeMerged) continue
    const head = pr.commits?.nodes?.[0]?.commit
    const contexts = head?.statusCheckRollup?.contexts?.nodes ?? []
    const raw: RawFailure[] = []

    const checks: CheckItem[] = []
    const builds: BuildStatus[] = []
    for (const ctx of contexts) {
      const state = checkState(ctx)
      if (isJenkins(ctx)) {
        if (!jenkinsLabel) jenkinsLabel = jenkinsLabelFrom(ctx.targetUrl ?? undefined)
        const prefix = jenkinsPrefix(ctx)
        const name = (prefix ? (ctx.context ?? '').slice(prefix.length).replace(/^\/+/, '') : ctx.context ?? '') || 'build'
        builds.push({ name, state, url: ctx.targetUrl ?? undefined, description: ctx.description ?? undefined })
        if (isFailing(state)) raw.push({ kind: 'jenkins', name, url: ctx.targetUrl ?? undefined, description: ctx.description ?? undefined })
        continue
      }
      const workflow = ctx.checkSuite?.workflowRun?.workflow?.name
      const baseName = ctx.__typename === 'StatusContext' ? ctx.context ?? 'status' : ctx.name ?? 'check'
      const name = workflow && workflow !== baseName ? `${workflow} / ${baseName}` : baseName
      const url = (ctx.__typename === 'StatusContext' ? ctx.targetUrl : ctx.detailsUrl) ?? undefined
      checks.push({ name, state, url, description: ctx.description ?? ctx.title ?? undefined })
      if (!isFailing(state)) continue
      if (ctx.__typename === 'CheckRun' && ctx.checkSuite?.app?.slug === 'github-actions' && ctx.databaseId) {
        raw.push({ kind: 'actions', name, url, jobId: ctx.databaseId, description: ctx.title ?? undefined })
      } else {
        raw.push({ kind: 'status', name, url, description: ctx.description ?? ctx.title ?? undefined })
      }
    }
    checks.sort((a, b) => CHECK_ORDER[a.state] - CHECK_ORDER[b.state] || a.name.localeCompare(b.name))

    const deployments = groupDeployments([...(head?.deployments?.nodes ?? []), ...(pr.mergeCommit?.deployments?.nodes ?? [])], envs)
    for (const env of deployments) {
      if (env.state === 'failure') raw.push({ kind: 'deployment', name: `deploy ${env.name}`, url: env.url, description: env.description })
    }

    const ciState = summarize(checks.map((c) => c.state))
    const buildStates = builds.map((b) => b.state)
    const deployStates: CheckState[] = deployments.map((d) => (d.state === 'failure' ? 'failure' : d.state === 'pending' ? 'pending' : 'success'))
    prepared.push({
      sha: head?.oid ?? '',
      raw,
      pr: {
        id: pr.id ?? `${pr.repository.nameWithOwner}#${pr.number}`,
        number: pr.number,
        title: pr.title,
        url: pr.url,
        repo: pr.repository.nameWithOwner,
        branch: pr.headRefName,
        state: pr.state,
        mergedAt: pr.mergedAt ?? undefined,
        isDraft: pr.isDraft,
        reviewDecision: pr.reviewDecision,
        mergeable: pr.mergeable,
        mergeStateStatus: pr.mergeStateStatus,
        labels: (pr.labels?.nodes ?? []).map((l) => ({ name: l.name, color: l.color })),
        overall: summarize([...checks.map((c) => c.state), ...buildStates, ...deployStates]),
        ciState,
        checks,
        jenkins: builds.sort((a, b) => a.name.localeCompare(b.name)),
        deployments,
        failures: [],
        approvals: pr.reviews?.totalCount ?? 0,
        comments: pr.comments?.totalCount ?? 0,
        additions: pr.additions,
        deletions: pr.deletions,
        createdAt: pr.createdAt,
        updatedAt: pr.updatedAt,
        jiraKeys: extractJiraKeys(pr.title, pr.headRefName),
      },
    })
  }

  await mapLimit(prepared, 4, async (entry) => {
    if (entry.raw.length === 0) return
    entry.pr.failures = await analyzeFailures(entry.pr.repo, entry.sha, entry.raw, auth!.token, jenkins)
  })

  return {
    items: prepared.map((p) => p.pr),
    total: response.data.search.issueCount,
    login: response.data.viewer.login,
    tokenSource: auth.source,
    jenkinsAuth: jenkins.state,
    jenkinsLabel: jenkinsLabel || 'Jenkins',
    truncated: response.data.search.issueCount > response.data.search.nodes.length,
  }
}
