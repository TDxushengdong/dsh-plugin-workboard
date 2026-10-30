/**
 * @dsh-external/dsh-plugin-workboard — shared data model (used by host and client).
 *
 * The host periodically fetches:
 *   - Jira Cloud: issues matching a JQL query (default: my current sprint and in-progress work);
 *   - GitHub: my open pull requests via GraphQL, including CI check rollup, review and merge state.
 * The snapshot is persisted to $DSH_HOME/plugins/dsh-plugin-workboard/data.json (no credentials).
 * Settings, including tokens, live in settings.json (mode 0600). Tokens are never sent to the browser.
 */

export const PLUGIN_ID = '@dsh-external/dsh-plugin-workboard'

export const DATA_API_PATH = '/api/dsh-plugin-workboard/data'
export const SETTINGS_API_PATH = '/api/dsh-plugin-workboard/settings'
export const REFRESH_API_PATH = '/api/dsh-plugin-workboard/refresh'

/** My issues in open sprints or in progress, excluding work completed more than 7 days ago. */
export const DEFAULT_JQL =
  'assignee = currentUser() AND (sprint in openSprints() OR statusCategory = "In Progress") AND ' +
  '(statusCategory != Done OR statusCategoryChangedDate >= -7d) ORDER BY updated DESC'
export const DEFAULT_GITHUB_QUERY = 'is:pr is:open author:@me archived:false sort:updated-desc'

/** Settings that may be exposed to the client (no tokens). */
export interface WorkboardSettings {
  /** Jira Cloud site, e.g. https://your-domain.atlassian.net */
  jiraBaseUrl: string
  jiraEmail: string
  jql: string
  githubQuery: string
  /** Only show PRs updated within this many days (0 = no limit). */
  prActiveDays: number
  /** Comma-separated Jira project keys rendered in their own swimlane (e.g. change-control projects). */
  separateProjects: string
  /** Comma-separated issue types hidden from the board (default: Epic). */
  hiddenIssueTypes: string
  autoRefresh: boolean
  /** Auto refresh interval in minutes (1-120). */
  refreshMinutes: number
}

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
  jql: DEFAULT_JQL,
  githubQuery: DEFAULT_GITHUB_QUERY,
  prActiveDays: 7,
  separateProjects: '',
  hiddenIssueTypes: 'Epic',
  autoRefresh: true,
  refreshMinutes: 5,
}

export type StatusCategory = 'new' | 'indeterminate' | 'done'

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
  /** Name of the active sprint the issue belongs to, if any. */
  sprint?: string
  updated: string
}

export type CheckState = 'success' | 'failure' | 'pending' | 'neutral' | 'skipped' | 'error'
export type CiState = 'success' | 'failure' | 'pending' | 'none'

export interface CheckItem {
  name: string
  state: CheckState
  url?: string
}

export interface PullRequest {
  id: string
  number: number
  title: string
  url: string
  repo: string
  branch: string
  isDraft: boolean
  /** APPROVED / CHANGES_REQUESTED / REVIEW_REQUIRED / null */
  reviewDecision: string | null
  /** MERGEABLE / CONFLICTING / UNKNOWN */
  mergeable: string
  /** CLEAN / BEHIND / BLOCKED / DIRTY / UNSTABLE / ... */
  mergeStateStatus?: string
  ciState: CiState
  checks: CheckItem[]
  approvals: number
  comments: number
  additions: number
  deletions: number
  createdAt: string
  updatedAt: string
  /** Jira keys found in the title or branch name, e.g. PROJ-123. */
  jiraKeys: string[]
}

export interface SourceResult<T> {
  ok: boolean
  items: T[]
  error?: string
  /** Time of the last successful fetch (ISO). */
  fetchedAt?: string
  total?: number
}

export interface WorkboardSnapshot {
  version: 1
  generatedAt: string
  jira: SourceResult<JiraIssue> & {
    configured: boolean
    /** Where the Jira credentials came from (settings, environment, login shell). */
    authSource?: string
    site?: string
    /** Names of the active sprints found in the result. */
    activeSprints?: string[]
    /** Number of issues hidden by type or canceled status. */
    hidden?: number
  }
  github: SourceResult<PullRequest> & { login?: string; tokenSource?: string }
}

export interface DataPayload {
  snapshot: WorkboardSnapshot | null
  refreshing: boolean
  settings: PublicSettings
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.trim() : fallback
}

function normalizeList(value: unknown, fallback: string, upper: boolean): string {
  if (typeof value !== 'string') return fallback
  const items = value.split(',').map((v) => v.trim()).filter(Boolean)
  return [...new Set(upper ? items.map((v) => v.toUpperCase()) : items)].join(', ')
}

/** Split a comma-separated settings list. */
export function splitList(value: string): string[] {
  return value.split(',').map((v) => v.trim()).filter(Boolean)
}

export function normalizeSettings(raw: unknown): WorkboardSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const minutes = Number(input.refreshMinutes)
  const days = Number(input.prActiveDays)
  let jiraBaseUrl = str(input.jiraBaseUrl, DEFAULT_SETTINGS.jiraBaseUrl).replace(/\/+$/, '')
  if (jiraBaseUrl && !/^https?:\/\//i.test(jiraBaseUrl)) jiraBaseUrl = `https://${jiraBaseUrl}`
  return {
    jiraBaseUrl,
    jiraEmail: str(input.jiraEmail, DEFAULT_SETTINGS.jiraEmail),
    jql: str(input.jql, DEFAULT_SETTINGS.jql) || DEFAULT_SETTINGS.jql,
    githubQuery: str(input.githubQuery, DEFAULT_SETTINGS.githubQuery) || DEFAULT_SETTINGS.githubQuery,
    prActiveDays: Number.isFinite(days) && input.prActiveDays !== null && input.prActiveDays !== ''
      ? Math.min(365, Math.max(0, Math.round(days)))
      : DEFAULT_SETTINGS.prActiveDays,
    separateProjects: normalizeList(input.separateProjects, DEFAULT_SETTINGS.separateProjects, true),
    hiddenIssueTypes: normalizeList(input.hiddenIssueTypes, DEFAULT_SETTINGS.hiddenIssueTypes, false),
    autoRefresh: typeof input.autoRefresh === 'boolean' ? input.autoRefresh : DEFAULT_SETTINGS.autoRefresh,
    refreshMinutes: Number.isFinite(minutes)
      ? Math.min(120, Math.max(1, Math.round(minutes)))
      : DEFAULT_SETTINGS.refreshMinutes,
  }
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

/**
 * Build the effective GitHub search query: append `updated:>=YYYY-MM-DD` for the active window,
 * unless the user query already constrains `updated:` itself.
 */
export function effectiveGithubQuery(query: string, activeDays: number, now = Date.now()): string {
  if (activeDays <= 0 || /\bupdated:/i.test(query)) return query
  const since = new Date(now - activeDays * 86_400_000).toISOString().slice(0, 10)
  return `${query} updated:>=${since}`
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
