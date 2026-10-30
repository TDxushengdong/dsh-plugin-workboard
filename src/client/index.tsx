/**
 * @dsh-external/dsh-plugin-workboard — client half.
 *   - sidebar.footer.action: "Workboard" entry in the sidebar (badge = PRs with failing CI);
 *   - shell.overlay: full-screen board (Jira swimlanes + my PRs with CI status);
 *   - settings.section: Jira / GitHub configuration in the settings page.
 */
import { BoardOverlay, SettingsSection, SidebarAction, WORKBOARD_CSS } from './board'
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

export const inject = ['slots']

export function apply(ctx: ClientContext): void {
  const slots = ctx.get('slots') as SlotsService | undefined
  if (!slots) return
  const store = new WorkboardStore()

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
      label: () => 'Workboard',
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
      label: () => 'Workboard',
      inject: () => ({ store }),
    }, SettingsSection),
  )
}
