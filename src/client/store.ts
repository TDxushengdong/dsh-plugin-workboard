/**
 * Client store: board visibility, data and settings persistence.
 * Data always comes from the host's same-origin API: the snapshot is polled every 30s while the board
 * is open and every 3 minutes while closed (to keep the sidebar badges current).
 * It also remembers when the board was last opened, so mentions newer than that count as unread.
 */
import {
  DATA_API_PATH,
  IM_API_PATH,
  IM_TEST_API_PATH,
  REFRESH_API_PATH,
  SETTINGS_API_PATH,
  type DataPayload,
  type ImStatus,
  type PublicSettings,
  type SettingsUpdate,
} from '../shared'
import { tr } from './i18n'

export interface StoreState {
  open: boolean
  settingsOpen: boolean
  loading: boolean
  refreshing: boolean
  saving: boolean
  data: DataPayload | null
  error?: string
  /** Mentions created after this time (ms) are unread; updated when the board is opened or closed. */
  mentionsSeenAt: number
  /** The seen time before the current opening, used to mark "New" mentions while the board is open. */
  previousSeenAt: number
}

const SEEN_KEY = 'dsh-plugin-workboard:mentions-seen-at'

function readSeenAt(): number {
  try {
    const value = Number(window.localStorage.getItem(SEEN_KEY))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function writeSeenAt(value: number): void {
  try {
    window.localStorage.setItem(SEEN_KEY, String(value))
  } catch {
    /* storage unavailable: unread state is only kept in memory */
  }
}

const OPEN_POLL_MS = 30_000
const IDLE_POLL_MS = 180_000
/** When the board opens, trigger a refresh if the snapshot is older than this. */
const STALE_ON_OPEN_MS = 90_000

export class WorkboardStore {
  private state: StoreState = (() => {
    const seen = readSeenAt()
    return {
      open: false, settingsOpen: false, loading: false, refreshing: false, saving: false, data: null,
      mentionsSeenAt: seen, previousSeenAt: seen,
    }
  })()
  private listeners = new Set<() => void>()
  private timer: number | undefined

  getSnapshot = (): StoreState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(patch: Partial<StoreState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  start(): () => void {
    void this.load()
    this.schedule()
    return () => window.clearTimeout(this.timer)
  }

  private schedule(): void {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      void this.load().finally(() => this.schedule())
    }, this.state.open ? OPEN_POLL_MS : IDLE_POLL_MS)
  }

  /** Mark every mention up to now as read. */
  private markMentionsSeen(previous = this.state.previousSeenAt): void {
    const now = Date.now()
    writeSeenAt(now)
    this.set({ mentionsSeenAt: now, previousSeenAt: previous })
  }

  open(): void {
    // Keep the old seen time for "New" markers while the board is open.
    this.markMentionsSeen(this.state.mentionsSeenAt)
    this.set({ open: true })
    this.schedule()
    void this.load().then(() => {
      const generated = this.state.data?.snapshot?.generatedAt
      const age = generated ? Date.now() - Date.parse(generated) : Infinity
      if (!(age < STALE_ON_OPEN_MS)) void this.refresh()
    })
  }

  close(): void {
    this.markMentionsSeen()
    this.set({ open: false, settingsOpen: false })
    this.schedule()
  }

  toggle(): void {
    if (this.state.open) this.close()
    else this.open()
  }

  toggleSettings(value?: boolean): void {
    this.set({ settingsOpen: value ?? !this.state.settingsOpen })
  }

  async load(): Promise<void> {
    if (this.state.loading) return
    this.set({ loading: true })
    try {
      const response = await fetch(DATA_API_PATH, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as DataPayload
      this.set({ data, loading: false, refreshing: this.state.refreshing || data.refreshing, error: undefined })
    } catch (error) {
      this.set({ loading: false, error: tr('error.backend', { error: error instanceof Error ? error.message : String(error) }) })
    }
  }

  async refresh(): Promise<void> {
    if (this.state.refreshing) return
    this.set({ refreshing: true })
    try {
      const response = await fetch(REFRESH_API_PATH, { method: 'POST' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as DataPayload
      this.set({ data, refreshing: false, error: undefined })
    } catch (error) {
      this.set({ refreshing: false, error: tr('error.refresh', { error: error instanceof Error ? error.message : String(error) }) })
    }
  }

  /** DSH-IM status and the bots / targets available for notifications. */
  async loadIm(): Promise<ImStatus | null> {
    try {
      const response = await fetch(IM_API_PATH, { cache: 'no-store' })
      return response.ok ? ((await response.json()) as ImStatus) : null
    } catch {
      return null
    }
  }

  /** Send a test message to the given (possibly unsaved) bot and target. */
  async testIm(botId: string, targetId: string): Promise<{ sent: boolean; error?: string }> {
    try {
      const response = await fetch(IM_TEST_API_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ botId, targetId }),
      })
      return (await response.json()) as { sent: boolean; error?: string }
    } catch (error) {
      return { sent: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async saveSettings(update: SettingsUpdate): Promise<boolean> {
    this.set({ saving: true })
    try {
      const response = await fetch(SETTINGS_API_PATH, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(update),
      })
      const body = (await response.json().catch(() => null)) as (PublicSettings & { message?: string }) | null
      if (!response.ok || !body) throw new Error(body?.message ?? `HTTP ${response.status}`)
      const data = this.state.data ?? { snapshot: null, refreshing: false, settings: body }
      this.set({ saving: false, data: { ...data, settings: body }, error: undefined })
      // The host refreshes after source-related settings change; follow up here.
      void this.refresh()
      return true
    } catch (error) {
      this.set({ saving: false, error: tr('error.save', { error: error instanceof Error ? error.message : String(error) }) })
      return false
    }
  }

  /**
   * Tell the host the DSH language, so IM messages and the desktop pet use it too. Silent: no refresh, no
   * saving state; it only writes when the host has a different value.
   */
  private syncingLanguage: string | null = null

  async syncLanguage(language: 'zh' | 'en'): Promise<void> {
    const settings = this.state.data?.settings
    if (!settings || settings.language === language || this.syncingLanguage === language) return
    this.syncingLanguage = language
    try {
      const response = await fetch(SETTINGS_API_PATH, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ language }),
      })
      if (!response.ok) return
      const body = (await response.json().catch(() => null)) as PublicSettings | null
      const data = this.state.data
      if (body && data) this.set({ data: { ...data, settings: body } })
    } catch {
      /* the host keeps its previous language; the next data load retries */
    } finally {
      this.syncingLanguage = null
    }
  }
}
