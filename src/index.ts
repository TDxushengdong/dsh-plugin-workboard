/**
 * @dsh-external/dsh-plugin-workboard — host half (scheduled refresh, persistence, same-origin HTTP API).
 *
 * Data sources live in jira.ts and github.ts (failure reasons in failures.ts). When a source fails,
 * the previous data is kept and the error is reported, so the board stays usable.
 */
import { chmodSync, appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { fetchGithub } from './github.js'
import { fetchJira, resolveJira } from './jira.js'
import { diff, filterEvents, formatMessage, testMessage, type DshImService, type NotifyState } from './notify.js'
import { readReleaseApprovalState, ReleaseApprovalWorker } from './release.js'
import { errorText, log, setLogger } from './util.js'
import {
  DATA_API_PATH,
  DISPLAY_ONLY_SETTINGS,
  IM_API_PATH,
  IM_TEST_API_PATH,
  PLUGIN_ID,
  REFRESH_API_PATH,
  SETTINGS_API_PATH,
  anySection,
  jiraSections,
  normalizeSettings,
  type DataPayload,
  type ImStatus,
  type PetStatus,
  type ReleaseOverview,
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

  /* ─────────── Optional DSH-IM notifications ─────────── */

  // DSH-IM is optional: the service is only used while it is loaded; without it nothing is sent.
  let dshIm: DshImService | null = null
  let imLast: ImStatus['last']
  const notifyFile = join(pluginDir, 'notify-state.json')
  const readNotifyState = (): NotifyState | null => {
    try {
      const parsed = JSON.parse(readFileSync(notifyFile, 'utf8')) as NotifyState
      return parsed?.version === 1 ? parsed : null
    } catch {
      return null
    }
  }
  const writeNotifyState = (value: NotifyState): void => {
    try {
      mkdirSync(pluginDir, { recursive: true })
      writeFileSync(`${notifyFile}.tmp`, JSON.stringify(value), 'utf8')
      renameSync(`${notifyFile}.tmp`, notifyFile)
    } catch (error) {
      log(`Failed to write notify state: ${errorText(error)}`)
    }
  }

  ctx.inject(['dshIm'], (imCtx) => {
    imCtx.effect(() => {
      dshIm = (imCtx as typeof imCtx & { dshIm: DshImService }).dshIm
      log('DSH-IM service available: IM notifications can be used')
      return () => {
        dshIm = null
      }
    }, `${PLUGIN_ID}: dsh-im`)
  })

  /** Announce new events once; the announced state is updated even when IM is off, so enabling it later does not flood. */
  const notify = async (next: WorkboardSnapshot): Promise<void> => {
    const { events, next: state } = diff(next, readNotifyState())
    writeNotifyState(state)
    const current = settings
    const wanted = filterEvents(events, current)
    if (!current.imEnabled || wanted.length === 0) return
    if (!dshIm || !current.imBotId || !current.imTargetId) {
      imLast = { at: new Date().toISOString(), ok: false, events: wanted.length, error: dshIm ? 'Bot or target is not set' : 'DSH-IM is not loaded' }
      return
    }
    try {
      const text = formatMessage(wanted, next.github.jenkinsLabel ?? 'Jenkins', current.language)
      await dshIm.send(current.imBotId, current.imTargetId, text, { format: 'markdown', signal: AbortSignal.timeout(30_000) })
      imLast = { at: new Date().toISOString(), ok: true, events: wanted.length }
      log(`IM notification sent (${wanted.length} event(s))`)
    } catch (error) {
      // No retry: a timed-out send may still have been delivered (see the DSH-IM delivery semantics).
      const code = (error as { code?: string }).code
      imLast = { at: new Date().toISOString(), ok: false, events: wanted.length, error: `${code ? `${code}: ` : ''}${errorText(error)}` }
      log(`IM notification failed: ${imLast.error}`)
    }
  }

  /**
   * When notifications are switched on (or pointed at another chat), send what is failing right now once,
   * so an existing failure is not silently skipped by the "only new events" rule.
   */
  const sendCurrentFailures = async (): Promise<void> => {
    const current = settings
    const failing = snapshot?.github.items.filter((pr) => pr.overall === 'failure') ?? []
    if (!dshIm || !current.imEnabled || !current.imNotifyFailures || failing.length === 0 || !current.imBotId || !current.imTargetId) return
    try {
      const text = formatMessage(failing.map((pr) => ({ kind: 'failure' as const, pr })), snapshot?.github.jenkinsLabel ?? 'Jenkins',
        current.language, 'currentlyFailing')
      await dshIm.send(current.imBotId, current.imTargetId, text, { format: 'markdown', signal: AbortSignal.timeout(30_000) })
      imLast = { at: new Date().toISOString(), ok: true, events: failing.length }
      log(`IM notification sent for ${failing.length} currently failing PR(s)`)
    } catch (error) {
      const code = (error as { code?: string }).code
      imLast = { at: new Date().toISOString(), ok: false, events: failing.length, error: `${code ? `${code}: ` : ''}${errorText(error)}` }
      log(`IM notification failed: ${imLast.error}`)
    }
    // Remember them as announced, so the next refresh does not send them again.
    if (snapshot) writeNotifyState(diff(snapshot, readNotifyState() ?? { version: 1, failing: [], issues: [], mentions: [] }).next)
  }

  const imStatus = async (): Promise<ImStatus> => {
    if (!dshIm) return { available: false, bots: [], last: imLast }
    try {
      const bots = (await dshIm.listBots?.()) ?? []
      const withTargets = await Promise.all(bots.map(async (bot) => ({
        botId: bot.botId,
        channel: bot.channel,
        targets: ((await dshIm?.listTargets?.(bot.botId).catch(() => [])) ?? [])
          .map((t) => ({ targetId: t.targetId, name: t.name, kind: t.kind })),
      })))
      return { available: true, bots: withTargets, last: imLast }
    } catch (error) {
      return { available: true, bots: [], error: errorText(error), last: imLast }
    }
  }

  const releaseStateFile = join(pluginDir, 'release-approval-state.json')
  const releaseWorker = new ReleaseApprovalWorker({
    statePath: releaseStateFile,
    getSettings: () => settings,
    notify: async (text): Promise<boolean> => {
      const current = settings
      if (!current.imEnabled || !current.imNotifyReleaseDeployments || !dshIm || !current.imBotId || !current.imTargetId) return false
      try {
        await dshIm.send(current.imBotId, current.imTargetId, text, { format: 'markdown', signal: AbortSignal.timeout(30_000) })
        imLast = { at: new Date().toISOString(), ok: true, events: 1 }
        log('IM release notification sent')
      } catch (error) {
        const code = (error as { code?: string }).code
        imLast = { at: new Date().toISOString(), ok: false, events: 1, error: `${code ? `${code}: ` : ''}${errorText(error)}` }
        log(`IM release notification failed: ${imLast.error}`)
        // Prefer a possible duplicate over silently losing a production-release notification.
        return false
      }
      return true
    },
    log,
  })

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
      // Hidden columns / lists are not fetched at all (no API calls, no errors, no notifications).
      const sections = jiraSections(current)
      const wantJira = anySection(sections)
      const wantGithub = current.showPullRequests
      const creds = wantJira ? await resolveJira(current) : null
      const [jira, github] = await Promise.allSettled([
        !wantJira
          ? Promise.resolve(null)
          : creds
            ? fetchJira(creds, current)
            : Promise.reject(new Error('Jira is not configured: set site, email and API token in settings, or export ATLASSIAN_SITE_NAME / ATLASSIAN_USER_EMAIL / ATLASSIAN_API_TOKEN')),
        wantGithub ? fetchGithub(current) : Promise.resolve(null),
      ])
      const next: WorkboardSnapshot = {
        version: 2,
        generatedAt: now,
        jira: jira.status === 'fulfilled' && jira.value === null
          ? { ok: true, enabled: false, items: [], mentions: [], configured: false, sections }
          : jira.status === 'fulfilled' && jira.value
          ? {
            ok: true,
            enabled: true,
            items: jira.value.items,
            fetchedAt: now,
            configured: true,
            authSource: creds?.source,
            site: creds?.baseUrl,
            mentions: jira.value.mentions,
            mentionError: jira.value.mentionError,
            sections: jira.value.sections,
            truncated: jira.value.truncated,
          }
          : {
            ok: false,
            items: prev?.jira.items ?? [],
            fetchedAt: prev?.jira.fetchedAt,
            error: errorText((jira as PromiseRejectedResult).reason),
            configured: creds !== null,
            authSource: creds?.source,
            site: creds?.baseUrl,
            mentions: prev?.jira.mentions ?? [],
            sections,
          },
        github: github.status === 'fulfilled' && github.value === null
          ? { ok: true, enabled: false, items: [] }
          : github.status === 'fulfilled' && github.value
          ? {
            ok: true,
            enabled: true,
            truncated: github.value.truncated,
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
            error: errorText((github as PromiseRejectedResult).reason),
          },
      }
      snapshot = next
      writeSnapshot(next)
      await notify(next)
      log(
        `Refresh done (${Date.now() - started}ms): Jira ${next.jira.enabled === false ? 'hidden' : next.jira.ok ? `${next.jira.items.length} issues, ${next.jira.mentions.length} mentions` : `failed - ${next.jira.error}`}; ` +
        `GitHub ${next.github.enabled === false ? 'hidden' : next.github.ok ? `${next.github.items.length} PRs` : `failed - ${next.github.error}`}`,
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

  /** The desktop pet writes pet-status.json ({ pid, visible }) when it starts and when it is shown or hidden. */
  const petStatus = (): PetStatus => {
    const installed = existsSync(join(homedir(), '.config', 'workboard-pet', 'config.json'))
    try {
      const status = JSON.parse(readFileSync(join(pluginDir, 'pet-status.json'), 'utf8')) as { pid?: unknown; visible?: unknown }
      let running = false
      if (typeof status.pid === 'number' && status.pid > 0) {
        try {
          process.kill(status.pid, 0)
          running = true
        } catch (error) {
          running = (error as { code?: string }).code === 'EPERM'
        }
      }
      return { installed, running, visible: running ? status.visible === true : undefined }
    } catch {
      return { installed, running: false }
    }
  }

  const releaseOverview = (): ReleaseOverview => {
    const state = readReleaseApprovalState(releaseStateFile)
    const cutoff = Date.now() - 5 * 86_400_000
    const key = (repo: string, prNumber: number): string => `${repo.toLowerCase()}#${prNumber}`
    const records = new Map((state?.records ?? []).map((record) => [key(record.repo, record.prNumber), record]))
    const items = [...(state?.recentReleases ?? [])]
    const present = new Set(items.map((item) => key(item.repo, item.prNumber)))
    for (const pr of state?.pendingPullRequests ?? []) {
      if (Date.parse(pr.mergedAt) < cutoff || present.has(pr.key)) continue
      items.push({ repo: pr.repo, prNumber: pr.number, prUrl: pr.url, version: pr.version, mergedAt: pr.mergedAt,
        status: 'waiting_action', approvals: [], cannotApprove: [] })
    }
    const normalized = items
      .filter((item) => Date.parse(item.mergedAt) >= cutoff)
      .map((item) => {
        const record = records.get(key(item.repo, item.prNumber))
        if (!record) return item
        const status: ReleaseOverview['items'][number]['status'] = record.status === 'completed' ? 'completed' : record.status === 'in_progress' ? 'in_progress' : 'queued'
        return { ...item, runId: record.runId, runUrl: record.url, status,
          conclusion: record.conclusion, createdAt: record.createdAt, updatedAt: record.completedAt ?? record.lastPollAt,
          approvals: record.approvals, cannotApprove: record.cannotApprove }
      })
      .sort((a, b) => Date.parse(b.updatedAt ?? b.createdAt ?? b.mergedAt) - Date.parse(a.updatedAt ?? a.createdAt ?? a.mergedAt))
    return { enabled: settings.releaseApprovalEnabled, windowDays: 5, lastDiscoveryAt: state?.lastDiscoveryAt, items: normalized }
  }

  const payload = (): DataPayload => ({
    snapshot, refreshing: refreshing !== null, settings: publicSettings(), pet: petStatus(), release: releaseOverview(),
  })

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
            // Only settings that change what is fetched trigger a refresh (not display-only or IM settings).
            const displayOnly = new Set<string>(DISPLAY_ONLY_SETTINGS)
            const sourceKey = (value: StoredSettings): string => JSON.stringify(
              Object.entries(value).filter(([key]) => !displayOnly.has(key) && !key.startsWith('im') && !key.startsWith('release')))
            const sourcesChanged = sourceKey(merged) !== sourceKey(settings)
            const imActivated = merged.imEnabled &&
              (!settings.imEnabled || merged.imBotId !== settings.imBotId || merged.imTargetId !== settings.imTargetId)
            settings = merged
            writeSettings(merged)
            if (sourcesChanged) void refresh(true)
            if (imActivated) void sendCurrentFailures()
            releaseWorker.poke()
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
      disposers.push(web.register({
        kind: 'exact',
        path: IM_API_PATH,
        handler: async (_req, res) => sendJson(res, 200, await imStatus()),
      }))
      disposers.push(web.register({
        kind: 'exact',
        path: IM_TEST_API_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') {
            res.setHeader('allow', 'POST')
            sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' })
            return
          }
          if (!dshIm) {
            sendJson(res, 200, { sent: false, error: 'DSH-IM is not loaded in this DSH' })
            return
          }
          try {
            // The draft from the settings form may be tested before it is saved.
            const body = JSON.parse((await readBody(req, 4 * 1024)) || '{}') as { botId?: unknown; targetId?: unknown }
            const botId = typeof body.botId === 'string' && body.botId.trim() ? body.botId.trim() : settings.imBotId
            const targetId = typeof body.targetId === 'string' && body.targetId.trim() ? body.targetId.trim() : settings.imTargetId
            if (!botId || !targetId) {
              sendJson(res, 200, { sent: false, error: 'Choose a bot and a target first' })
              return
            }
            const result = await dshIm.send(botId, targetId, testMessage(settings.language), { format: 'markdown', signal: AbortSignal.timeout(30_000) })
            sendJson(res, 200, { sent: result?.sent === true })
          } catch (error) {
            const code = (error as { code?: string }).code
            sendJson(res, 200, { sent: false, error: `${code ? `${code}: ` : ''}${errorText(error)}` })
          }
        },
      }))
      return () => {
        for (const dispose of disposers) dispose()
      }
    }, `${PLUGIN_ID}: http api`)
  })

  /* ─────────── Scheduled refresh + release approvals ─────────── */

  ctx.effect(() => releaseWorker.start(), `${PLUGIN_ID}: release approvals`)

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
