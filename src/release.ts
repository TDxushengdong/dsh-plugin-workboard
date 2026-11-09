/** Cross-service production release automation driven by release PRs approved by the current user. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { resolveGithubToken } from './github.js'
import { splitList, type ReleaseOverviewItem, type WorkboardSettings } from './shared.js'
import { errorText, fetchJson, mapLimit } from './util.js'

type Settings = WorkboardSettings & { githubToken?: string }

export interface ApprovedReleasePr {
  key: string
  repo: string
  number: number
  title: string
  url: string
  version: string
  mergedAt: string
  approvedAt: string
}

export interface ReleaseRun {
  id: number
  name: string
  display_title?: string
  event: string
  status: string
  conclusion?: string | null
  head_branch?: string | null
  created_at: string
  updated_at: string
  html_url: string
}

interface PendingDeployment {
  environment: { id: number; name: string }
  current_user_can_approve: boolean
}
interface JobsResponse { jobs: Array<{ name: string; conclusion?: string | null }> }
interface RunsResponse { workflow_runs: ReleaseRun[] }
interface ApprovedPrGraphql {
  data?: {
    viewer: { login: string }
    search: { nodes: Array<{
      number: number; title: string; url: string; state: string; mergedAt?: string | null
      repository: { nameWithOwner: string }
      reviews: { nodes: Array<{ submittedAt: string; author?: { login?: string } | null }> }
    }> }
  }
  errors?: Array<{ message: string }>
}

export interface ReleaseRecord {
  runId: number
  name: string
  repo: string
  prNumber: number
  prUrl: string
  version: string
  url: string
  createdAt: string
  status: string
  conclusion?: string
  approvals: string[]
  cannotApprove: string[]
  failedJobs?: string[]
  completedAt?: string
  lastPollAt?: string
  notifyAttemptedAt?: string
  notifiedAt?: string
  blockedNotifyAttemptedAt?: string
  blockedNotifiedAt?: string
}

export interface ReleaseApprovalState {
  version: 2
  configFingerprint: string
  armedAt: string
  enabled?: boolean
  lastDiscoveryAt?: string
  lastOverviewAt?: string
  seenPullRequests: string[]
  pendingPullRequests: ApprovedReleasePr[]
  records: ReleaseRecord[]
  recentReleases?: ReleaseOverviewItem[]
}

export type ReleaseNotify = (message: string) => Promise<boolean>
const API = 'https://api.github.com'
const VERSION = /\brelease\s+v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:\.|\s|$)/i
const KEEP = 50

export function extractReleaseVersion(title: string): string | null {
  return title.match(VERSION)?.[1] ?? null
}

const normalizedVersion = (value: string | null | undefined): string => (value ?? '').trim().replace(/^v/i, '')
const prKey = (repo: string, number: number): string => `${repo.toLowerCase()}#${number}`

export function repositoryAllowed(repo: string, configured: string): boolean {
  const value = repo.toLowerCase()
  return splitList(configured).some((entry) => {
    const pattern = entry.toLowerCase()
    return pattern.endsWith('*') ? value.startsWith(pattern.slice(0, -1)) : value === pattern
  })
}

// Region policy is deliberately not part of identity: changing selected regions must not discard
// a release already being monitored. Organization/workflow changes still establish a new baseline.
const fingerprint = (s: Settings): string => [
  s.releaseOrganization.toLowerCase(),
  splitList(s.releaseRepositories).map((value) => value.toLowerCase()).sort().join('|'),
  s.releaseWorkflowName,
].join('::')

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Exact environment name or a glob using `*`; the whole environment name must match. */
export function environmentAllowed(environment: string, configured: string[]): boolean {
  const value = environment.toLowerCase()
  return configured.some((entry) => {
    const pattern = entry.trim().toLowerCase()
    if (!pattern) return false
    const source = pattern.split('*').map(escapeRegExp).join('.*')
    return new RegExp(`^${source}$`).test(value)
  })
}

export function selectApprovableDeployments(pending: PendingDeployment[], allowedNames: string[]): {
  approvable: PendingDeployment[]; blocked: PendingDeployment[]
} {
  const selected = pending.filter((item) => environmentAllowed(item.environment.name, allowedNames))
  return {
    approvable: selected.filter((item) => item.current_user_can_approve),
    blocked: selected.filter((item) => !item.current_user_can_approve),
  }
}

export function matchingProductionRun(runs: ReleaseRun[], pr: ApprovedReleasePr, workflowName: string): ReleaseRun | null {
  const merged = Date.parse(pr.mergedAt)
  const matching = runs.filter((run) => run.event === 'workflow_dispatch'
    && run.name === workflowName
    && normalizedVersion(run.head_branch) === normalizedVersion(pr.version)
    && Date.parse(run.created_at) >= merged)
  const newestFirst = (a: ReleaseRun, b: ReleaseRun): number => Date.parse(b.created_at) - Date.parse(a.created_at)
  return matching.filter((run) => run.status !== 'completed').sort(newestFirst)[0]
    ?? matching.sort(newestFirst)[0]
    ?? null
}

function durationMinutes(record: ReleaseRecord): number {
  const end = Date.parse(record.completedAt ?? new Date().toISOString())
  const start = Date.parse(record.createdAt)
  return Number.isFinite(end) && Number.isFinite(start) ? Math.max(0, Math.round((end - start) / 60_000)) : 0
}

export function formatReleaseMessage(record: ReleaseRecord, language: 'en' | 'zh', kind: 'completed' | 'blocked'): string {
  const service = record.repo.split('/').pop() ?? record.repo
  const approved = record.approvals.length ? record.approvals.join(', ') : language === 'zh' ? '无' : 'none'
  if (kind === 'blocked') return language === 'zh'
    ? `**工作看板：发布等待人工审批**\n\n⏸️ [${service} ${record.version}](${record.url}) · [release PR #${record.prNumber}](${record.prUrl})\n- 无法自动审批：${record.cannotApprove.join(', ')}\n- 已自动审批：${approved}\n\n机器人会继续监控；权限允许后会自动继续。`
    : `**Workboard: release needs manual approval**\n\n⏸️ [${service} ${record.version}](${record.url}) · [release PR #${record.prNumber}](${record.prUrl})\n- Cannot auto-approve: ${record.cannotApprove.join(', ')}\n- Auto-approved: ${approved}`
  const success = record.conclusion === 'success'
  const failed = record.failedJobs?.length ? record.failedJobs.slice(0, 5).join('; ') : ''
  return language === 'zh'
    ? [`**工作看板：生产发布${success ? '完成' : '失败'}**`, '', `${success ? '✅' : '❌'} [${service} ${record.version}](${record.url}) · ${durationMinutes(record)} 分钟`, `- [release PR #${record.prNumber}](${record.prUrl})`, `- 自动审批：${approved}`, record.cannotApprove.length ? `- 未能自动审批：${record.cannotApprove.join(', ')}` : '', failed ? `- 失败任务：${failed}` : ''].filter(Boolean).join('\n')
    : [`**Workboard: production release ${success ? 'completed' : 'failed'}**`, '', `${success ? '✅' : '❌'} [${service} ${record.version}](${record.url}) · ${durationMinutes(record)} minutes`, `- [release PR #${record.prNumber}](${record.prUrl})`, `- Auto-approved: ${approved}`, failed ? `- Failed jobs: ${failed}` : ''].filter(Boolean).join('\n')
}

export function readReleaseApprovalState(path: string): ReleaseApprovalState | null {
  try { const v = JSON.parse(readFileSync(path, 'utf8')) as ReleaseApprovalState; return v?.version === 2 ? v : null } catch { return null }
}
function writeState(path: string, state: ReleaseApprovalState): void {
  mkdirSync(dirname(path), { recursive: true }); const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 }); renameSync(tmp, path)
}
function headers(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }
}
async function api<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  return fetchJson<T>(`${API}${path}`, { ...init, headers: { ...headers(token), ...(init.headers ?? {}) } }, 30_000)
}

function approvedPrQuery(settings: Settings): string {
  const since = new Date(Date.now() - settings.releaseDiscoveryDays * 86_400_000).toISOString().slice(0, 10)
  return `org:${settings.releaseOrganization} is:pr is:merged reviewed-by:@me updated:>=${since} sort:updated-desc`
}

async function fetchApprovedReleasePrs(token: string, settings: Settings, request: typeof api): Promise<ApprovedReleasePr[]> {
  const query = `query WorkboardRelease($q:String!){ viewer{login} search(query:$q,type:ISSUE,first:100){nodes{... on PullRequest{number title url state mergedAt repository{nameWithOwner} reviews(last:50,states:APPROVED){nodes{submittedAt author{login}}}}}}}`
  const response = await request<ApprovedPrGraphql>(token, '/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables: { q: approvedPrQuery(settings) } }),
  })
  if (!response.data) throw new Error(response.errors?.map((e) => e.message).join('; ') || 'GitHub release PR query failed')
  const viewer = response.data.viewer.login.toLowerCase()
  const out: ApprovedReleasePr[] = []
  for (const pr of response.data.search.nodes) {
    const version = extractReleaseVersion(pr.title)
    const own = pr.reviews.nodes.filter((review) => review.author?.login?.toLowerCase() === viewer).sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0]
    if (!version || pr.state !== 'MERGED' || !pr.mergedAt || !own || !repositoryAllowed(pr.repository.nameWithOwner, settings.releaseRepositories)) continue
    out.push({ key: prKey(pr.repository.nameWithOwner, pr.number), repo: pr.repository.nameWithOwner, number: pr.number, title: pr.title, url: pr.url, version, mergedAt: pr.mergedAt, approvedAt: own.submittedAt })
  }
  return out
}

function overviewStatus(status: string): ReleaseOverviewItem['status'] {
  if (status === 'completed') return 'completed'
  if (status === 'in_progress') return 'in_progress'
  return 'queued'
}

async function buildRecentOverview(
  token: string,
  approved: ApprovedReleasePr[],
  workflowName: string,
  request: typeof api,
  log: (message: string) => void,
  now = Date.now(),
): Promise<ReleaseOverviewItem[]> {
  const cutoff = now - 5 * 86_400_000
  const recent = approved.filter((pr) => Date.parse(pr.mergedAt) >= cutoff)
  return mapLimit(recent, 4, async (pr) => {
    let run: ReleaseRun | null = null
    try {
      const encodedRepo = pr.repo.split('/').map(encodeURIComponent).join('/')
      const runs = await request<RunsResponse>(token, `/repos/${encodedRepo}/actions/runs?branch=${encodeURIComponent(pr.version)}&event=workflow_dispatch&per_page=20`)
      run = matchingProductionRun(runs.workflow_runs ?? [], pr, workflowName)
    } catch (error) {
      log(`Release overview skipped Action lookup for ${pr.repo}#${pr.number}: ${errorText(error)}`)
    }
    return {
      repo: pr.repo,
      prNumber: pr.number,
      prUrl: pr.url,
      version: pr.version,
      mergedAt: pr.mergedAt,
      ...(run ? {
        runId: run.id,
        runUrl: run.html_url,
        status: overviewStatus(run.status),
        conclusion: run.conclusion ?? undefined,
        createdAt: run.created_at,
        updatedAt: run.updated_at,
      } : { status: 'waiting_action' as const }),
      approvals: [],
      cannotApprove: [],
    }
  })
}

export class ReleaseApprovalWorker {
  private running: Promise<void> | null = null
  private timer: NodeJS.Timeout | null = null
  constructor(private readonly options: {
    statePath: string; getSettings: () => Settings; notify: ReleaseNotify; log: (message: string) => void
    getToken?: (settings: Settings) => Promise<string | null>
    request?: <T>(token: string, path: string, init?: RequestInit) => Promise<T>
  }) {}
  start(): () => void { void this.tick(); this.timer = setInterval(() => void this.tick(), 15_000); this.timer.unref?.(); return () => { if (this.timer) clearInterval(this.timer); this.timer = null } }
  poke(): void { void this.tick(true) }
  tick(force = false): Promise<void> {
    if (this.running) return this.running
    this.running = this.run(force).catch((e) => this.options.log(`Release approval worker failed: ${errorText(e)}`)).finally(() => { this.running = null })
    return this.running
  }

  private async run(force: boolean): Promise<void> {
    const settings = this.options.getSettings()
    let state = readReleaseApprovalState(this.options.statePath)
    if (!settings.releaseApprovalEnabled) {
      if (state && state.enabled !== false) {
        state.enabled = false
        writeState(this.options.statePath, state)
      }
      return
    }
    const token = this.options.getToken ? await this.options.getToken(settings) : (await resolveGithubToken(settings))?.token ?? null
    if (!token) { this.options.log('Release approval worker: no GitHub token available'); return }
    const request = this.options.request ?? api
    const config = fingerprint(settings)
    const now = Date.now()
    const lastDiscovery = Date.parse(state?.lastDiscoveryAt ?? '')
    const shouldDiscover = force || !state || state.enabled === false || state.configFingerprint !== config || !Number.isFinite(lastDiscovery) || now - lastDiscovery >= 60_000
    const approved = shouldDiscover ? await fetchApprovedReleasePrs(token, settings, request) : []
    if (!state || state.configFingerprint !== config) {
      const stamp = new Date().toISOString()
      const recentReleases = await buildRecentOverview(token, approved, settings.releaseWorkflowName, request, this.options.log, now)
      state = {
        version: 2, configFingerprint: config, armedAt: stamp, enabled: true, lastDiscoveryAt: stamp, lastOverviewAt: stamp,
        seenPullRequests: approved.map((pr) => pr.key), pendingPullRequests: [], records: [], recentReleases,
      }
      writeState(this.options.statePath, state)
      this.options.log(`Release approval worker armed with ${approved.length} approved release PR baseline(s) in ${settings.releaseOrganization}`)
      return
    }

    if (state.enabled === false) {
      state.enabled = true
      state.armedAt = new Date().toISOString()
      state.seenPullRequests = [...new Set([...state.seenPullRequests, ...approved.map((pr) => pr.key)])].slice(-200)
      this.options.log(`Release approval worker re-armed with ${approved.length} current approval(s) baselined`)
    }

    if (shouldDiscover) {
      state.lastDiscoveryAt = new Date().toISOString()
      const lastOverview = Date.parse(state.lastOverviewAt ?? '')
      if (!Number.isFinite(lastOverview) || force || now - lastOverview >= 5 * 60_000 || state.recentReleases === undefined) {
        state.recentReleases = await buildRecentOverview(token, approved, settings.releaseWorkflowName, request, this.options.log, now)
        state.lastOverviewAt = new Date().toISOString()
      }
    }
    const seen = new Set(state.seenPullRequests)
    for (const pr of approved) if (!seen.has(pr.key)) {
      state.pendingPullRequests.push(pr); state.seenPullRequests.push(pr.key); seen.add(pr.key)
      this.options.log(`Release approval worker: approved release PR detected ${pr.repo}#${pr.number} (${pr.version})`)
    }

    for (const pr of [...state.pendingPullRequests]) {
      const encodedRepo = pr.repo.split('/').map(encodeURIComponent).join('/')
      const runs = await request<RunsResponse>(token, `/repos/${encodedRepo}/actions/runs?branch=${encodeURIComponent(pr.version)}&event=workflow_dispatch&per_page=20`)
      const run = matchingProductionRun(runs.workflow_runs ?? [], pr, settings.releaseWorkflowName)
      if (!run) continue
      state.records.push({ runId: run.id, name: run.name, repo: pr.repo, prNumber: pr.number, prUrl: pr.url, version: pr.version, url: run.html_url, createdAt: run.created_at, status: run.status, conclusion: run.conclusion ?? undefined, approvals: [], cannotApprove: [] })
      state.pendingPullRequests = state.pendingPullRequests.filter((item) => item.key !== pr.key)
      this.options.log(`Release approval worker: matched ${pr.repo}#${pr.number} ${pr.version} to run ${run.id}`)
    }
    state.seenPullRequests = state.seenPullRequests.slice(-200); state.pendingPullRequests = state.pendingPullRequests.slice(-KEEP); state.records = state.records.slice(-KEEP); writeState(this.options.statePath, state)

    const pollMs = settings.releasePollSeconds * 1000
    for (const record of state.records) {
      if (record.notifiedAt) continue
      const lastNotify = Date.parse(record.notifyAttemptedAt ?? '')
      if (record.status === 'completed') {
        if (!force && Number.isFinite(lastNotify) && now - lastNotify < 300_000) continue
        record.notifyAttemptedAt = new Date().toISOString(); writeState(this.options.statePath, state)
        if (await this.options.notify(formatReleaseMessage(record, settings.language, 'completed'))) record.notifiedAt = new Date().toISOString()
        writeState(this.options.statePath, state)
        continue
      }
      const lastPoll = Date.parse(record.lastPollAt ?? '')
      if (!force && Number.isFinite(lastPoll) && now - lastPoll < pollMs) continue
      record.lastPollAt = new Date().toISOString()
      const encodedRepo = record.repo.split('/').map(encodeURIComponent).join('/')
      const summary = await request<ReleaseRun>(token, `/repos/${encodedRepo}/actions/runs/${record.runId}`)
      record.status = summary.status; record.conclusion = summary.conclusion ?? undefined
      if (summary.status === 'completed') {
        record.completedAt = summary.updated_at
        if (summary.conclusion !== 'success') {
          const jobs = await request<JobsResponse>(token, `/repos/${encodedRepo}/actions/runs/${record.runId}/jobs?per_page=100`).catch(() => ({ jobs: [] }))
          record.failedJobs = jobs.jobs.filter((job) => job.conclusion === 'failure').map((job) => job.name)
        }
        record.notifyAttemptedAt = new Date().toISOString(); writeState(this.options.statePath, state)
        if (await this.options.notify(formatReleaseMessage(record, settings.language, 'completed'))) record.notifiedAt = new Date().toISOString()
        writeState(this.options.statePath, state)
        continue
      }
      const pending = await request<PendingDeployment[]>(token, `/repos/${encodedRepo}/actions/runs/${record.runId}/pending_deployments`)
      const { approvable, blocked } = selectApprovableDeployments(pending, splitList(settings.releaseApprovalEnvironments))
      record.cannotApprove = [...new Set(blocked.map((item) => item.environment.name))]
      if (approvable.length) {
        const names = approvable.map((item) => item.environment.name)
        try {
          await request<unknown>(token, `/repos/${encodedRepo}/actions/runs/${record.runId}/pending_deployments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ environment_ids: approvable.map((item) => item.environment.id), state: 'approved', comment: `Auto-approved by DSH Workboard for approved release PR #${record.prNumber} (${record.version})` }) })
          record.approvals = [...new Set([...record.approvals, ...names])]; record.cannotApprove = record.cannotApprove.filter((name) => !names.includes(name))
        } catch (error) {
          const status = (error as { status?: number }).status
          if (status === 403 || status === 404) record.cannotApprove = [...new Set([...record.cannotApprove, ...names])]
          else if (status !== 409 && status !== 422) throw error
        }
      }
      const attempted = Date.parse(record.blockedNotifyAttemptedAt ?? '')
      if (record.cannotApprove.length && !record.blockedNotifiedAt && now - Date.parse(record.createdAt) >= 300_000 && (!Number.isFinite(attempted) || force || now - attempted >= 300_000)) {
        record.blockedNotifyAttemptedAt = new Date().toISOString(); writeState(this.options.statePath, state)
        if (await this.options.notify(formatReleaseMessage(record, settings.language, 'blocked'))) record.blockedNotifiedAt = new Date().toISOString()
      }
      writeState(this.options.statePath, state)
    }
  }
}
