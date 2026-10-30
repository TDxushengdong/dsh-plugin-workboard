/**
 * Standalone fetch for clients outside DSH (e.g. the desktop pet).
 *
 *   node lib/cli.js [--dsh-home <dir>]
 *
 * Reads the same settings.json as the plugin ($DSH_HOME/plugins/dsh-plugin-workboard/settings.json),
 * fetches Jira and GitHub once with the same code, and prints a compact JSON summary to stdout.
 * Tokens are never printed.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fetchGithub } from './github.js'
import { fetchJira, resolveJira } from './jira.js'
import { errorText } from './util.js'
import { normalizeSettings, type WorkboardSettings } from './shared.js'

type Stored = WorkboardSettings & { jiraToken?: string; githubToken?: string }

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index !== -1 ? process.argv[index + 1] : undefined
}

function loadSettings(dshHome: string): Stored {
  try {
    const raw = JSON.parse(readFileSync(join(dshHome, 'plugins', 'dsh-plugin-workboard', 'settings.json'), 'utf8')) as Record<string, unknown>
    return {
      ...normalizeSettings(raw),
      jiraToken: typeof raw.jiraToken === 'string' && raw.jiraToken ? raw.jiraToken : undefined,
      githubToken: typeof raw.githubToken === 'string' && raw.githubToken ? raw.githubToken : undefined,
    }
  } catch {
    return normalizeSettings({})
  }
}

async function main(): Promise<void> {
  const dshHome = arg('--dsh-home') || process.env.DSH_HOME || join(homedir(), '.dsh')
  const settings = loadSettings(dshHome)
  const creds = await resolveJira(settings)
  const [jira, github] = await Promise.allSettled([
    creds ? fetchJira(creds, settings) : Promise.reject(new Error('Jira is not configured')),
    fetchGithub(settings),
  ])

  const out = {
    generatedAt: new Date().toISOString(),
    windowDays: settings.windowDays,
    jira: jira.status === 'fulfilled'
      ? {
        ok: true,
        items: jira.value.items.map((i) => ({
          key: i.key, url: i.url, summary: i.summary, status: i.status, statusCategory: i.statusCategory,
          bucket: i.bucket, reporter: i.reporter ?? null, updated: i.updated,
        })),
        mentions: jira.value.mentions.map((m) => ({
          id: m.id, issueKey: m.issueKey, issueSummary: m.issueSummary, commentUrl: m.commentUrl,
          author: m.author, created: m.created, excerpt: m.excerpt,
        })),
      }
      : { ok: false, error: errorText(jira.reason), items: [], mentions: [] },
    github: github.status === 'fulfilled'
      ? {
        ok: true,
        jenkinsLabel: github.value.jenkinsLabel,
        items: github.value.items.map((p) => ({
          id: p.id, repo: p.repo, number: p.number, title: p.title, url: p.url, overall: p.overall,
          ciState: p.ciState,
          jenkins: p.jenkins.map((b) => ({ name: b.name, state: b.state, url: b.url ?? null })),
          failures: p.failures.map((f) => ({ source: f.source, summary: f.summary, url: f.url ?? null })),
        })),
      }
      : { ok: false, error: errorText(github.reason), items: [] },
  }
  process.stdout.write(JSON.stringify(out))
}

main().catch((error) => {
  process.stdout.write(JSON.stringify({ fatal: errorText(error) }))
  process.exitCode = 1
})
