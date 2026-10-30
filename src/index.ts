/**
 * @dsh-external/dsh-plugin-workboard — host half (scheduled refresh, persistence, same-origin HTTP API).
 *
 * Data sources live in jira.ts and github.ts (failure reasons in failures.ts). When a source fails,
 * the previous data is kept and the error is reported, so the board stays usable.
 */
import { chmodSync, appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { fetchGithub } from './github.js'
import { fetchJira, resolveJira } from './jira.js'
import { errorText, log, setLogger } from './util.js'
import {
  DATA_API_PATH,
  PLUGIN_ID,
  REFRESH_API_PATH,
  SETTINGS_API_PATH,
  normalizeSettings,
  type DataPayload,
  type PublicSettings,
  type SettingsUpdate,
  type WorkboardSettings,
  type WorkboardSnapshot,
} from './shared.js'

export const name = PLUGIN_ID
export const inject = ['webServer']

interface StoredSettings extends WorkboardSettings {
  jiraToken?: string
  githubToken?: string
}

/* ─────────────────────────── Plugin ─────────────────────────── */

export function apply(ctx: Context): void {
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const pluginDir = join(dshHome, 'plugins', 'dsh-plugin-workboard')
  const dataFile = join(pluginDir, 'data.json')
  const settingsFile = join(pluginDir, 'settings.json')
  const logFile = join(dshHome, 'super-injector', 'dsh-plugin-workboard.log')

  setLogger((line: string): void => {
    try {
      mkdirSync(dirname(logFile), { recursive: true })
      appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`)
    } catch {
      /* logging failures must not break the main flow */
    }
    ctx.logger?.info?.(`[${PLUGIN_ID}] ${line}`)
  })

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
      return parsed?.version === 2 && parsed.jira && parsed.github ? parsed : null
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
  /** Settings changed while a refresh was running: run once more with the new settings. */
  let rerun = false

  const publicSettings = (): PublicSettings => {
    const { jiraToken, githubToken, ...rest } = settings
    return { ...rest, hasJiraToken: Boolean(jiraToken), hasGithubToken: Boolean(githubToken) }
  }

  const refresh = (force = false): Promise<void> => {
    if (refreshing) {
      if (force) rerun = true
      return refreshing
    }
    refreshing = (async () => {
      const started = Date.now()
      const prev = snapshot
      const now = new Date().toISOString()
      const current = settings
      const creds = await resolveJira(current)
      const [jira, github] = await Promise.allSettled([
        creds
          ? fetchJira(creds, current)
          : Promise.reject(new Error('Jira is not configured: set site, email and API token in settings, or export ATLASSIAN_SITE_NAME / ATLASSIAN_USER_EMAIL / ATLASSIAN_API_TOKEN')),
        fetchGithub(current),
      ])
      const next: WorkboardSnapshot = {
        version: 2,
        generatedAt: now,
        jira: jira.status === 'fulfilled'
          ? {
            ok: true,
            items: jira.value.items,
            fetchedAt: now,
            configured: true,
            authSource: creds?.source,
            site: creds?.baseUrl,
            mentions: jira.value.mentions,
            mentionError: jira.value.mentionError,
          }
          : {
            ok: false,
            items: prev?.jira.items ?? [],
            fetchedAt: prev?.jira.fetchedAt,
            error: errorText(jira.reason),
            configured: creds !== null,
            authSource: creds?.source,
            site: creds?.baseUrl,
            mentions: prev?.jira.mentions ?? [],
          },
        github: github.status === 'fulfilled'
          ? {
            ok: true,
            items: github.value.items,
            total: github.value.total,
            fetchedAt: now,
            login: github.value.login,
            tokenSource: github.value.tokenSource,
            jenkinsAuth: github.value.jenkinsAuth,
            jenkinsLabel: github.value.jenkinsLabel,
          }
          : {
            ok: false,
            items: prev?.github.items ?? [],
            fetchedAt: prev?.github.fetchedAt,
            login: prev?.github.login,
            jenkinsLabel: prev?.github.jenkinsLabel,
            error: errorText(github.reason),
          },
      }
      snapshot = next
      writeSnapshot(next)
      log(
        `Refresh done (${Date.now() - started}ms): Jira ${next.jira.ok ? `${next.jira.items.length} issues, ${next.jira.mentions.length} mentions` : `failed - ${next.jira.error}`}; ` +
        `GitHub ${next.github.ok ? `${next.github.items.length} PRs` : `failed - ${next.github.error}`}`,
      )
    })().finally(() => {
      refreshing = null
      if (rerun) {
        rerun = false
        void refresh()
      }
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
            const { autoRefresh: _a, refreshMinutes: _r, ...sourceFields } = merged
            const { autoRefresh: _b, refreshMinutes: _s, ...previousFields } = settings
            const sourcesChanged = JSON.stringify(sourceFields) !== JSON.stringify(previousFields)
            settings = merged
            writeSettings(merged)
            if (sourcesChanged) void refresh(true)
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
          while (refreshing) await refreshing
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
