/**
 * @dsh-external/dsh-plugin-workboard — client half.
 *   - sidebar.footer.action: "Workboard" entry in the sidebar (badge = PRs with failing CI);
 *   - shell.overlay: full-screen board (Jira swimlanes + my PRs with CI status);
 *   - settings.section: Jira / GitHub configuration in the settings page.
 * All copy follows the DSH language (Settings > General); the language is also mirrored to the host settings,
 * so IM messages and the desktop pet use it.
 */
import { BoardOverlay, SettingsSection, SidebarAction, WORKBOARD_CSS } from './board'
import { currentLang, installLocale, tr, type LocaleService } from './i18n'
import { WorkboardStore } from './store'

interface SlotsService {
  inject(slot: string, factory: () => unknown): unknown
  register(options: {
    name: string
    id: string
    order?: number
    label?: () => string
    inject?: () => unknown
  }, component: unknown): unknown
}

interface ClientContext {
  effect(fn: () => (() => void) | void, label?: string): void
  get(name: string): unknown
}

const ID = '@dsh-external/dsh-plugin-workboard'

export const inject = ['slots', 'locale']

export function apply(ctx: ClientContext): void {
  const slots = ctx.get('slots') as SlotsService | undefined
  if (!slots) return
  const store = new WorkboardStore()

  const locale = ctx.get('locale') as LocaleService | undefined
  if (locale) {
    ctx.effect(() => installLocale(locale), `${ID}: dictionaries`)
    // Mirror the DSH language to the host (IM messages, desktop pet): on start, on every switch, and after loads.
    ctx.effect(() => {
      const sync = (): void => void store.syncLanguage(currentLang())
      const offLocale = locale.subscribe(sync)
      const offStore = store.subscribe(() => {
        const settings = store.getSnapshot().data?.settings
        if (settings && settings.language !== currentLang()) sync()
      })
      sync()
      return () => {
        offLocale()
        offStore()
      }
    }, `${ID}: language sync`)
  }

  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = `${ID}-style`
    style.textContent = WORKBOARD_CSS
    document.head.appendChild(style)
    return () => style.remove()
  }, `${ID}: style`)

  ctx.effect(() => store.start(), `${ID}: poller`)

  slots.inject('sidebar.footer.action', () =>
    slots.register({
      name: 'sidebar.footer.action',
      id: 'workboard',
      order: 5,
      label: () => tr('app.name'),
      inject: () => ({ store }),
    }, SidebarAction),
  )

  slots.inject('shell.overlay', () =>
    slots.register({
      name: 'shell.overlay',
      id: 'workboard',
      order: 5,
      inject: () => ({ store }),
    }, BoardOverlay),
  )

  slots.inject('settings.section', () =>
    slots.register({
      name: 'settings.section',
      id: 'workboard',
      order: 18,
      label: () => tr('app.name'),
      inject: () => ({ store }),
    }, SettingsSection),
  )
}
