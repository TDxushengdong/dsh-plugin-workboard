/**
 * Optional IM notifications through DSH-IM (same-Host `dshIm` service).
 *
 * After every refresh the snapshot is compared with what was already announced:
 *   - a PR whose failure is new (new PR failing, or the set of failing checks / reasons changed),
 *   - a Jenkins build of a PR (e.g. KCI branch / pr-merge) that passed; every build run is announced once,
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
    mentions: previous?.mentions ?? [],
    passed: previous?.passed ?? [],
  }
  const events: NotifyEvent[] = []

  if (snapshot.github.ok) {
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
  if (snapshot.jira.ok) {
    const open = snapshot.jira.items.filter((issue) => issue.statusCategory !== 'done')
    const knownIssues = new Set(next.issues)
    for (const issue of open) if (!knownIssues.has(issue.key)) events.push({ kind: 'issue', issue })
    // Keep keys of issues that are still on the board so they are not announced again when they reopen soon.
    next.issues = [...new Set([...snapshot.jira.items.map((i) => i.key)])]
    const knownMentions = new Set(next.mentions)
    for (const mention of snapshot.jira.mentions) if (!knownMentions.has(mention.id)) events.push({ kind: 'mention', mention })
    next.mentions = snapshot.jira.mentions.map((m) => m.id)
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

/** One Markdown message for a batch of events. */
export function formatMessage(events: NotifyEvent[], jenkinsLabel: string, title = 'Workboard'): string {
  const lines: string[] = [`**${title}**`, '']
  const order: Record<NotifyEvent['kind'], number> = { failure: 0, build: 1, issue: 2, mention: 3 }
  for (const event of [...events].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (event.kind === 'failure') {
      const { pr } = event
      const builds = pr.jenkins.filter((b) => b.state === 'failure' || b.state === 'error').map((b) => `${jenkinsLabel} ${b.name}`)
      const what = [...(pr.ciState === 'failure' ? ['CI'] : []), ...builds].join(', ') || 'checks'
      lines.push(`🔴 **PR failing**: [${repoShort(pr.repo)}#${pr.number}](${pr.url}) ${clip(pr.title, 80)}`)
      lines.push(`   ${what} failed`)
      for (const failure of pr.failures.slice(0, 2)) lines.push(`   - ${failure.source}: ${clip(failure.summary, 140)}`)
    } else if (event.kind === 'build') {
      const { pr, builds } = event
      lines.push(`✅ **${jenkinsLabel} passed**: [${repoShort(pr.repo)}#${pr.number}](${pr.url}) ${clip(pr.title, 80)}`)
      lines.push(`   ${builds.map((b) => b.name).join(', ')}${pr.overall === 'success' ? ' · all checks green' : ''}`)
    } else if (event.kind === 'issue') {
      const { issue } = event
      const kind = issue.bucket === 'support' ? 'New support ticket' : 'Assigned to you'
      const from = issue.reporter ? ` (from ${issue.reporter})` : ''
      lines.push(`🆕 **${kind}**: [${issue.key}](${issue.url}) ${clip(issue.summary, 100)}${from}`)
    } else {
      const { mention } = event
      lines.push(`💬 **${mention.author}** mentioned you on [${mention.issueKey}](${mention.commentUrl}): ${clip(mention.excerpt, 160)}`)
    }
  }
  return lines.join('\n')
}

export const TEST_MESSAGE = '**Workboard**\n\nTest message: IM notifications are set up.'
