/**
 * Client store: board visibility, data and settings persistence.
 * Data always comes from the host's same-origin API: the snapshot is polled every 30s while the board
 * is open and every 3 minutes while closed (to keep the sidebar failure badge current).
 */
import {
  DATA_API_PATH,
  REFRESH_API_PATH,
  SETTINGS_API_PATH,
  type DataPayload,
  type PublicSettings,
  type SettingsUpdate,
} from '../shared'

export interface StoreState {
  open: boolean
  settingsOpen: boolean
  loading: boolean
  refreshing: boolean
  saving: boolean
  data: DataPayload | null
  error?: string
}

const OPEN_POLL_MS = 30_000
const IDLE_POLL_MS = 180_000
/** When the board opens, trigger a refresh if the snapshot is older than this. */
const STALE_ON_OPEN_MS = 90_000

export class WorkboardStore {
  private state: StoreState = { open: false, settingsOpen: false, loading: false, refreshing: false, saving: false, data: null }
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

  open(): void {
    this.set({ open: true })
    this.schedule()
    void this.load().then(() => {
      const generated = this.state.data?.snapshot?.generatedAt
      const age = generated ? Date.now() - Date.parse(generated) : Infinity
      if (!(age < STALE_ON_OPEN_MS)) void this.refresh()
    })
  }

  close(): void {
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
      this.set({ loading: false, error: `Cannot reach the plugin backend: ${error instanceof Error ? error.message : String(error)}` })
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
      this.set({ refreshing: false, error: `Refresh failed: ${error instanceof Error ? error.message : String(error)}` })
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
      this.set({ saving: false, error: `Save failed: ${error instanceof Error ? error.message : String(error)}` })
      return false
    }
  }
}
