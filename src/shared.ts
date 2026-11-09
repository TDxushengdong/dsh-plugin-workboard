/**
 * @dsh-external/dsh-plugin-workboard — shared data model (used by host and client).
 *
 * The host periodically fetches:
 *   - Jira Cloud: support tickets / bugs assigned to me, issues other people assigned to me,
 *     and recent comments that @mention me;
 *   - GitHub: my pull requests with labels, CI checks, Jenkins builds, deployments per environment
 *     and the reason of each failure (annotations, job logs, Jenkins stage + console output).
 * The snapshot is persisted to $DSH_HOME/plugins/dsh-plugin-workboard/data.json (no credentials).
 * Settings, including tokens, live in settings.json (mode 0600). Tokens are never sent to the browser.
 */

export const PLUGIN_ID = '@dsh-external/dsh-plugin-workboard'

export const DATA_API_PATH = '/api/dsh-plugin-workboard/data'
export const SETTINGS_API_PATH = '/api/dsh-plugin-workboard/settings'
export const REFRESH_API_PATH = '/api/dsh-plugin-workboard/refresh'
export const IM_API_PATH = '/api/dsh-plugin-workboard/im'
export const IM_TEST_API_PATH = '/api/dsh-plugin-workboard/im/test'

/** Merged PRs are only kept when `includeMerged` is on; closed-unmerged PRs are always dropped. */
export const DEFAULT_GITHUB_QUERY = 'is:pr author:@me archived:false sort:updated-desc'

/** Settings that may be exposed to the client (no tokens). */
export interface WorkboardSettings {
  /** Jira Cloud site, e.g. https://your-domain.atlassian.net */
  jiraBaseUrl: string
  jiraEmail: string
  /** Comma-separated issue types treated as support tickets / bugs. */
  supportIssueTypes: string
  /** Comma-separated labels whose issues are ignored everywhere (e.g. automation noise). */
  excludedLabels: string
  /** Comma-separated Jira project keys that are hidden everywhere (e.g. change-control projects). */
  excludedProjects: string
  /**
   * Time window in days (1-90, default 14 = one two-week sprint) applied to everything on the board:
   * Jira issues and mentions must have activity inside it, PRs must have been updated inside it.
   */
  windowDays: number
  githubQuery: string
  /** Also show merged PRs (default off: only open PRs). */
  includeMerged: boolean
  /** Jenkins base URL. Credentials are only ever sent to this origin. */
  jenkinsUrl: string
  autoRefresh: boolean
  /** Auto refresh interval in minutes (1-120). */
  refreshMinutes: number
  /** Push new events through DSH-IM (optional; ignored when DSH-IM is not loaded). */
  imEnabled: boolean
  /** DSH-IM bot id and saved delivery target id ("Copy call parameters" in the IM bot settings). */
  imBotId: string
  imTargetId: string
  imNotifyFailures: boolean
  imNotifyAssignments: boolean
  imNotifyMentions: boolean
  /** Also announce Jenkins builds that passed. */
  imNotifyBuildSuccess: boolean
  /** Announce monitored production release workflow completion / approval blockers. */
  imNotifyReleaseDeployments: boolean

  /* ── Production release automation (host-only worker; exact allowlists). ── */
  /** Watch new matching workflow runs and approve allowed deployment gates. */
  releaseApprovalEnabled: boolean
  /** GitHub organization whose release PRs are watched. */
  releaseOrganization: string
  /** Approved release PR discovery and board history window (fixed at 5 days). */
  releaseDiscoveryDays: number
  /** Comma-separated exact repositories or trailing-* prefixes allowed for production automation. */
  releaseRepositories: string
  /** @deprecated Kept for settings-file compatibility; discovery is driven by approved release PRs. */
  releaseRepository: string
  /** @deprecated Kept for settings-file compatibility; workflows are matched by version and name. */
  releaseWorkflowId: number
  /** Exact production workflow name, used as a safety check. */
  releaseWorkflowName: string
  /** Comma-separated `LABEL=environment` presets rendered as quick region toggles. */
  releaseRegionPresets: string
  /** Comma-separated exact GitHub environment names or `*` glob patterns that may be approved. */
  releaseApprovalEnvironments: string
  /** Poll interval for active release runs (15-300 seconds). */
  releasePollSeconds: number

  /* ── Board layout: what is shown. Hidden columns and Jira lists are not fetched at all. ── */
  /** Jira column (support tickets, assignments, mentions). */
  showJira: boolean
  showJiraSupport: boolean
  showJiraAssigned: boolean
  showJiraMentions: boolean
  /** PRs linked to an issue (by Jira key) under each Jira card. */
  jiraShowLinkedPrs: boolean
  /** Pull request column. */
  showPullRequests: boolean
  prShowLabels: boolean
  /** CI -> Jenkins builds -> deployments row. */
  prShowPipeline: boolean
  prShowFailureReasons: boolean
  /** Expandable list of GitHub checks. */
  prShowChecks: boolean
  /** Jira keys found in the PR title / branch. */
  prShowLinkedIssues: boolean
  /** Lines changed and comment count. */
  prShowStats: boolean
  /** Sidebar entry badges. */
  badgeFailingPrs: boolean
  badgeMentions: boolean

  /* ── Rules ── */
  /** Comma-separated issue types never shown (default: Epic). */
  hiddenIssueTypes: string
  /** Comma-separated status names treated as canceled and hidden (case-insensitive). */
  canceledStatuses: string
  /** Maximum issues per Jira list (1-100). */
  maxJiraIssues: number
  /** Maximum mentions (1-100). */
  maxMentions: number
  /** Maximum pull requests fetched (1-100). */
  maxPullRequests: number
  /**
   * Deployment environments in display order; `name=alias|alias` groups other environment names under one,
   * e.g. `dev=development, qa, stg=staging|stage, prd=prod|production`. Unknown names are shown as they are.
   */
  deployEnvironments: string
  /** Comma-separated commit status name prefixes that identify Jenkins builds (statuses linking to the Jenkins URL always count). */
  jenkinsContexts: string
  /** Display name for Jenkins (e.g. a company name for it). Empty: derived from the Jenkins host name. */
  jenkinsName: string

  /* ── Desktop pet (optional macOS app, see pet/): it follows these settings within a few seconds. ── */
  /** Show the pet on the desktop. When off it hides and stops fetching on its own. */
  petVisible: boolean
  /** Speech bubbles per event. */
  petBubbleFailures: boolean
  petBubbleBuilds: boolean
  /** One bubble per production release terminal/manual-approval event. */
  petBubbleReleases: boolean
  petBubbleMentions: boolean
  petBubbleAssignments: boolean

  /** DSH UI language (Settings > General), mirrored by the board so IM messages and the desktop pet use it. */
  language: 'en' | 'zh'
}

/** Settings that only change how the board looks; changing them does not refetch. */
export const DISPLAY_ONLY_SETTINGS: ReadonlyArray<keyof WorkboardSettings> = [
  'autoRefresh', 'refreshMinutes', 'jiraShowLinkedPrs',
  'prShowLabels', 'prShowPipeline', 'prShowFailureReasons', 'prShowChecks', 'prShowLinkedIssues', 'prShowStats',
  'badgeFailingPrs', 'badgeMentions',
  'petVisible', 'petBubbleFailures', 'petBubbleBuilds', 'petBubbleReleases', 'petBubbleMentions', 'petBubbleAssignments',
  'language',
]

/** Settings as seen by the client: only reports whether tokens are configured. */
export interface PublicSettings extends WorkboardSettings {
  hasJiraToken: boolean
  /** Whether a GitHub token is set explicitly (otherwise the host falls back to GITHUB_TOKEN / `gh auth token`). */
  hasGithubToken: boolean
}

/** Settings update sent by the client: empty or missing token fields keep the stored value. */
export interface SettingsUpdate extends Partial<WorkboardSettings> {
  jiraToken?: string
  githubToken?: string
  clearJiraToken?: boolean
  clearGithubToken?: boolean
}

export const DEFAULT_SETTINGS: WorkboardSettings = {
  jiraBaseUrl: '',
  jiraEmail: '',
  supportIssueTypes: 'Bug',
  excludedLabels: '',
  excludedProjects: '',
  windowDays: 14,
  githubQuery: DEFAULT_GITHUB_QUERY,
  includeMerged: false,
  jenkinsUrl: '',
  autoRefresh: true,
  refreshMinutes: 5,
  imEnabled: false,
  imBotId: '',
  imTargetId: '',
  imNotifyFailures: true,
  imNotifyAssignments: true,
  imNotifyMentions: true,
  imNotifyBuildSuccess: true,
  imNotifyReleaseDeployments: true,
  releaseApprovalEnabled: false,
  releaseOrganization: 'YourOrg',
  releaseDiscoveryDays: 5,
  releaseRepositories: 'YourOrg/*',
  releaseRepository: 'owner/repo',
  releaseWorkflowId: 1,
  releaseWorkflowName: '🔒 Deploy (PRD)',
  releaseRegionPresets: 'UK=*prod-uk*, CA=*prod-ca*, EU=*prod-eu*, US=*prod-us*',
  releaseApprovalEnvironments: '*prod-uk*, *prod-ca*, *prod-eu*, *prod-us*',
  releasePollSeconds: 30,
  showJira: true,
  showJiraSupport: true,
  showJiraAssigned: true,
  showJiraMentions: true,
  jiraShowLinkedPrs: true,
  showPullRequests: true,
  prShowLabels: true,
  prShowPipeline: true,
  prShowFailureReasons: true,
  prShowChecks: true,
  prShowLinkedIssues: true,
  prShowStats: true,
  badgeFailingPrs: true,
  badgeMentions: true,
  hiddenIssueTypes: 'Epic',
  canceledStatuses: "Canceled, Cancelled, Won't Do, Rejected",
  maxJiraIssues: 50,
  maxMentions: 30,
  maxPullRequests: 25,
  deployEnvironments: 'dev=development, qa, stg=staging|stage, prd=prod|production',
  jenkinsContexts: 'continuous-integration/jenkins',
  jenkinsName: '',
  petVisible: true,
  petBubbleFailures: true,
  petBubbleBuilds: true,
  petBubbleReleases: true,
  petBubbleMentions: true,
  petBubbleAssignments: true,
  language: 'en',
}

/* ─────────────────────────── Jira ─────────────────────────── */

export type StatusCategory = 'new' | 'indeterminate' | 'done'
export type JiraBucket = 'support' | 'assigned'

export interface JiraSections {
  support: boolean
  assigned: boolean
  mentions: boolean
}

/** Jira lists to fetch; all false when the Jira column is hidden. */
export function jiraSections(settings: WorkboardSettings): JiraSections {
  return {
    support: settings.showJira && settings.showJiraSupport,
    assigned: settings.showJira && settings.showJiraAssigned,
    mentions: settings.showJira && settings.showJiraMentions,
  }
}

export const anySection = (sections: JiraSections): boolean => sections.support || sections.assigned || sections.mentions

export interface JiraIssue {
  key: string
  url: string
  summary: string
  status: string
  statusCategory: StatusCategory
  issueType: string
  issueTypeIcon?: string
  priority?: string
  priorityIcon?: string
  project: string
  reporter?: string
  updated: string
  bucket: JiraBucket
}

export interface JiraMention {
  id: string
  issueKey: string
  issueSummary: string
  issueStatus: string
  commentUrl: string
  author: string
  authorAvatar?: string
  created: string
  excerpt: string
}

/* ─────────────────────────── GitHub ─────────────────────────── */

export type CheckState = 'success' | 'failure' | 'pending' | 'neutral' | 'skipped' | 'error'
export type CiState = 'success' | 'failure' | 'pending' | 'none'
export type DeployState = 'success' | 'pending' | 'failure' | 'inactive'

export interface CheckItem {
  name: string
  state: CheckState
  url?: string
  description?: string
}

/** One Jenkins status (e.g. branch / pr-merge build). */
export interface BuildStatus {
  name: string
  state: CheckState
  url?: string
  description?: string
}

/** Deployments grouped by base environment (qa, stg, prd...). */
export interface DeployEnv {
  name: string
  state: DeployState
  /** Concrete environments, e.g. qa(region-1). */
  environments: string[]
  updatedAt?: string
  url?: string
  description?: string
}

export interface FailureReason {
  source: string
  url?: string
  summary: string
  /** Most relevant error lines (already trimmed). */
  lines: string[]
  /** Failed pipeline stages (Jenkins). */
  stages?: string[]
  /** The reason could not be read because credentials are missing. */
  needsAuth?: boolean
}

export interface PullRequest {
  id: string
  number: number
  title: string
  url: string
  repo: string
  branch: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  mergedAt?: string
  isDraft: boolean
  /** APPROVED / CHANGES_REQUESTED / REVIEW_REQUIRED / null */
  reviewDecision: string | null
  /** MERGEABLE / CONFLICTING / UNKNOWN */
  mergeable: string
  mergeStateStatus?: string
  labels: Array<{ name: string; color?: string }>
  /** Overall state across every check, Jenkins status and deployment. */
  overall: CiState
  /** GitHub checks and non-Jenkins statuses, summarized. */
  ciState: CiState
  checks: CheckItem[]
  jenkins: BuildStatus[]
  deployments: DeployEnv[]
  failures: FailureReason[]
  approvals: number
  comments: number
  additions: number
  deletions: number
  createdAt: string
  updatedAt: string
  /** Jira keys found in the title or branch name, e.g. PROJ-123. */
  jiraKeys: string[]
}

/* ─────────────────────────── Snapshot ─────────────────────────── */

export interface SourceResult<T> {
  ok: boolean
  items: T[]
  error?: string
  /** Time of the last successful fetch (ISO). */
  fetchedAt?: string
  total?: number
  /** False when the source is hidden in settings and therefore not fetched (missing in older snapshots). */
  enabled?: boolean
  /** More results exist than the configured limit allowed. */
  truncated?: boolean
}

export interface WorkboardSnapshot {
  version: 2
  generatedAt: string
  jira: SourceResult<JiraIssue> & {
    configured: boolean
    /** Where the Jira credentials came from (settings, environment, login shell). */
    authSource?: string
    site?: string
    mentions: JiraMention[]
    mentionError?: string
    /** Which Jira lists were fetched (missing in older snapshots: all of them). */
    sections?: JiraSections
  }
  github: SourceResult<PullRequest> & {
    login?: string
    tokenSource?: string
    /** Jenkins failure details: configured, missing credentials, or no Jenkins URL. */
    jenkinsAuth?: 'configured' | 'missing-credentials' | 'missing-url'
    jenkinsLabel?: string
  }
}

/** DSH-IM integration status for the settings UI (routes and credentials are never included). */
export interface ImStatus {
  /** Whether the DSH-IM service is loaded in this DSH. */
  available: boolean
  bots: Array<{ botId: string; channel: string; targets: Array<{ targetId: string; name?: string; kind: string }> }>
  error?: string
  last?: { at: string; ok: boolean; events: number; error?: string }
}

/** Desktop pet status, from the status file the pet writes next to settings.json. */
export interface PetStatus {
  /** The pet has been installed (pet/install.sh wrote its config). */
  installed: boolean
  /** The pet process is running. */
  running: boolean
  /** The pet window is currently shown. */
  visible?: boolean
}

export interface ReleaseOverviewItem {
  repo: string
  prNumber: number
  prUrl: string
  version: string
  mergedAt: string
  runId?: number
  runUrl?: string
  status: 'waiting_action' | 'queued' | 'in_progress' | 'completed'
  conclusion?: string
  createdAt?: string
  updatedAt?: string
  approvals: string[]
  cannotApprove: string[]
}

export interface ReleaseOverview {
  enabled: boolean
  windowDays: 5
  lastDiscoveryAt?: string
  items: ReleaseOverviewItem[]
}

export interface DataPayload {
  snapshot: WorkboardSnapshot | null
  refreshing: boolean
  settings: PublicSettings
  pet?: PetStatus
  release?: ReleaseOverview
}

/* ─────────────────────────── Helpers ─────────────────────────── */

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.trim() : fallback
}

function normalizeList(value: unknown, fallback: string, upper = false): string {
  if (typeof value !== 'string') return fallback
  const items = value.split(',').map((v) => v.trim()).filter(Boolean)
  return [...new Set(upper ? items.map((v) => v.toUpperCase()) : items)].join(', ')
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (value === null || value === '' || value === undefined || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function url(value: unknown): string {
  let out = str(value, '').replace(/\/+$/, '')
  if (out && !/^https?:\/\//i.test(out)) out = `https://${out}`
  return out
}

/** Split a comma-separated settings list. */
export function splitList(value: string): string[] {
  return value.split(',').map((v) => v.trim()).filter(Boolean)
}

export function normalizeSettings(raw: unknown): WorkboardSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_SETTINGS
  return {
    jiraBaseUrl: url(input.jiraBaseUrl),
    jiraEmail: str(input.jiraEmail, d.jiraEmail),
    supportIssueTypes: normalizeList(input.supportIssueTypes, d.supportIssueTypes) || d.supportIssueTypes,
    excludedLabels: normalizeList(input.excludedLabels, d.excludedLabels),
    excludedProjects: normalizeList(input.excludedProjects, d.excludedProjects, true),
    windowDays: int(input.windowDays, d.windowDays, 1, 90),
    githubQuery: str(input.githubQuery, d.githubQuery) || d.githubQuery,
    includeMerged: typeof input.includeMerged === 'boolean' ? input.includeMerged : d.includeMerged,
    jenkinsUrl: url(input.jenkinsUrl),
    autoRefresh: typeof input.autoRefresh === 'boolean' ? input.autoRefresh : d.autoRefresh,
    refreshMinutes: int(input.refreshMinutes, d.refreshMinutes, 1, 120),
    imEnabled: bool(input.imEnabled, d.imEnabled),
    imBotId: str(input.imBotId, d.imBotId),
    imTargetId: str(input.imTargetId, d.imTargetId),
    imNotifyFailures: bool(input.imNotifyFailures, d.imNotifyFailures),
    imNotifyAssignments: bool(input.imNotifyAssignments, d.imNotifyAssignments),
    imNotifyMentions: bool(input.imNotifyMentions, d.imNotifyMentions),
    imNotifyBuildSuccess: bool(input.imNotifyBuildSuccess, d.imNotifyBuildSuccess),
    imNotifyReleaseDeployments: bool(input.imNotifyReleaseDeployments, d.imNotifyReleaseDeployments),
    releaseApprovalEnabled: bool(input.releaseApprovalEnabled, d.releaseApprovalEnabled),
    releaseOrganization: /^[-A-Za-z0-9_.]+$/.test(str(input.releaseOrganization, d.releaseOrganization))
      ? str(input.releaseOrganization, d.releaseOrganization)
      : d.releaseOrganization,
    releaseDiscoveryDays: 5,
    releaseRepositories: normalizeList(input.releaseRepositories, d.releaseRepositories) || d.releaseRepositories,
    releaseRepository: /^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(str(input.releaseRepository, d.releaseRepository))
      ? str(input.releaseRepository, d.releaseRepository)
      : d.releaseRepository,
    releaseWorkflowId: int(input.releaseWorkflowId, d.releaseWorkflowId, 1, Number.MAX_SAFE_INTEGER),
    releaseWorkflowName: str(input.releaseWorkflowName, d.releaseWorkflowName) || d.releaseWorkflowName,
    releaseRegionPresets: normalizeList(input.releaseRegionPresets, d.releaseRegionPresets) || d.releaseRegionPresets,
    releaseApprovalEnvironments: normalizeList(input.releaseApprovalEnvironments, d.releaseApprovalEnvironments) || d.releaseApprovalEnvironments,
    releasePollSeconds: int(input.releasePollSeconds, d.releasePollSeconds, 15, 300),
    showJira: bool(input.showJira, d.showJira),
    showJiraSupport: bool(input.showJiraSupport, d.showJiraSupport),
    showJiraAssigned: bool(input.showJiraAssigned, d.showJiraAssigned),
    showJiraMentions: bool(input.showJiraMentions, d.showJiraMentions),
    jiraShowLinkedPrs: bool(input.jiraShowLinkedPrs, d.jiraShowLinkedPrs),
    showPullRequests: bool(input.showPullRequests, d.showPullRequests),
    prShowLabels: bool(input.prShowLabels, d.prShowLabels),
    prShowPipeline: bool(input.prShowPipeline, d.prShowPipeline),
    prShowFailureReasons: bool(input.prShowFailureReasons, d.prShowFailureReasons),
    prShowChecks: bool(input.prShowChecks, d.prShowChecks),
    prShowLinkedIssues: bool(input.prShowLinkedIssues, d.prShowLinkedIssues),
    prShowStats: bool(input.prShowStats, d.prShowStats),
    badgeFailingPrs: bool(input.badgeFailingPrs, d.badgeFailingPrs),
    badgeMentions: bool(input.badgeMentions, d.badgeMentions),
    // Empty is allowed for these lists: nothing hidden / no canceled statuses / no grouping / URL match only.
    hiddenIssueTypes: normalizeList(input.hiddenIssueTypes, d.hiddenIssueTypes),
    canceledStatuses: normalizeList(input.canceledStatuses, d.canceledStatuses),
    maxJiraIssues: int(input.maxJiraIssues, d.maxJiraIssues, 1, 100),
    maxMentions: int(input.maxMentions, d.maxMentions, 1, 100),
    maxPullRequests: int(input.maxPullRequests, d.maxPullRequests, 1, 100),
    deployEnvironments: normalizeList(input.deployEnvironments, d.deployEnvironments),
    jenkinsContexts: normalizeList(input.jenkinsContexts, d.jenkinsContexts),
    jenkinsName: str(input.jenkinsName, d.jenkinsName),
    petVisible: bool(input.petVisible, d.petVisible),
    petBubbleFailures: bool(input.petBubbleFailures, d.petBubbleFailures),
    petBubbleBuilds: bool(input.petBubbleBuilds, d.petBubbleBuilds),
    petBubbleReleases: bool(input.petBubbleReleases, d.petBubbleReleases),
    petBubbleMentions: bool(input.petBubbleMentions, d.petBubbleMentions),
    petBubbleAssignments: bool(input.petBubbleAssignments, d.petBubbleAssignments),
    language: input.language === 'zh' || input.language === 'en' ? input.language : d.language,
  }
}

/** Case- and apostrophe-insensitive name used to compare Jira type / status names. */
export const nameKey = (value: string): string => value.trim().toLowerCase().replace(/[\u2019`]/g, "'").replace(/\s+/g, ' ')

export interface EnvSpec {
  name: string
  aliases: string[]
}

/** Parse `dev=development, qa, stg=staging|stage` into ordered environments with aliases. */
export function parseEnvironments(value: string): EnvSpec[] {
  const out: EnvSpec[] = []
  for (const entry of splitList(value)) {
    const [head, rest = ''] = entry.split('=', 2)
    const name = head.trim().toLowerCase()
    if (!name || out.some((e) => e.name === name)) continue
    out.push({ name, aliases: rest.split('|').map((a) => a.trim().toLowerCase()).filter((a) => a && a !== name) })
  }
  return out
}

/**
 * Build the effective GitHub search query: append `is:open` unless merged PRs are wanted (or the query
 * already sets a state), and `updated:>=YYYY-MM-DD` for the time window unless the query constrains `updated:`.
 */
export function effectiveGithubQuery(query: string, activeDays: number, includeMerged = true, now = Date.now()): string {
  let out = query
  if (!includeMerged && !/\bis:(open|closed|merged|unmerged)\b/i.test(out)) out = `${out} is:open`
  if (activeDays > 0 && !/\bupdated:/i.test(out)) {
    const since = new Date(now - activeDays * 86_400_000).toISOString().slice(0, 10)
    out = `${out} updated:>=${since}`
  }
  return out
}

const JIRA_KEY_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g

/** Extract Jira keys from PR titles / branch names (branch names are matched case-insensitively). */
export function extractJiraKeys(...texts: string[]): string[] {
  const keys = new Set<string>()
  for (const text of texts) {
    if (!text) continue
    for (const match of text.toUpperCase().matchAll(JIRA_KEY_RE)) keys.add(match[1])
  }
  return [...keys]
}

export function relativeTime(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '-'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '-'
  const diff = Math.max(0, now - t) / 1000
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`
  return new Date(t).toLocaleDateString()
}
