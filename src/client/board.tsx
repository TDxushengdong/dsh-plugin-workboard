/**
 * Workboard UI: sidebar entry button, full-screen board (shell.overlay), settings form (in-board and settings page).
 */
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  DEFAULT_GITHUB_QUERY,
  DEFAULT_JQL,
  relativeTime,
  splitList,
  type CheckItem,
  type CiState,
  type JiraIssue,
  type PublicSettings,
  type PullRequest,
  type StatusCategory,
  type WorkboardSnapshot,
} from '../shared'
import type { WorkboardStore } from './store'

export const WORKBOARD_CSS = `
.wb-panel{position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#f6f7f9);color:var(--dsw-alias-label-primary,#1f2329);font-size:13px;line-height:1.5;animation:wb-in .14s ease-out}
@keyframes wb-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.wb-header{flex:none;display:flex;align-items:center;gap:12px;height:56px;padding:0 18px;border-bottom:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff)}
.wb-title{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:650;white-space:nowrap}
.wb-sub{font-size:12px;color:var(--wb-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wb-spacer{flex:1}
.wb-search{width:220px;font:inherit;font-size:12px;padding:6px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-base,#f6f7f9);color:inherit;outline:none}
.wb-search:focus{border-color:var(--dsw-alias-brand-primary,#3b6ef6)}
.wb-btn{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:12px;line-height:18px;padding:5px 11px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;cursor:pointer;white-space:nowrap}
.wb-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-btn:disabled{opacity:.55;cursor:not-allowed}
.wb-btn.primary{background:var(--dsw-alias-brand-primary,#3b6ef6);border-color:transparent;color:#fff}
.wb-btn.primary:hover{filter:brightness(1.06)}
.wb-btn.icon{padding:5px 7px}
.wb-btn.on{background:var(--dsw-alias-interactive-bg-active,#e8ebf0);font-weight:600}
.wb-body{flex:1;min-height:0;display:flex}
.wb-board{flex:1;min-width:0;display:flex;gap:14px;padding:16px 18px;overflow:hidden}
.wb-jira{flex:1;min-width:0;display:flex;flex-direction:column;border-radius:14px;background:var(--wb-lane-bg);border:1px solid var(--dsw-alias-border-l1,#e6e8ec);overflow:hidden}
.wb-lane.pr{flex:none;width:400px}
.wb-swim{flex:1;min-height:0;overflow:auto;display:grid;gap:8px 10px;padding:0 10px 14px;align-content:start}
.wb-col-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:7px;padding:8px 4px 6px;font-size:12px;font-weight:650;background:var(--wb-lane-bg);border-bottom:2px solid var(--wb-col-color,#8c96a5)}
.wb-col-head .wb-count{margin-left:auto;font-weight:600;font-size:11px;padding:0 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-active,#e8ebf0);color:var(--wb-muted)}
.wb-swim-head{grid-column:1 / -1;display:flex;align-items:center;gap:7px;margin-top:6px;padding:5px 6px;border:none;border-radius:8px;background:transparent;color:var(--wb-muted);font:inherit;font-size:11.5px;font-weight:650;text-transform:uppercase;letter-spacing:.04em;cursor:pointer;text-align:left}
.wb-swim-head:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-swim-head .chev{display:inline-block;transition:transform .12s}
.wb-swim-head.collapsed .chev{transform:rotate(-90deg)}
.wb-cell{display:flex;flex-direction:column;gap:8px;min-width:0}
.wb-sprint{font-size:11px;font-weight:600;padding:0 8px;line-height:18px;border-radius:999px;color:var(--dsw-alias-brand-primary,#3b6ef6);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b6ef6) 10%,transparent)}
.wb-lane{display:flex;flex-direction:column;min-height:0;border-radius:14px;background:var(--wb-lane-bg);border:1px solid var(--dsw-alias-border-l1,#e6e8ec)}
.wb-lane-head{flex:none;display:flex;align-items:center;gap:8px;padding:11px 12px 9px;font-weight:650;font-size:12.5px}
.wb-lane-head .wb-count{margin-left:auto;font-weight:600;font-size:11px;padding:0 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-active,#e8ebf0);color:var(--wb-muted)}
.wb-lane-dot{width:8px;height:8px;border-radius:50%}
.wb-lane-list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:2px 10px 12px}
.wb-card{display:flex;flex-direction:column;gap:6px;padding:10px 11px;border-radius:11px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,#e1e4e8);box-shadow:0 1px 2px rgba(0,0,0,.04)}
.wb-card:hover{border-color:var(--dsw-alias-border-l3,#b9bfc8)}
.wb-card.hl{outline:2px solid var(--dsw-alias-brand-primary,#3b6ef6);outline-offset:1px}
.wb-card.fail{border-left:3px solid var(--wb-fail)}
.wb-row{display:flex;align-items:center;gap:6px;min-width:0}
.wb-key{font-size:11.5px;font-weight:650;color:var(--wb-muted);text-decoration:none;font-variant-numeric:tabular-nums;white-space:nowrap}
.wb-key:hover{color:var(--dsw-alias-brand-primary,#3b6ef6);text-decoration:underline}
.wb-summary{margin:0;font-size:13px;line-height:1.45;color:inherit;text-decoration:none;word-break:break-word;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
a.wb-summary:hover{text-decoration:underline}
.wb-ico{width:14px;height:14px;flex:none}
.wb-pill{flex:none;font-size:10.5px;line-height:17px;padding:0 7px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);color:var(--wb-muted);white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis}
.wb-pill.ok{color:var(--wb-ok);border-color:color-mix(in srgb,var(--wb-ok) 35%,transparent);background:color-mix(in srgb,var(--wb-ok) 8%,transparent)}
.wb-pill.bad{color:var(--wb-fail);border-color:color-mix(in srgb,var(--wb-fail) 35%,transparent);background:color-mix(in srgb,var(--wb-fail) 8%,transparent)}
.wb-pill.warn{color:var(--wb-warn);border-color:color-mix(in srgb,var(--wb-warn) 40%,transparent);background:color-mix(in srgb,var(--wb-warn) 9%,transparent)}
.wb-pill.info{color:var(--dsw-alias-brand-primary,#3b6ef6);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b6ef6) 35%,transparent)}
a.wb-pill{text-decoration:none;cursor:pointer}
a.wb-pill:hover{text-decoration:underline}
.wb-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--wb-muted)}
.wb-linked{display:flex;flex-direction:column;gap:3px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l2,#e1e4e8)}
.wb-linked a{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--wb-muted);text-decoration:none;min-width:0}
.wb-linked a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-linked a:hover{color:inherit}
.wb-ci{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:none}
.wb-checks-btn{display:inline-flex;align-items:center;gap:8px;font:inherit;font-size:11px;padding:2px 7px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#e1e4e8);background:transparent;color:var(--wb-muted);cursor:pointer;font-variant-numeric:tabular-nums}
.wb-checks-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-checks-btn b{font-weight:600}
.wb-checks{display:flex;flex-direction:column;gap:2px;max-height:220px;overflow:auto;padding:4px 0 0}
.wb-check{display:flex;align-items:center;gap:6px;font-size:11.5px;color:inherit;text-decoration:none;padding:2px 4px;border-radius:5px;min-width:0}
.wb-check span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a.wb-check:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-banner{display:flex;align-items:flex-start;gap:8px;margin:0 10px 8px;padding:8px 10px;border-radius:9px;font-size:12px;line-height:1.5;word-break:break-word}
.wb-banner.err{color:var(--wb-fail);background:color-mix(in srgb,var(--wb-fail) 8%,transparent);border:1px solid color-mix(in srgb,var(--wb-fail) 30%,transparent)}
.wb-banner.hint{color:var(--wb-muted);background:var(--dsw-alias-bg-layer-1,#fff);border:1px dashed var(--dsw-alias-border-l2,#d9dce1)}
.wb-banner button{margin-left:auto}
.wb-empty{padding:18px 8px;text-align:center;font-size:12px;color:var(--wb-muted)}
.wb-group-label{font-size:11px;font-weight:600;color:var(--wb-muted);padding:6px 2px 0;display:flex;align-items:center;gap:6px}
.wb-drawer{flex:none;width:400px;max-width:90vw;border-left:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff);overflow:auto;padding:18px}
.wb-form{display:flex;flex-direction:column;gap:14px;max-width:640px}
.wb-form h4{margin:4px 0 -4px;font-size:13px;font-weight:650;display:flex;align-items:center;gap:6px}
.wb-field{display:flex;flex-direction:column;gap:5px}
.wb-field label{font-size:12px;font-weight:600}
.wb-field small{font-size:11.5px;color:var(--wb-muted);line-height:1.5}
.wb-field small a{color:var(--dsw-alias-brand-primary,#3b6ef6)}
.wb-input{font:inherit;font-size:12.5px;padding:7px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-base,#f6f7f9);color:inherit;outline:none;width:100%;box-sizing:border-box}
textarea.wb-input{resize:vertical;min-height:58px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.wb-input:focus{border-color:var(--dsw-alias-brand-primary,#3b6ef6)}
.wb-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.wb-check-label{display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer}
.wb-muted-note{font-size:11.5px;line-height:1.55;color:var(--wb-muted)}
.wb-err-text{color:var(--wb-fail);font-size:12px}
.wb-spin{animation:wb-rot .8s linear infinite}
@keyframes wb-rot{to{transform:rotate(360deg)}}
.wb-root-vars{--wb-muted:color-mix(in srgb,var(--dsw-alias-label-primary,#1f2329) 62%,transparent);--wb-ok:var(--dsw-alias-state-success-primary,#2f9e62);--wb-fail:var(--dsw-alias-state-error-primary,#e5484d);--wb-warn:#d4880f;--wb-pending:#d4a10f;--wb-lane-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 55%,var(--dsw-alias-bg-base,#f6f7f9))}
.wb-sidebar-action{flex:none;display:flex;align-items:center;gap:8px;width:calc(100% + 8px);height:34px;margin:4px -4px 4px;padding:6px 2px 6px 10px;box-sizing:border-box;border:none;border-radius:12px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;position:relative}
.wb-sidebar-action:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}
.wb-sidebar-action.rail{width:36px;height:36px;margin:8px 0 10px;justify-content:center;gap:0;padding:0;border-radius:50%}
.wb-sidebar-action.active{color:var(--dsw-alias-brand-primary,#3b6ef6);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b6ef6) 12%,transparent)}
.wb-badge{min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:var(--dsw-alias-state-error-primary,#e5484d);color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center}
.wb-sidebar-action:not(.rail) .wb-badge{margin-left:auto;margin-right:8px}
.wb-sidebar-action.rail .wb-badge{position:absolute;top:-2px;right:-4px}
@media (max-width:1100px){.wb-lane.pr{width:320px}.wb-search{width:150px}}
`

/* ─────────────────────────── Icons ─────────────────────────── */

function Svg(props: { size?: number; children: ReactNode; className?: string; color?: string }): JSX.Element {
  const size = props.size ?? 16
  return (
    <svg className={props.className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={props.color ?? 'currentColor'}
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {props.children}
    </svg>
  )
}
const IconBoard = (p: { size?: number }) => (
  <Svg size={p.size}><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M9 3v18M15 3v18" /><path d="M5.5 7h1.5M11 7h2M17 7h1.5M11 11h2" /></Svg>
)
const IconRefresh = (p: { spin?: boolean }) => (
  <Svg size={14} className={p.spin ? 'wb-spin' : undefined}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></Svg>
)
const IconGear = () => (
  <Svg size={14}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></Svg>
)
const IconClose = () => (<Svg size={15}><path d="M18 6 6 18M6 6l12 12" /></Svg>)
const IconPr = (p: { size?: number }) => (
  <Svg size={p.size ?? 14}><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M6 8.5v7M18 15.5V9a3 3 0 0 0-3-3h-4" /><path d="m13 3.5-2.5 2.5L13 8.5" /></Svg>
)
const IconJira = () => (
  <Svg size={14}><path d="M12 3 3 12l9 9 9-9-9-9z" /><path d="m12 8-4 4 4 4 4-4-4-4z" /></Svg>
)

function CiIcon(props: { state: CiState | CheckItem['state']; size?: number }): JSX.Element {
  const size = props.size ?? 14
  switch (props.state) {
    case 'success':
      return <span className="wb-ci" title="CI passed"><Svg size={size} color="var(--wb-ok)"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></Svg></span>
    case 'failure':
    case 'error':
      return <span className="wb-ci" title="CI failed"><Svg size={size} color="var(--wb-fail)"><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></Svg></span>
    case 'pending':
      return <span className="wb-ci" title="CI running"><Svg size={size} color="var(--wb-pending)" className="wb-spin"><path d="M12 3a9 9 0 1 0 9 9" /></Svg></span>
    case 'skipped':
    case 'neutral':
      return <span className="wb-ci" title="Skipped / neutral"><Svg size={size} color="var(--wb-muted)"><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></Svg></span>
    default:
      return <span className="wb-ci" title="No CI"><Svg size={size} color="var(--wb-muted)"><circle cx="12" cy="12" r="9" strokeDasharray="3 3" /></Svg></span>
  }
}

/* ─────────────────────────── Helpers ─────────────────────────── */

const CATEGORY_COLOR: Record<StatusCategory, string> = { new: '#8c96a5', indeterminate: '#3b6ef6', done: '#2f9e62' }
const CATEGORY_RANK: Record<StatusCategory, number> = { new: 0, indeterminate: 1, done: 2 }
/** Typical workflow order (normalized status names); unknown statuses keep their first-seen order. */
const STATUS_ORDER = [
  'backlog', 'todo', 'open', 'selectedfordevelopment', 'readyfordev', 'readyfordevelopment',
  'inprogress', 'indevelopment', 'blocked', 'onhold', 'pendingcustomer', 'waitingforcustomer',
  'reviewneeded', 'inreview', 'codereview', 'review', 'qa', 'inqa', 'testing', 'readyforqa',
  'readyfordeploy', 'readyforrelease', 'readyforproduction', 'deployed',
]
const DONE_COLUMN = '__done'

interface StatusColumn {
  id: string
  label: string
  category: StatusCategory
}

const normalizeStatus = (status: string): string => status.toLowerCase().replace(/[^a-z0-9]/g, '')
const columnIdOf = (issue: JiraIssue): string => (issue.statusCategory === 'done' ? DONE_COLUMN : normalizeStatus(issue.status))

/** One column per actual status (To Do / To-Do merged); all done statuses share one "Done" column. */
function buildColumns(issues: JiraIssue[]): StatusColumn[] {
  const columns = new Map<string, StatusColumn & { seen: number }>()
  issues.forEach((issue, index) => {
    const id = columnIdOf(issue)
    if (columns.has(id)) return
    columns.set(id, {
      id,
      label: id === DONE_COLUMN ? 'Done (7d)' : issue.status,
      category: issue.statusCategory,
      seen: index,
    })
  })
  const rank = (id: string): number => {
    const index = STATUS_ORDER.indexOf(id)
    return index === -1 ? STATUS_ORDER.length : index
  }
  return [...columns.values()].sort((a, b) =>
    CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category] || rank(a.id) - rank(b.id) || a.seen - b.seen)
}

const PR_GROUPS: Array<{ key: CiState; label: string }> = [
  { key: 'failure', label: 'CI failing' },
  { key: 'pending', label: 'CI running' },
  { key: 'success', label: 'CI passing' },
  { key: 'none', label: 'No CI' },
]

function useStore(store: WorkboardStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

function useNowTick(ms = 30_000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return now
}

function titlebarInset(): number {
  try {
    const controls = (navigator as Navigator & { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay
    if (!controls || !controls.visible) return 0
    const rect = controls.getTitlebarAreaRect()
    return Math.max(0, rect.y + rect.height)
  } catch {
    return 0
  }
}

function reviewPill(pr: PullRequest): JSX.Element | null {
  if (pr.isDraft) return <span className="wb-pill">Draft</span>
  switch (pr.reviewDecision) {
    case 'APPROVED': return <span className="wb-pill ok">Approved{pr.approvals > 1 ? ` x${pr.approvals}` : ''}</span>
    case 'CHANGES_REQUESTED': return <span className="wb-pill bad">Changes requested</span>
    case 'REVIEW_REQUIRED': return <span className="wb-pill warn">Review required</span>
    default: return pr.approvals > 0 ? <span className="wb-pill ok">Approved x{pr.approvals}</span> : null
  }
}

function matches(filter: string, ...texts: Array<string | undefined>): boolean {
  if (!filter) return true
  const needle = filter.toLowerCase()
  return texts.some((t) => t?.toLowerCase().includes(needle))
}

/* ─────────────────────────── Sidebar entry ─────────────────────────── */

export function SidebarAction(props: { store: WorkboardStore; wide?: boolean }): JSX.Element {
  const state = useStore(props.store)
  const failing = state.data?.snapshot?.github.items.filter((pr) => pr.ciState === 'failure').length ?? 0
  const className = ['wb-sidebar-action', props.wide ? '' : 'rail', state.open ? 'active' : ''].filter(Boolean).join(' ')
  return (
    <button type="button" className={className} onClick={() => props.store.toggle()} title="Workboard (Jira + GitHub PRs)" aria-label="Workboard">
      <IconBoard size={props.wide ? 16 : 18} />
      {props.wide ? <span>Workboard</span> : null}
      {failing > 0 ? <span className="wb-badge" title={`${failing} PR(s) with failing CI`}>{failing}</span> : null}
    </button>
  )
}

/* ─────────────────────────── Board ─────────────────────────── */

export function BoardOverlay(props: { store: WorkboardStore }): JSX.Element | null {
  const state = useStore(props.store)
  if (!state.open) return null
  return <Board store={props.store} />
}

function Board(props: { store: WorkboardStore }): JSX.Element {
  const { store } = props
  const state = useStore(store)
  const now = useNowTick()
  const [filter, setFilter] = useState('')
  const [onlyAttention, setOnlyAttention] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      if (store.getSnapshot().settingsOpen) store.toggleSettings(false)
      else store.close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])

  const snapshot = state.data?.snapshot ?? null
  const settings = state.data?.settings
  const jira = snapshot?.jira
  const github = snapshot?.github

  const prsByKey = useMemo(() => {
    const map = new Map<string, PullRequest[]>()
    for (const pr of github?.items ?? []) {
      for (const key of pr.jiraKeys) map.set(key, [...(map.get(key) ?? []), pr])
    }
    return map
  }, [github])

  const jiraKeys = useMemo(() => new Set((jira?.items ?? []).map((i) => i.key)), [jira])

  const issues = (jira?.items ?? []).filter((issue) => {
    const linked = prsByKey.get(issue.key) ?? []
    if (onlyAttention && !linked.some((pr) => pr.ciState === 'failure' || pr.reviewDecision === 'CHANGES_REQUESTED')) return false
    return matches(filter, issue.key, issue.summary, issue.status, issue.project, ...linked.map((pr) => pr.title))
  })
  const prs = (github?.items ?? []).filter((pr) => {
    if (onlyAttention && !(pr.ciState === 'failure' || pr.reviewDecision === 'CHANGES_REQUESTED' || pr.mergeable === 'CONFLICTING')) return false
    return matches(filter, pr.title, pr.repo, pr.branch, String(pr.number), ...pr.jiraKeys)
  })

  const columns = buildColumns(issues)
  const separate = splitList(settings?.separateProjects ?? '').map((p) => p.toUpperCase())
  const groups = [
    { id: '__main', label: 'My work', issues: issues.filter((i) => !separate.includes(i.project.toUpperCase())) },
    ...separate.map((project) => ({ id: project, label: project, issues: issues.filter((i) => i.project.toUpperCase() === project) })),
  ].filter((group, index) => index === 0 || group.issues.length > 0)
  const toggleGroup = (id: string): void =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const failing = (github?.items ?? []).filter((pr) => pr.ciState === 'failure').length

  const focusKey = (key: string): void => {
    setHighlight(key)
    document.getElementById(`wb-issue-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => setHighlight((cur) => (cur === key ? null : cur)), 2400)
  }

  const inset = titlebarInset()

  return (
    <div className="wb-panel wb-root-vars" style={{ top: inset }} role="dialog" aria-label="Workboard">
      <div className="wb-header">
        <div className="wb-title"><IconBoard size={18} />Workboard</div>
        <div className="wb-sub">
          {snapshot ? `Updated ${relativeTime(snapshot.generatedAt, now)}` : 'Not fetched yet'}
          {github?.login ? ` · @${github.login}` : ''}
          {failing > 0 ? ` · ${failing} PR(s) failing CI` : ''}
        </div>
        <div className="wb-spacer" />
        <input className="wb-search" placeholder="Filter: key / title / repo..." value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" className={`wb-btn${onlyAttention ? ' on' : ''}`} onClick={() => setOnlyAttention((v) => !v)} title="Only CI failures, requested changes or conflicts">
          Needs attention
        </button>
        <button type="button" className="wb-btn" disabled={state.refreshing} onClick={() => void store.refresh()}>
          <IconRefresh spin={state.refreshing} />{state.refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
        <button type="button" className={`wb-btn icon${state.settingsOpen ? ' on' : ''}`} title="Settings" onClick={() => store.toggleSettings()}><IconGear /></button>
        <button type="button" className="wb-btn icon" title="Close (Esc)" onClick={() => store.close()}><IconClose /></button>
      </div>
      {state.error ? <div className="wb-banner err" style={{ margin: '10px 18px 0' }}>{state.error}</div> : null}
      <div className="wb-body">
        <div className="wb-board">
          <section className="wb-jira">
            <div className="wb-lane-head">
              <IconJira />Jira
              {(jira?.activeSprints ?? []).map((name) => <span key={name} className="wb-sprint" title="Active sprint">{name}</span>)}
              {jira?.hidden ? <span className="wb-pill" title="Hidden by issue type or canceled status (see settings)">{jira.hidden} hidden</span> : null}
              <span className="wb-count">{issues.length}</span>
            </div>
            <JiraBanner store={store} jira={jira} settings={settings} />
            {columns.length === 0 ? (
              <div className="wb-empty">{jira?.configured === false ? '-' : snapshot ? 'No matching issues' : 'Fetching...'}</div>
            ) : (
              <div className="wb-swim" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(220px, 1fr))` }}>
                {columns.map((column) => (
                  <div key={column.id} className="wb-col-head" style={{ ['--wb-col-color' as string]: CATEGORY_COLOR[column.category] }}>
                    {column.label}
                    <span className="wb-count">{issues.filter((i) => columnIdOf(i) === column.id).length}</span>
                  </div>
                ))}
                {groups.map((group) => {
                  const isCollapsed = collapsedGroups.has(group.id)
                  return (
                    <Fragment key={group.id}>
                      {groups.length > 1 ? (
                        <button type="button" className={`wb-swim-head${isCollapsed ? ' collapsed' : ''}`} onClick={() => toggleGroup(group.id)}>
                          <span className="chev">▾</span>{group.label}<span>· {group.issues.length}</span>
                        </button>
                      ) : null}
                      {isCollapsed ? null : columns.map((column) => (
                        <div key={`${group.id}-${column.id}`} className="wb-cell">
                          {group.issues.filter((i) => columnIdOf(i) === column.id).map((issue) => (
                            <IssueCard key={issue.key} issue={issue} prs={prsByKey.get(issue.key) ?? []} highlight={highlight === issue.key} now={now} />
                          ))}
                        </div>
                      ))}
                    </Fragment>
                  )
                })}
              </div>
            )}
          </section>
          <section className="wb-lane pr">
            <div className="wb-lane-head">
              <span className="wb-lane-dot" style={{ background: '#8250df' }} />
              <IconPr />My pull requests
              {settings && settings.prActiveDays > 0 ? <span className="wb-pill" title="Only PRs updated within this window">last {settings.prActiveDays}d</span> : null}
              <span className="wb-count">{prs.length}</span>
            </div>
            {github && !github.ok ? (
              <div className="wb-banner err">GitHub fetch failed: {github.error}{github.fetchedAt ? ` (showing data from ${relativeTime(github.fetchedAt, now)})` : ''}</div>
            ) : null}
            <div className="wb-lane-list">
              {PR_GROUPS.map((group) => {
                const items = prs.filter((pr) => pr.ciState === group.key)
                if (items.length === 0) return null
                return (
                  <div key={group.key} style={{ display: 'contents' }}>
                    <div className="wb-group-label"><CiIcon state={group.key} size={12} />{group.label} · {items.length}</div>
                    {items.map((pr) => (
                      <PrCard key={pr.id} pr={pr} now={now} jiraBase={settings?.jiraBaseUrl} jiraKeys={jiraKeys} onFocusKey={focusKey} />
                    ))}
                  </div>
                )
              })}
              {prs.length === 0 ? <div className="wb-empty">{snapshot ? 'No matching PRs' : state.refreshing ? 'Fetching...' : 'No data yet, click Refresh'}</div> : null}
            </div>
          </section>
        </div>
        {state.settingsOpen ? (
          <aside className="wb-drawer">
            <SettingsForm store={store} />
          </aside>
        ) : null}
      </div>
    </div>
  )
}

function JiraBanner(props: {
  store: WorkboardStore
  jira: WorkboardSnapshot['jira'] | undefined
  settings: PublicSettings | undefined
}): JSX.Element | null {
  const { jira, settings, store } = props
  if (jira ? jira.configured === false : settings && (!settings.hasJiraToken || !settings.jiraEmail || !settings.jiraBaseUrl)) {
    return (
      <div className="wb-banner hint">
        <span>Jira is not configured. Set it in settings or export the ATLASSIAN_* variables in your shell.</span>
        <button type="button" className="wb-btn" onClick={() => store.toggleSettings(true)}>Configure</button>
      </div>
    )
  }
  if (jira && !jira.ok) {
    return <div className="wb-banner err">Jira fetch failed: {jira.error}</div>
  }
  return null
}

function IssueCard(props: { issue: JiraIssue; prs: PullRequest[]; highlight: boolean; now: number }): JSX.Element {
  const { issue, prs } = props
  const failing = prs.some((pr) => pr.ciState === 'failure')
  return (
    <article id={`wb-issue-${issue.key}`} className={`wb-card${props.highlight ? ' hl' : ''}${failing ? ' fail' : ''}`}>
      <div className="wb-row">
        {issue.issueTypeIcon ? <img className="wb-ico" src={issue.issueTypeIcon} alt={issue.issueType} title={issue.issueType} /> : null}
        <a className="wb-key" href={issue.url} target="_blank" rel="noreferrer">{issue.key}</a>
        <span className="wb-spacer" />
        {issue.priorityIcon ? <img className="wb-ico" src={issue.priorityIcon} alt={issue.priority} title={`Priority: ${issue.priority}`} /> : null}
      </div>
      <a className="wb-summary" href={issue.url} target="_blank" rel="noreferrer">{issue.summary}</a>
      <div className="wb-meta">
        <span className={`wb-pill${issue.statusCategory === 'indeterminate' ? ' info' : issue.statusCategory === 'done' ? ' ok' : ''}`}>{issue.status}</span>
        <span>{relativeTime(issue.updated, props.now)}</span>
      </div>
      {prs.length > 0 ? (
        <div className="wb-linked">
          {prs.map((pr) => (
            <a key={pr.id} href={pr.url} target="_blank" rel="noreferrer" title={pr.title}>
              <CiIcon state={pr.ciState} size={13} />
              <span>{pr.repo.split('/')[1]}#{pr.number}</span>
              {reviewPill(pr)}
            </a>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function PrCard(props: {
  pr: PullRequest
  now: number
  jiraBase?: string
  jiraKeys: Set<string>
  onFocusKey: (key: string) => void
}): JSX.Element {
  const { pr } = props
  const [expanded, setExpanded] = useState(pr.ciState === 'failure')
  const counts = { success: 0, failure: 0, pending: 0, other: 0 }
  for (const check of pr.checks) {
    if (check.state === 'success') counts.success += 1
    else if (check.state === 'failure' || check.state === 'error') counts.failure += 1
    else if (check.state === 'pending') counts.pending += 1
    else counts.other += 1
  }
  const visibleChecks = expanded ? pr.checks.filter((c) => c.state !== 'skipped') : []
  return (
    <article className={`wb-card${pr.ciState === 'failure' ? ' fail' : ''}`}>
      <div className="wb-row">
        <CiIcon state={pr.ciState} />
        <a className="wb-key" href={pr.url} target="_blank" rel="noreferrer" title={pr.repo}>{pr.repo.split('/')[1]}#{pr.number}</a>
        <span className="wb-spacer" style={{ flex: 1 }} />
        <span className="wb-meta">{relativeTime(pr.updatedAt, props.now)}</span>
      </div>
      <a className="wb-summary" href={pr.url} target="_blank" rel="noreferrer">{pr.title}</a>
      <div className="wb-meta">
        {reviewPill(pr)}
        {pr.mergeable === 'CONFLICTING' ? <span className="wb-pill bad">Conflicts</span> : null}
        {pr.mergeStateStatus === 'BEHIND' ? <span className="wb-pill warn">Behind base</span> : null}
        {pr.jiraKeys.map((key) =>
          props.jiraKeys.has(key) ? (
            <a key={key} className="wb-pill info" onClick={() => props.onFocusKey(key)} title="Locate on the board">{key}</a>
          ) : (
            <a key={key} className="wb-pill" href={props.jiraBase ? `${props.jiraBase}/browse/${key}` : undefined} target="_blank" rel="noreferrer">{key}</a>
          ),
        )}
        <span title="Lines changed">+{pr.additions} −{pr.deletions}</span>
        {pr.comments > 0 ? <span>{pr.comments} comments</span> : null}
      </div>
      {pr.checks.length > 0 ? (
        <div>
          <button type="button" className="wb-checks-btn" onClick={() => setExpanded((v) => !v)} title="Expand / collapse checks">
            {counts.failure > 0 ? <b style={{ color: 'var(--wb-fail)' }}>✗ {counts.failure}</b> : null}
            {counts.pending > 0 ? <b style={{ color: 'var(--wb-pending)' }}>● {counts.pending}</b> : null}
            <b style={{ color: 'var(--wb-ok)' }}>✓ {counts.success}</b>
            {counts.other > 0 ? <span>– {counts.other}</span> : null}
            <span>{expanded ? 'hide' : 'checks'}</span>
          </button>
          {visibleChecks.length > 0 ? (
            <div className="wb-checks">
              {visibleChecks.map((check, i) =>
                check.url ? (
                  <a key={`${check.name}-${i}`} className="wb-check" href={check.url} target="_blank" rel="noreferrer" title={check.name}>
                    <CiIcon state={check.state} size={12} /><span>{check.name}</span>
                  </a>
                ) : (
                  <div key={`${check.name}-${i}`} className="wb-check" title={check.name}>
                    <CiIcon state={check.state} size={12} /><span>{check.name}</span>
                  </div>
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/* ─────────────────────────── Settings ─────────────────────────── */

export function SettingsForm(props: { store: WorkboardStore }): JSX.Element {
  const { store } = props
  const state = useStore(store)
  const current = state.data?.settings
  const [draft, setDraft] = useState(() => ({
    jiraBaseUrl: current?.jiraBaseUrl ?? '',
    jiraEmail: current?.jiraEmail ?? '',
    jql: current?.jql ?? DEFAULT_JQL,
    githubQuery: current?.githubQuery ?? DEFAULT_GITHUB_QUERY,
    prActiveDays: current?.prActiveDays ?? 7,
    separateProjects: current?.separateProjects ?? '',
    hiddenIssueTypes: current?.hiddenIssueTypes ?? 'Epic',
    autoRefresh: current?.autoRefresh ?? true,
    refreshMinutes: current?.refreshMinutes ?? 5,
  }))
  const [jiraToken, setJiraToken] = useState('')
  const [githubToken, setGithubToken] = useState('')
  const [saved, setSaved] = useState(false)
  const [hydrated, setHydrated] = useState(Boolean(current))

  useEffect(() => {
    if (!state.data && !state.loading) void store.load()
  }, [store, state.data, state.loading])

  // Copy server settings into the draft once they first arrive.
  useEffect(() => {
    if (hydrated || !current) return
    setDraft({
      jiraBaseUrl: current.jiraBaseUrl,
      jiraEmail: current.jiraEmail,
      jql: current.jql,
      githubQuery: current.githubQuery,
      prActiveDays: current.prActiveDays,
      separateProjects: current.separateProjects,
      hiddenIssueTypes: current.hiddenIssueTypes,
      autoRefresh: current.autoRefresh,
      refreshMinutes: current.refreshMinutes,
    })
    setHydrated(true)
  }, [current, hydrated])

  const save = async (): Promise<void> => {
    const ok = await store.saveSettings({ ...draft, jiraToken: jiraToken || undefined, githubToken: githubToken || undefined })
    if (ok) {
      setJiraToken('')
      setGithubToken('')
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    }
  }

  const github = state.data?.snapshot?.github
  const jiraSnap = state.data?.snapshot?.jira
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]): void => setDraft((d) => ({ ...d, [key]: value }))

  return (
    <div className="wb-form wb-root-vars">
      <h4><IconJira />Jira</h4>
      <small className="wb-muted-note">
        Empty fields fall back to <code>ATLASSIAN_SITE_NAME</code> / <code>ATLASSIAN_USER_EMAIL</code> / <code>ATLASSIAN_API_TOKEN</code>
        (or <code>JIRA_URL</code> / <code>JIRA_USERNAME</code> / <code>JIRA_API_TOKEN</code>), read from the app environment or your login shell.
        {jiraSnap?.authSource ? <> Current source: <b>{jiraSnap.authSource}</b>{jiraSnap.site ? <> ({jiraSnap.site})</> : null}.</> : null}
      </small>
      <div className="wb-field">
        <label>Site URL</label>
        <input className="wb-input" value={draft.jiraBaseUrl} onChange={(e) => set('jiraBaseUrl', e.target.value)} placeholder="https://your-domain.atlassian.net" />
      </div>
      <div className="wb-field">
        <label>Account email</label>
        <input className="wb-input" value={draft.jiraEmail} onChange={(e) => set('jiraEmail', e.target.value)} placeholder="you@example.com" />
      </div>
      <div className="wb-field">
        <label>API token {current?.hasJiraToken ? <span className="wb-pill ok" style={{ marginLeft: 6 }}>Saved</span> : null}</label>
        <input className="wb-input" type="password" autoComplete="off" value={jiraToken} onChange={(e) => setJiraToken(e.target.value)}
          placeholder={current?.hasJiraToken ? 'Leave empty to keep the saved token' : 'Paste an Atlassian API token'} />
        <small>
          Create one at <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">id.atlassian.com - API tokens</a>.
          Stored only on this machine in the DSH data directory (plugins/dsh-plugin-workboard/settings.json, mode 600) and never sent back to the browser.
          {current?.hasJiraToken ? (
            <> <a href="#" onClick={(e) => { e.preventDefault(); void store.saveSettings({ clearJiraToken: true }) }}>Clear token</a></>
          ) : null}
        </small>
      </div>
      <div className="wb-field">
        <label>JQL</label>
        <textarea className="wb-input" value={draft.jql} onChange={(e) => set('jql', e.target.value)} />
        <small>Default: my issues in open sprints or in progress, plus work completed in the last 7 days. <a href="#" onClick={(e) => { e.preventDefault(); set('jql', DEFAULT_JQL) }}>Reset to default</a></small>
      </div>
      <div className="wb-field">
        <label>Separate swimlanes</label>
        <input className="wb-input" value={draft.separateProjects} onChange={(e) => set('separateProjects', e.target.value)} placeholder="Project keys, e.g. OPS, CHG" />
        <small>Issues from these projects get their own collapsible swimlane instead of mixing with your work.</small>
      </div>
      <div className="wb-field">
        <label>Hidden issue types</label>
        <input className="wb-input" value={draft.hiddenIssueTypes} onChange={(e) => set('hiddenIssueTypes', e.target.value)} placeholder="e.g. Epic, Sub-task" />
        <small>Comma-separated. Canceled issues are always hidden.</small>
      </div>

      <h4 style={{ marginTop: 10 }}><IconPr />GitHub</h4>
      <div className="wb-field">
        <label>PR search query</label>
        <textarea className="wb-input" value={draft.githubQuery} onChange={(e) => set('githubQuery', e.target.value)} />
        <small>GitHub search syntax, e.g. append <code>org:your-org</code> or <code>review-requested:@me</code>. <a href="#" onClick={(e) => { e.preventDefault(); set('githubQuery', DEFAULT_GITHUB_QUERY) }}>Reset to default</a></small>
      </div>
      <div className="wb-field">
        <label>Active window</label>
        <div className="wb-inline">
          <span>Only PRs updated in the last</span>
          <input className="wb-input" style={{ width: 70 }} type="number" min={0} max={365} value={draft.prActiveDays}
            onChange={(e) => set('prActiveDays', Number(e.target.value))} />
          <span>days</span>
        </div>
        <small>Updates include pushes, comments and reviews. 0 = no limit. Ignored when the query already contains <code>updated:</code>.</small>
      </div>
      <div className="wb-field">
        <label>Personal access token (optional){current?.hasGithubToken ? <span className="wb-pill ok" style={{ marginLeft: 6 }}>Saved</span> : null}</label>
        <input className="wb-input" type="password" autoComplete="off" value={githubToken} onChange={(e) => setGithubToken(e.target.value)}
          placeholder={current?.hasGithubToken ? 'Leave empty to keep the saved token' : 'Leave empty to use the gh CLI login'} />
        <small>
          Current auth source: {github?.tokenSource ?? (github?.ok === false ? 'unavailable' : '-')}.
          {current?.hasGithubToken ? (
            <> <a href="#" onClick={(e) => { e.preventDefault(); void store.saveSettings({ clearGithubToken: true }) }}>Clear token and use gh CLI</a></>
          ) : null}
        </small>
      </div>

      <h4 style={{ marginTop: 10 }}><IconRefresh />Refresh</h4>
      <div className="wb-inline">
        <label className="wb-check-label">
          <input type="checkbox" checked={draft.autoRefresh} onChange={(e) => set('autoRefresh', e.target.checked)} />Auto refresh every
        </label>
        <input className="wb-input" style={{ width: 70 }} type="number" min={1} max={120} value={draft.refreshMinutes}
          onChange={(e) => set('refreshMinutes', Number(e.target.value))} />
        <span>minutes</span>
      </div>

      <div className="wb-inline" style={{ marginTop: 6 }}>
        <button type="button" className="wb-btn primary" disabled={state.saving} onClick={() => void save()}>{state.saving ? 'Saving...' : 'Save and refresh'}</button>
        {saved ? <span className="wb-pill ok">Saved</span> : null}
        {state.data?.snapshot?.jira && !state.data.snapshot.jira.ok && current?.hasJiraToken ? (
          <span className="wb-err-text">Jira: {state.data.snapshot.jira.error}</span>
        ) : null}
      </div>
    </div>
  )
}

/** "Workboard" section in the settings page. */
export function SettingsSection(props: { store: WorkboardStore }): JSX.Element {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="wb-inline">
        <button type="button" className="wb-btn" onClick={() => props.store.open()}><IconBoard size={14} />Open workboard</button>
      </div>
      <SettingsForm store={props.store} />
    </div>
  )
}
