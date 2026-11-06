/**
 * Jira Cloud: support tickets / bugs assigned to me, issues other people assigned to me, and recent
 * comments that @mention me. Basic auth with email + API token.
 */
import { lookupEnv } from './env.js'
import { errorText, fetchJson, mapLimit, toIso } from './util.js'
import {
  jiraSections,
  nameKey,
  splitList,
  type JiraBucket,
  type JiraIssue,
  type JiraMention,
  type JiraSections,
  type StatusCategory,
  type WorkboardSettings,
} from './shared.js'

export interface JiraCreds {
  baseUrl: string
  email: string
  token: string
  source: string
}

/** Each empty settings field falls back to ATLASSIAN_* / JIRA_* from the process env, then the login shell. */
export async function resolveJira(settings: WorkboardSettings & { jiraToken?: string }): Promise<JiraCreds | null> {
  const sources = new Set<string>()
  const pick = async (fromSettings: string | undefined, names: string[]): Promise<string> => {
    if (fromSettings) {
      sources.add('settings')
      return fromSettings
    }
    const found = await lookupEnv(names)
    if (found) sources.add(found.source)
    return found?.value ?? ''
  }
  let baseUrl = await pick(settings.jiraBaseUrl, ['JIRA_URL', 'ATLASSIAN_BASE_URL', 'ATLASSIAN_SITE_NAME'])
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = /\./.test(baseUrl) ? `https://${baseUrl}` : `https://${baseUrl}.atlassian.net`
  const email = await pick(settings.jiraEmail, ['ATLASSIAN_USER_EMAIL', 'JIRA_USERNAME', 'JIRA_EMAIL'])
  const token = await pick(settings.jiraToken, ['ATLASSIAN_API_TOKEN', 'JIRA_API_TOKEN'])
  if (!baseUrl || !email || !token) return null
  return { baseUrl: baseUrl.replace(/\/+$/, ''), email, token, source: [...sources].join(' + ') }
}

interface SearchIssue {
  key: string
  fields: {
    summary?: string
    updated?: string
    status?: { name?: string; statusCategory?: { key?: string } }
    issuetype?: { name?: string; iconUrl?: string }
    priority?: { name?: string; iconUrl?: string }
    project?: { key?: string }
    reporter?: { displayName?: string } | null
  }
}

interface AdfNode {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  content?: AdfNode[]
}

interface JiraComment {
  id: string
  created: string
  author?: { accountId?: string; displayName?: string; accountType?: string; avatarUrls?: Record<string, string> }
  body?: AdfNode
}

const FIELDS = ['summary', 'status', 'issuetype', 'priority', 'project', 'updated', 'reporter']

const quote = (value: string): string => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

function mentionsAccount(node: AdfNode | undefined, accountId: string): boolean {
  if (!node) return false
  if (node.type === 'mention' && node.attrs?.id === accountId) return true
  return (node.content ?? []).some((child) => mentionsAccount(child, accountId))
}

function adfText(node: AdfNode | undefined): string {
  if (!node) return ''
  switch (node.type) {
    case 'text': return node.text ?? ''
    case 'mention': return String(node.attrs?.text ?? '@someone')
    case 'emoji': return String(node.attrs?.text ?? node.attrs?.shortName ?? '')
    case 'hardBreak': return ' '
    case 'inlineCard': return String(node.attrs?.url ?? '')
    default: {
      const inner = (node.content ?? []).map(adfText).join('')
      return /^(paragraph|heading|listItem|codeBlock|blockquote)$/.test(node.type ?? '') ? `${inner} ` : inner
    }
  }
}

export async function fetchJira(
  creds: JiraCreds,
  settings: WorkboardSettings,
): Promise<{ items: JiraIssue[]; mentions: JiraMention[]; mentionError?: string; sections: JiraSections; truncated: boolean }> {
  const base = creds.baseUrl
  const sections = jiraSections(settings)
  const auth = Buffer.from(`${creds.email}:${creds.token}`).toString('base64')
  const headers = { authorization: `Basic ${auth}`, 'content-type': 'application/json' }

  // With bad credentials Jira treats the request as anonymous and returns 200 with no issues,
  // so verify the identity explicitly first.
  let me: { accountId: string }
  try {
    me = await fetchJson<{ accountId: string }>(`${base}/rest/api/3/myself`, { method: 'GET', headers }, 20_000)
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 401 || status === 403) throw new Error(`Jira authentication failed (HTTP ${status}): check the email and API token`)
    throw error
  }

  const search = async (jql: string, maxResults: number, fields = FIELDS): Promise<SearchIssue[]> => {
    const data = await fetchJson<{ issues?: SearchIssue[] }>(`${base}/rest/api/3/search/jql`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jql, maxResults, fields }),
    })
    return data.issues ?? []
  }

  const types = splitList(settings.supportIssueTypes).map(quote).join(', ')
  const labels = splitList(settings.excludedLabels)
  const projects = splitList(settings.excludedProjects)
  const hiddenTypeNames = splitList(settings.hiddenIssueTypes)
  const canceledStatusNames = splitList(settings.canceledStatuses)
  const labelClause =
    (labels.length ? ` AND (labels is EMPTY OR labels not in (${labels.map(quote).join(', ')}))` : '') +
    (projects.length ? ` AND project not in (${projects.map(quote).join(', ')})` : '')
  // Apply visibility rules before maxResults so hidden rows cannot crowd visible work out of the result page.
  const visibilityClause =
    (hiddenTypeNames.length ? ` AND issuetype not in (${hiddenTypeNames.map(quote).join(', ')})` : '') +
    (canceledStatusNames.length ? ` AND status not in (${canceledStatusNames.map(quote).join(', ')})` : '')

  // Only issues with activity inside the window; finished ones stay only if they were finished inside it.
  const days = settings.windowDays
  const windowClause = `updated >= -${days}d AND (statusCategory != Done OR statusCategoryChangedDate >= -${days}d)`
  const supportJql = `assignee = currentUser() AND issuetype in (${types}) AND ${windowClause}${labelClause}${visibilityClause} ORDER BY priority DESC, updated DESC`
  const assignedJql = `assignee = currentUser() AND reporter != currentUser() AND issuetype not in (${types}) AND ${windowClause}${labelClause}${visibilityClause} ORDER BY updated DESC`
  const mentionJql = `comment ~ ${quote(me.accountId)} AND updated >= -${days}d${labelClause} ORDER BY updated DESC`

  // Hidden lists are not fetched at all.
  const limit = settings.maxJiraIssues
  const [support, assigned, mentionResult] = await Promise.all([
    sections.support ? search(supportJql, limit + 1) : Promise.resolve([]),
    sections.assigned ? search(assignedJql, limit + 1) : Promise.resolve([]),
    sections.mentions ? fetchMentions() : Promise.resolve({ mentions: [] as JiraMention[] }),
  ])
  const truncated = support.length > limit || assigned.length > limit
  const hiddenTypes = new Set(hiddenTypeNames.map(nameKey))
  const canceled = new Set(canceledStatusNames.map(nameKey))

  const items: JiraIssue[] = []
  const seen = new Set<string>()
  const add = (issue: SearchIssue, bucket: JiraBucket): void => {
    const f = issue.fields ?? {}
    if (seen.has(issue.key) || hiddenTypes.has(nameKey(f.issuetype?.name ?? '')) || canceled.has(nameKey(f.status?.name ?? ''))) return
    seen.add(issue.key)
    const cat = f.status?.statusCategory?.key
    const statusCategory: StatusCategory = cat === 'done' ? 'done' : cat === 'indeterminate' ? 'indeterminate' : 'new'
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
      reporter: f.reporter?.displayName,
      updated: toIso(f.updated),
      bucket,
    })
  }
  support.slice(0, limit).forEach((issue) => add(issue, 'support'))
  assigned.slice(0, limit).forEach((issue) => add(issue, 'assigned'))
  return { items, ...mentionResult, sections, truncated }

  async function fetchMentions(): Promise<{ mentions: JiraMention[]; mentionError?: string }> {
    try {
      const candidates = await search(mentionJql, settings.maxMentions, ['summary', 'status'])
      const since = Date.now() - days * 86_400_000
      const perIssue = await mapLimit(candidates, 6, async (issue) => {
        const data = await fetchJson<{ comments?: JiraComment[] }>(
          `${base}/rest/api/3/issue/${encodeURIComponent(issue.key)}/comment?orderBy=-created&maxResults=50`,
          { method: 'GET', headers }, 20_000)
        const found: JiraMention[] = []
        for (const comment of data.comments ?? []) {
          const created = toIso(comment.created)
          if (!created || Date.parse(created) < since) continue
          // Skip my own comments and app/bot authors (automation rules).
          if (comment.author?.accountId === me.accountId || comment.author?.accountType === 'app') continue
          if (!mentionsAccount(comment.body, me.accountId)) continue
          const text = adfText(comment.body).replace(/\s+/g, ' ').trim()
          found.push({
            id: `${issue.key}-${comment.id}`,
            issueKey: issue.key,
            issueSummary: issue.fields?.summary ?? '',
            issueStatus: issue.fields?.status?.name ?? '',
            commentUrl: `${base}/browse/${issue.key}?focusedCommentId=${comment.id}`,
            author: comment.author?.displayName ?? 'Someone',
            authorAvatar: comment.author?.avatarUrls?.['24x24'],
            created,
            excerpt: text.length > 280 ? `${text.slice(0, 280)}...` : text,
          })
        }
        return found
      })
      const mentions = perIssue.flat().sort((a, b) => Date.parse(b.created) - Date.parse(a.created)).slice(0, settings.maxMentions)
      return { mentions }
    } catch (error) {
      return { mentions: [], mentionError: errorText(error) }
    }
  }
}
