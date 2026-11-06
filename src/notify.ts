/**
 * Optional IM notifications through DSH-IM (same-Host `dshIm` service).
 *
 * After every refresh the snapshot is compared with what was already announced:
 *   - a PR whose failure is new (new PR failing, or the set of failing checks / reasons changed),
 *   - a Jenkins build of a PR (e.g. branch / pr-merge) that passed; every build run is announced once,
 *   - a Jira issue newly assigned to me (support ticket or assignment),
 *   - a new comment that mentions me.
 * New events are combined into one message. The announced state is persisted, so restarts do not
 * re-send old events, and the very first run only records the current state.
 */
import type { BuildStatus, JiraIssue, JiraMention, PullRequest, WorkboardSettings, WorkboardSnapshot } from './shared.js'

/** The subset of the DSH-IM service this plugin uses. */
export interface DshImService {
  send(botId: string, targetId: string, text: string, options?: { format?: 'plain' | 'markdown'; signal?: AbortSignal }): Promise<{ sent: boolean }>
  listBots?(): Promise<Array<{ botId: string; channel: string }>>
  listTargets?(botId: string): Promise<Array<{ targetId: string; name?: string; kind: string }>>
}

export interface NotifyState {
  version: 1
  failing: string[]
  issues: string[]
  /** Per-section keys avoid permanent suppression when only one Jira list is hidden. */
  supportIssues?: string[]
  assignedIssues?: string[]
  mentions: string[]
  /** Keys of passed Jenkins build runs already seen (missing in state files written before this existed). */
  passed?: string[]
}

export type NotifyEvent =
  | { kind: 'failure'; pr: PullRequest }
  | { kind: 'issue'; issue: JiraIssue }
  | { kind: 'mention'; mention: JiraMention }
  | { kind: 'build'; pr: PullRequest; builds: BuildStatus[] }

export function failureSignature(pr: PullRequest): string {
  const builds = pr.jenkins.filter((b) => b.state === 'failure' || b.state === 'error').map((b) => b.name).sort()
  const reasons = pr.failures.map((f) => `${f.source}:${f.summary}`).sort()
  return [pr.id, pr.ciState, ...builds, ...reasons].join('|')
}

/** One key per build run: the build URL carries the run number, so a new run that passes is a new event. */
export function buildKey(pr: PullRequest, build: BuildStatus): string {
  return `${pr.id}|${build.name}|${build.url ?? pr.updatedAt}`
}

/** Compare the snapshot with the announced state; sources that failed keep their previous state. */
export function diff(snapshot: WorkboardSnapshot, previous: NotifyState | null): { events: NotifyEvent[]; next: NotifyState } {
  const next: NotifyState = {
    version: 1,
    failing: previous?.failing ?? [],
    issues: previous?.issues ?? [],
    supportIssues: previous?.supportIssues ?? previous?.issues ?? [],
    assignedIssues: previous?.assignedIssues ?? previous?.issues ?? [],
    mentions: previous?.mentions ?? [],
    passed: previous?.passed ?? [],
  }
  const events: NotifyEvent[] = []

  // Hidden (not fetched) sources keep their previous state, so showing them again does not re-announce old events.
  if (snapshot.github.ok && snapshot.github.enabled !== false) {
    const failing = snapshot.github.items.filter((pr) => pr.overall === 'failure')
    const known = new Set(next.failing)
    for (const pr of failing) if (!known.has(failureSignature(pr))) events.push({ kind: 'failure', pr })
    next.failing = failing.map(failureSignature)

    // Passed builds: only announced once a baseline exists (older state files have no `passed` yet).
    const knownPassed = new Set(previous?.passed ?? [])
    const passedKeys: string[] = []
    for (const pr of snapshot.github.items) {
      const fresh: BuildStatus[] = []
      for (const build of pr.jenkins) {
        if (build.state !== 'success') continue
        const key = buildKey(pr, build)
        passedKeys.push(key)
        if (previous?.passed && !knownPassed.has(key)) fresh.push(build)
      }
      if (fresh.length) events.push({ kind: 'build', pr, builds: fresh })
    }
    next.passed = passedKeys
  }
  if (snapshot.jira.ok && snapshot.jira.enabled !== false) {
    const sections = snapshot.jira.sections ?? { support: true, assigned: true, mentions: true }
    const open = snapshot.jira.items.filter((issue) => issue.statusCategory !== 'done')
    const support = open.filter((issue) => issue.bucket === 'support')
    const assigned = open.filter((issue) => issue.bucket === 'assigned')
    if (sections.support) {
      const known = new Set(next.supportIssues)
      for (const issue of support) if (!known.has(issue.key)) events.push({ kind: 'issue', issue })
      next.supportIssues = snapshot.jira.items.filter((issue) => issue.bucket === 'support').map((issue) => issue.key)
    }
    if (sections.assigned) {
      const known = new Set(next.assignedIssues)
      for (const issue of assigned) if (!known.has(issue.key)) events.push({ kind: 'issue', issue })
      next.assignedIssues = snapshot.jira.items.filter((issue) => issue.bucket === 'assigned').map((issue) => issue.key)
    }
    next.issues = [...new Set([...(next.supportIssues ?? []), ...(next.assignedIssues ?? [])])]
    if (sections.mentions) {
      const knownMentions = new Set(next.mentions)
      for (const mention of snapshot.jira.mentions) if (!knownMentions.has(mention.id)) events.push({ kind: 'mention', mention })
      next.mentions = snapshot.jira.mentions.map((m) => m.id)
    }
  }
  // First run: only remember the current state.
  return { events: previous ? events : [], next }
}

export function filterEvents(events: NotifyEvent[], settings: WorkboardSettings): NotifyEvent[] {
  return events.filter((event) =>
    (event.kind === 'failure' && settings.imNotifyFailures) ||
    (event.kind === 'issue' && settings.imNotifyAssignments) ||
    (event.kind === 'mention' && settings.imNotifyMentions) ||
    (event.kind === 'build' && settings.imNotifyBuildSuccess))
}

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const repoShort = (repo: string): string => repo.split('/').pop() ?? repo

/** `YYYY-MM-DD HH:mm` in the host's local time zone; empty when the timestamp cannot be parsed. */
export function formatStamp(iso: string | undefined): string {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const stampSuffix = (iso: string | undefined): string => {
  const stamp = formatStamp(iso)
  return stamp ? ` · ${stamp}` : ''
}

/** Message copy in the DSH language (mirrored into settings.language by the board). */
const MESSAGES = {
  en: {
    title: 'Workboard',
    currentlyFailing: 'Workboard: currently failing',
    prFailing: 'PR failing',
    failed: '{what} failed',
    checks: 'checks',
    passed: '{name} passed',
    allGreen: ' · all checks green',
    newSupport: 'New support ticket',
    assigned: 'Assigned to you',
    from: ' (from {name})',
    mentioned: '**{name}** mentioned you on {issue}: {text}',
    test: 'Test message: IM notifications are set up.',
  },
  zh: {
    title: '工作看板',
    currentlyFailing: '工作看板：当前失败的 PR',
    prFailing: 'PR 失败',
    failed: '{what} 失败',
    checks: '检查',
    passed: '{name} 构建通过',
    allGreen: ' · 全部检查通过',
    newSupport: '新的支持工单',
    assigned: '分配给你',
    from: '（来自 {name}）',
    mentioned: '**{name}** 在 {issue} 中提及了你：{text}',
    test: '测试消息：IM 通知已配置好。',
  },
} as const

export type MessageLanguage = keyof typeof MESSAGES

const fill = (template: string, params: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match)

/** One Markdown message for a batch of events. */
export function formatMessage(
  events: NotifyEvent[],
  jenkinsLabel: string,
  language: MessageLanguage = 'en',
  heading: 'title' | 'currentlyFailing' = 'title',
): string {
  const m = MESSAGES[language] ?? MESSAGES.en
  const lines: string[] = [`**${m[heading]}**`, '']
  const order: Record<NotifyEvent['kind'], number> = { failure: 0, build: 1, issue: 2, mention: 3 }
  for (const event of [...events].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (event.kind === 'failure') {
      const { pr } = event
      const builds = pr.jenkins.filter((b) => b.state === 'failure' || b.state === 'error').map((b) => `${jenkinsLabel} ${b.name}`)
      const what = [...(pr.ciState === 'failure' ? ['CI'] : []), ...builds].join(', ') || m.checks
      lines.push(`🔴 **${m.prFailing}**: [${repoShort(pr.repo)}#${pr.number}](${pr.url}) ${clip(pr.title, 80)}`)
      lines.push(`   ${fill(m.failed, { what })}`)
      for (const failure of pr.failures.slice(0, 2)) lines.push(`   - ${failure.source}: ${clip(failure.summary, 140)}`)
    } else if (event.kind === 'build') {
      const { pr, builds } = event
      lines.push(`✅ **${fill(m.passed, { name: jenkinsLabel })}**: [${repoShort(pr.repo)}#${pr.number}](${pr.url}) ${clip(pr.title, 80)}`)
      lines.push(`   ${builds.map((b) => b.name).join(', ')}${pr.overall === 'success' ? m.allGreen : ''}`)
    } else if (event.kind === 'issue') {
      const { issue } = event
      const kind = issue.bucket === 'support' ? m.newSupport : m.assigned
      const from = issue.reporter ? fill(m.from, { name: issue.reporter }) : ''
      lines.push(`🆕 **${kind}**: [${issue.key}](${issue.url}) ${clip(issue.summary, 100)}${from}${stampSuffix(issue.updated)}`)
    } else {
      const { mention } = event
      const issue = `[${mention.issueKey}](${mention.commentUrl})`
      lines.push(`💬 ${fill(m.mentioned, { name: mention.author, issue, text: clip(mention.excerpt, 160) })}${stampSuffix(mention.created)}`)
    }
  }
  return lines.join('\n')
}

export function testMessage(language: MessageLanguage = 'en'): string {
  const m = MESSAGES[language] ?? MESSAGES.en
  return `**${m.title}**\n\n${m.test}`
}
