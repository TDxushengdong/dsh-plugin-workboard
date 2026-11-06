/**
 * Workboard UI: sidebar entry button, full-screen board (shell.overlay), settings form (in-board and settings page).
 *
 * Left column (Jira): support tickets / bugs, issues assigned to me by others, recent @mentions.
 * Right column (GitHub): my pull requests with labels, CI, Jenkins builds, deployments and failure reasons.
 * Every column, list, card detail and sidebar badge can be switched off in settings ("Board").
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  DEFAULT_GITHUB_QUERY,
  DEFAULT_SETTINGS,
  normalizeSettings,
  type BuildStatus,
  type CheckItem,
  type CheckState,
  type CiState,
  type DeployEnv,
  type FailureReason,
  type ImStatus,
  type JiraIssue,
  type JiraMention,
  type PetStatus,
  type PublicSettings,
  type PullRequest,
  type ReleaseOverview,
  type WorkboardSettings,
  type WorkboardSnapshot,
} from '../shared'
import { sourceLabel, useI18n, type T } from './i18n'
import type { WorkboardStore } from './store'

export const WORKBOARD_CSS = `
.wb-panel{position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#f6f7f9);color:var(--dsw-alias-label-primary,#1f2329);font-size:13px;line-height:1.5;animation:wb-in .14s ease-out}
@keyframes wb-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.wb-header{flex:none;display:flex;align-items:center;gap:12px;height:56px;padding:0 18px;border-bottom:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff)}
.wb-title{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:650;white-space:nowrap}
.wb-sub{font-size:12px;color:var(--wb-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wb-spacer{flex:1}
.wb-search{width:220px;font:inherit;font-size:12px;padding:6px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-base,#f6f7f9);color:inherit;outline:none}
.wb-search:focus{border-color:var(--dsw-alias-state-business-primary,#3b6ef6)}
.wb-btn{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:12px;line-height:18px;padding:5px 11px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff);color:inherit;cursor:pointer;white-space:nowrap}
.wb-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-btn:disabled{opacity:.55;cursor:not-allowed}
.wb-btn.primary{background:var(--dsw-alias-button-primary-fill,#1f2329);border-color:transparent;color:var(--dsw-alias-label-primary-foreground,#fff)}
.wb-btn.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#3a3d44)}
.wb-btn.icon{padding:5px 7px}
.wb-btn.on{background:var(--dsw-alias-interactive-bg-active,#e8ebf0);font-weight:600}
.wb-body{flex:1;min-height:0;display:flex}
.wb-board-wrap{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.wb-release{flex:none;margin:14px 18px 0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1,#e6e8ec);border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fff)}
.wb-release-head{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:650;margin-bottom:9px}
.wb-release-head .wb-count{margin-left:auto}
.wb-release-list{display:flex;gap:9px;overflow-x:auto;padding-bottom:2px}
.wb-release-card{flex:1 0 220px;max-width:340px;display:flex;flex-direction:column;gap:5px;padding:9px 10px;border-radius:10px;background:var(--wb-lane-bg);border:1px solid var(--dsw-alias-border-l2,#e1e4e8);color:inherit;text-decoration:none}
.wb-release-card:hover{border-color:var(--dsw-alias-border-l3,#b9bfc8)}
.wb-release-card .service{font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-release-empty{font-size:12px;color:var(--wb-muted);padding:2px 0}
.wb-board{flex:1;min-width:0;min-height:0;display:flex;gap:14px;padding:12px 18px 16px;overflow:hidden}
.wb-col{display:flex;flex-direction:column;min-height:0;border-radius:14px;background:var(--wb-lane-bg);border:1px solid var(--dsw-alias-border-l1,#e6e8ec);overflow:hidden}
.wb-col.jira{flex:0 0 40%;min-width:360px;max-width:560px}
.wb-col.prs{flex:1;min-width:0}
.wb-col.solo{flex:1 1 auto;max-width:none}
.wb-nothing{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--wb-muted)}
.wb-options{display:flex;flex-direction:column;gap:5px;padding-left:22px}
.wb-options.off{opacity:.5;pointer-events:none}
.wb-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.wb-col-title{flex:none;display:flex;align-items:center;gap:8px;padding:11px 14px 9px;font-weight:650;font-size:12.5px}
.wb-col-title .wb-count{margin-left:auto}
.wb-scroll{flex:1;min-height:0;overflow:auto;padding:0 10px 14px}
.wb-count{font-weight:600;font-size:11px;padding:0 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-active,#e8ebf0);color:var(--wb-muted)}
.wb-count.hot{background:var(--wb-fail);color:#fff}
.wb-section{margin-bottom:10px}
.wb-section-head{display:flex;align-items:center;gap:7px;width:100%;padding:6px 4px;border:none;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:650;cursor:pointer;text-align:left;border-radius:8px}
.wb-section-head:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-section-head .chev{display:inline-block;width:12px;color:var(--wb-muted);transition:transform .12s}
.wb-section-head.collapsed .chev{transform:rotate(-90deg)}
.wb-section-head .wb-count{margin-left:auto}
.wb-section-body{display:flex;flex-direction:column;gap:6px;padding-top:2px}
.wb-card{display:flex;flex-direction:column;gap:6px;padding:10px 11px;border-radius:11px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l2,#e1e4e8);box-shadow:0 1px 2px rgba(0,0,0,.04);min-width:0}
.wb-card:hover{border-color:var(--dsw-alias-border-l3,#b9bfc8)}
.wb-card.hl{outline:2px solid var(--dsw-alias-state-business-primary,#3b6ef6);outline-offset:1px}
.wb-card.fail{border-left:3px solid var(--wb-fail)}
.wb-card.compact{padding:8px 10px;gap:4px}
.wb-card.done{opacity:.55}
.wb-card.done:hover{opacity:.85}
.wb-done-note{font-weight:500;font-size:11px;color:var(--wb-muted)}
.wb-pr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:10px;align-items:start}
.wb-row{display:flex;align-items:center;gap:6px;min-width:0}
.wb-key{font-size:11.5px;font-weight:650;color:var(--wb-muted);text-decoration:none;font-variant-numeric:tabular-nums;white-space:nowrap}
.wb-key:hover{color:var(--dsw-alias-state-business-primary,#3b6ef6);text-decoration:underline}
.wb-summary{margin:0;font-size:13px;line-height:1.45;color:inherit;text-decoration:none;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
a.wb-summary:hover{text-decoration:underline}
.wb-ico{width:14px;height:14px;flex:none}
.wb-avatar{width:18px;height:18px;border-radius:50%;flex:none}
.wb-pill{flex:none;font-size:10.5px;line-height:17px;padding:0 7px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);color:var(--wb-muted);white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis}
button.wb-pill{font-family:inherit;background:transparent;cursor:pointer}
.wb-pill.ok{color:var(--wb-ok);border-color:color-mix(in srgb,var(--wb-ok) 35%,transparent);background:color-mix(in srgb,var(--wb-ok) 8%,transparent)}
.wb-pill.bad{color:var(--wb-fail);border-color:color-mix(in srgb,var(--wb-fail) 35%,transparent);background:color-mix(in srgb,var(--wb-fail) 8%,transparent)}
.wb-pill.warn{color:var(--wb-warn);border-color:color-mix(in srgb,var(--wb-warn) 40%,transparent);background:color-mix(in srgb,var(--wb-warn) 9%,transparent)}
.wb-pill.info{color:var(--dsw-alias-state-business-primary,#3b6ef6);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#3b6ef6) 35%,transparent)}
.wb-pill.merged{color:#8250df;border-color:color-mix(in srgb,#8250df 35%,transparent);background:color-mix(in srgb,#8250df 8%,transparent)}
a.wb-pill{text-decoration:none;cursor:pointer}
a.wb-pill:hover{text-decoration:underline}
.wb-label{flex:none;font-size:10.5px;line-height:17px;padding:0 7px;border-radius:999px;border:1px solid var(--wb-label-border);background:var(--wb-label-bg);color:inherit;white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis}
.wb-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--wb-muted)}
.wb-pipeline{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.wb-stage{display:inline-flex;align-items:center;gap:4px;font-size:11px;line-height:18px;padding:0 7px 0 4px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#e1e4e8);color:inherit;text-decoration:none;white-space:nowrap;background:var(--dsw-alias-bg-layer-1,#fff)}
a.wb-stage:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-stage.failure,.wb-stage.error{border-color:color-mix(in srgb,var(--wb-fail) 45%,transparent);background:color-mix(in srgb,var(--wb-fail) 7%,transparent)}
.wb-stage.pending{border-color:color-mix(in srgb,var(--wb-pending) 50%,transparent)}
.wb-stage.inactive{opacity:.65}
.wb-arrow{color:var(--wb-muted);font-size:11px}
.wb-failures{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:9px;background:color-mix(in srgb,var(--wb-fail) 6%,transparent);border:1px solid color-mix(in srgb,var(--wb-fail) 25%,transparent)}
.wb-failure-head{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:12px}
.wb-failure-head a{color:var(--wb-fail);font-weight:650;text-decoration:none;white-space:nowrap}
.wb-failure-head a:hover{text-decoration:underline}
.wb-failure-sum{font-weight:600;word-break:break-word}
.wb-failure-lines{margin:0;padding:6px 8px;border-radius:7px;background:var(--dsw-alias-bg-layer-1,#fff);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.5;white-space:pre-wrap;word-break:break-word;max-height:160px;overflow:auto}
.wb-failure-hint{font-size:11px;color:var(--wb-muted)}
.wb-excerpt{margin:0;font-size:12.5px;line-height:1.5;color:inherit;text-decoration:none;word-break:break-word;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
a.wb-excerpt:hover{text-decoration:underline}
.wb-linked{display:flex;gap:8px;flex-wrap:wrap}
.wb-linked a{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--wb-muted);text-decoration:none}
.wb-linked a:hover{color:inherit}
.wb-ci{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:none}
.wb-checks-btn{display:inline-flex;align-items:center;gap:8px;font:inherit;font-size:11px;padding:2px 7px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#e1e4e8);background:transparent;color:var(--wb-muted);cursor:pointer;font-variant-numeric:tabular-nums}
.wb-checks-btn:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-checks{display:flex;flex-direction:column;gap:2px;max-height:220px;overflow:auto;padding:4px 0 0}
.wb-check{display:flex;align-items:center;gap:6px;font-size:11.5px;color:inherit;text-decoration:none;padding:2px 4px;border-radius:5px;min-width:0}
.wb-check span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a.wb-check:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f1f4)}
.wb-banner{display:flex;align-items:flex-start;gap:8px;margin:0 0 8px;padding:8px 10px;border-radius:9px;font-size:12px;line-height:1.5;word-break:break-word}
.wb-banner.err{color:var(--wb-fail);background:color-mix(in srgb,var(--wb-fail) 8%,transparent);border:1px solid color-mix(in srgb,var(--wb-fail) 30%,transparent)}
.wb-banner.hint{color:var(--wb-muted);background:var(--dsw-alias-bg-layer-1,#fff);border:1px dashed var(--dsw-alias-border-l2,#d9dce1)}
.wb-banner button{margin-left:auto}
.wb-empty{padding:10px 8px;text-align:center;font-size:12px;color:var(--wb-muted)}
.wb-drawer{flex:none;width:420px;max-width:90vw;border-left:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-layer-1,#fff);overflow:auto;padding:18px}
.wb-form{display:flex;flex-direction:column;gap:14px;max-width:640px}
.wb-form h4{margin:4px 0 -4px;font-size:13px;font-weight:650;display:flex;align-items:center;gap:6px}
.wb-field{display:flex;flex-direction:column;gap:5px}
.wb-field label{font-size:12px;font-weight:600}
.wb-field small,.wb-muted-note{font-size:11.5px;color:var(--wb-muted);line-height:1.55}
.wb-field small a,.wb-muted-note a{color:var(--dsw-alias-link,#3b6ef6)}
.wb-input{font:inherit;font-size:12.5px;padding:7px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d9dce1);background:var(--dsw-alias-bg-base,#f6f7f9);color:inherit;outline:none;width:100%;box-sizing:border-box}
textarea.wb-input{resize:vertical;min-height:58px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.wb-input:focus{border-color:var(--dsw-alias-state-business-primary,#3b6ef6)}
.wb-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.wb-check-label{display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer}
.wb-field label.wb-check-label{font-weight:400}
.wb-err-text{color:var(--wb-fail);font-size:12px}
.wb-spin{animation:wb-rot .8s linear infinite}
@keyframes wb-rot{to{transform:rotate(360deg)}}
.wb-root-vars{--wb-muted:color-mix(in srgb,var(--dsw-alias-label-primary,#1f2329) 62%,transparent);--wb-ok:var(--dsw-alias-state-success-primary,#2f9e62);--wb-fail:var(--dsw-alias-state-error-primary,#e5484d);--wb-warn:#d4880f;--wb-pending:#d4a10f;--wb-lane-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 55%,var(--dsw-alias-bg-base,#f6f7f9))}
body[data-ds-dark-theme] .wb-root-vars{color-scheme:dark}
.wb-sidebar-action{flex:none;display:flex;align-items:center;gap:8px;width:calc(100% + 8px);height:34px;margin:4px -4px 4px;padding:6px 2px 6px 10px;box-sizing:border-box;border:none;border-radius:12px;cursor:pointer;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;position:relative}
.wb-sidebar-action:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}
.wb-sidebar-action.rail{width:36px;height:36px;margin:8px 0 10px;justify-content:center;gap:0;padding:0;border-radius:50%}
.wb-sidebar-action.active{color:var(--dsw-alias-brand-primary,#3b6ef6);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3b6ef6) 12%,transparent)}
.wb-badges{display:flex;align-items:center;gap:4px}
.wb-sidebar-action:not(.rail) .wb-badges{margin-left:auto;margin-right:8px}
.wb-sidebar-action.rail .wb-badges{position:absolute;top:-4px;right:-6px;flex-direction:column;gap:2px;align-items:flex-end}
.wb-badge{min-width:16px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:999px;color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;white-space:nowrap}
.wb-badge.pr{background:var(--dsw-alias-state-error-primary,#e5484d)}
.wb-badge.mention{background:var(--dsw-alias-state-business-primary,#3b6ef6);color:var(--dsw-alias-label-primary-foreground,#fff)}
.wb-sidebar-action.rail .wb-badge{min-width:14px;height:14px;padding:0 4px;font-size:9px;line-height:14px}
.wb-new{flex:none;font-size:10px;font-weight:700;line-height:16px;padding:0 6px;border-radius:999px;color:var(--dsw-alias-label-primary-foreground,#fff);background:var(--dsw-alias-state-business-primary,#3b6ef6)}
.wb-count.new{background:var(--dsw-alias-state-business-primary,#3b6ef6);color:var(--dsw-alias-label-primary-foreground,#fff)}
@media (max-width:1100px){.wb-col.jira{flex-basis:44%;min-width:300px}.wb-pr-grid{grid-template-columns:1fr}.wb-search{width:150px}}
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

type AnyState = CiState | CheckState | DeployEnv['state']

function stateTitle(t: T, state: string): string {
  switch (state) {
    case 'success': return t('state.success')
    case 'failure':
    case 'error': return t('state.failure')
    case 'pending': return t('state.pending')
    case 'skipped': return t('state.skipped')
    case 'neutral': return t('state.neutral')
    case 'inactive': return t('state.inactive')
    case 'none': return t('state.none')
    default: return state
  }
}

/** Renders a message whose `backticked` parts are code. */
function Rich(props: { text: string }): JSX.Element {
  return <>{props.text.split('`').map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part))}</>
}

function StateIcon(props: { state: AnyState; size?: number; title?: string }): JSX.Element {
  const { t } = useI18n()
  const size = props.size ?? 14
  const title = props.title ?? stateTitle(t, props.state)
  switch (props.state) {
    case 'success':
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-ok)"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></Svg></span>
    case 'failure':
    case 'error':
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-fail)"><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></Svg></span>
    case 'pending':
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-pending)" className="wb-spin"><path d="M12 3a9 9 0 1 0 9 9" /></Svg></span>
    case 'inactive':
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-muted)"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></Svg></span>
    case 'skipped':
    case 'neutral':
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-muted)"><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></Svg></span>
    default:
      return <span className="wb-ci" title={title}><Svg size={size} color="var(--wb-muted)"><circle cx="12" cy="12" r="9" strokeDasharray="3 3" /></Svg></span>
  }
}

/* ─────────────────────────── Helpers ─────────────────────────── */

function useStore(store: WorkboardStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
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

function matches(filter: string, ...texts: Array<string | undefined>): boolean {
  if (!filter) return true
  const needle = filter.toLowerCase()
  return texts.some((t) => t?.toLowerCase().includes(needle))
}

/** Settings with defaults for display decisions (older hosts may not send the newer fields). */
function displaySettings(settings: PublicSettings | undefined): WorkboardSettings {
  return settings ? normalizeSettings(settings) : DEFAULT_SETTINGS
}

const needsAttention = (pr: PullRequest): boolean =>
  pr.overall === 'failure' || pr.reviewDecision === 'CHANGES_REQUESTED' || pr.mergeable === 'CONFLICTING'

function reviewPill(pr: PullRequest, t: T): JSX.Element | null {
  if (pr.state === 'MERGED') return null
  if (pr.isDraft) return <span className="wb-pill">{t('pr.draft')}</span>
  switch (pr.reviewDecision) {
    case 'APPROVED': return <span className="wb-pill ok">{t('pr.approved')}{pr.approvals > 1 ? ` x${pr.approvals}` : ''}</span>
    case 'CHANGES_REQUESTED': return <span className="wb-pill bad">{t('pr.changesRequested')}</span>
    case 'REVIEW_REQUIRED': return <span className="wb-pill warn">{t('pr.reviewRequired')}</span>
    default: return pr.approvals > 0 ? <span className="wb-pill ok">{t('pr.approved')} x{pr.approvals}</span> : null
  }
}

function labelStyle(color: string | undefined): Record<string, string> {
  const hex = color && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : '#8c96a5'
  return {
    ['--wb-label-bg' as string]: `color-mix(in srgb, ${hex} 16%, transparent)`,
    ['--wb-label-border' as string]: `color-mix(in srgb, ${hex} 45%, transparent)`,
  }
}

const COLLAPSE_KEY = 'dsh-plugin-workboard:collapsed-sections'

function readCollapsed(): Record<string, boolean> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(COLLAPSE_KEY) ?? '{}') as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/** Collapsible section; the open/closed state is remembered per `id` across board openings. */
function Section(props: {
  id: string
  title: ReactNode
  count: number
  hot?: boolean
  defaultOpen?: boolean
  children: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(() => {
    const stored = typeof window === 'undefined' ? undefined : readCollapsed()[props.id]
    return stored === undefined ? props.defaultOpen ?? true : !stored
  })
  const toggle = (): void => {
    setOpen((value) => {
      const next = !value
      try {
        window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify({ ...readCollapsed(), [props.id]: !next }))
      } catch {
        /* storage unavailable: keep the state in memory only */
      }
      return next
    })
  }
  return (
    <div className="wb-section">
      <button type="button" className={`wb-section-head${open ? '' : ' collapsed'}`} onClick={toggle}>
        <span className="chev">▾</span>{props.title}
        <span className={`wb-count${props.hot && props.count > 0 ? ' hot' : ''}`}>{props.count}</span>
      </button>
      {open ? <div className="wb-section-body">{props.children}</div> : null}
    </div>
  )
}

/* ─────────────────────────── Sidebar entry ─────────────────────────── */

export function SidebarAction(props: { store: WorkboardStore; wide?: boolean }): JSX.Element {
  const state = useStore(props.store)
  const { t } = useI18n()
  const view = displaySettings(state.data?.settings)
  // One per PR, however many checks failed in it.
  const failing = view.showPullRequests && view.badgeFailingPrs
    ? state.data?.snapshot?.github.items.filter((pr) => pr.overall === 'failure').length ?? 0
    : 0
  const unread = state.open || !(view.showJira && view.showJiraMentions && view.badgeMentions)
    ? 0
    : (state.data?.snapshot?.jira.mentions ?? []).filter((m) => Date.parse(m.created) > state.mentionsSeenAt).length
  const className = ['wb-sidebar-action', props.wide ? '' : 'rail', state.open ? 'active' : ''].filter(Boolean).join(' ')
  const tips = [
    failing > 0 ? t('sidebar.failing', { n: failing }) : '',
    unread > 0 ? t('sidebar.mentions', { n: unread }) : '',
  ].filter(Boolean)
  const name = t('app.name')
  return (
    <button type="button" className={className} onClick={() => props.store.toggle()}
      title={`${name}${tips.length ? `\n${tips.join('\n')}` : ` (${t('app.tagline')})`}`} aria-label={name}>
      <IconBoard size={props.wide ? 16 : 18} />
      {props.wide ? <span>{name}</span> : null}
      {failing > 0 || unread > 0 ? (
        <span className="wb-badges">
          {failing > 0 ? <span className="wb-badge pr" title={t('sidebar.failing', { n: failing })}>{props.wide ? `PR ${failing}` : failing}</span> : null}
          {unread > 0 ? <span className="wb-badge mention" title={t('sidebar.mentions', { n: unread })}>{props.wide ? `@ ${unread}` : unread}</span> : null}
        </span>
      ) : null}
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
  const { t, ago } = useI18n()
  const now = useNowTick()
  const [filter, setFilter] = useState('')
  const [onlyAttention, setOnlyAttention] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)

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
  const view = displaySettings(settings)
  const showSupport = view.showJira && view.showJiraSupport
  const showAssigned = view.showJira && view.showJiraAssigned
  const showMentions = view.showJira && view.showJiraMentions
  const showJiraColumn = showSupport || showAssigned || showMentions
  const showPrColumn = view.showPullRequests
  const jira = snapshot?.jira
  const github = snapshot?.github
  /** A column was just switched on and has not been fetched yet. */
  const jiraPending = showJiraColumn && jira?.enabled === false
  const githubPending = showPrColumn && github?.enabled === false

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
    if (onlyAttention && issue.bucket !== 'support' && !linked.some(needsAttention)) return false
    return matches(filter, issue.key, issue.summary, issue.status, issue.project, issue.reporter, ...linked.map((pr) => pr.title))
  })
  const mentions = (jira?.mentions ?? []).filter((m) => matches(filter, m.issueKey, m.issueSummary, m.author, m.excerpt))
  const newMentions = mentions.filter((m) => Date.parse(m.created) > state.previousSeenAt).length
  const prs = (github?.items ?? []).filter((pr) => {
    if (onlyAttention && !needsAttention(pr)) return false
    return matches(filter, pr.title, pr.repo, pr.branch, String(pr.number), ...pr.jiraKeys, ...pr.labels.map((l) => l.name))
  })

  // Unfinished first; finished ones (still inside the time window) sink to the bottom.
  const byOpenFirst = (a: JiraIssue, b: JiraIssue): number =>
    Number(a.statusCategory === 'done') - Number(b.statusCategory === 'done')
  const support = issues.filter((i) => i.bucket === 'support').sort(byOpenFirst)
  const assigned = issues.filter((i) => i.bucket === 'assigned').sort(byOpenFirst)
  const doneNote = (list: JiraIssue[]): ReactNode => {
    const done = list.filter((i) => i.statusCategory === 'done').length
    return done > 0 ? <span className="wb-done-note">{t('board.done', { n: done })}</span> : null
  }

  const prGroups: Array<{ id: 'failing' | 'running' | 'open' | 'merged'; items: PullRequest[] }> = [
    { id: 'failing', items: prs.filter((pr) => pr.overall === 'failure') },
    { id: 'running', items: prs.filter((pr) => pr.overall === 'pending') },
    { id: 'open', items: prs.filter((pr) => pr.state === 'OPEN' && pr.overall !== 'failure' && pr.overall !== 'pending') },
    { id: 'merged', items: prs.filter((pr) => pr.state === 'MERGED' && pr.overall !== 'failure' && pr.overall !== 'pending') },
  ]
  const failing = showPrColumn ? (github?.items ?? []).filter((pr) => pr.overall === 'failure').length : 0
  const solo = showJiraColumn !== showPrColumn ? ' solo' : ''

  const focusKey = (key: string): void => {
    setHighlight(key)
    document.getElementById(`wb-issue-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => setHighlight((cur) => (cur === key ? null : cur)), 2400)
  }

  return (
    <div className="wb-panel wb-root-vars" style={{ top: titlebarInset() }} role="dialog" aria-label={t('app.name')}>
      <div className="wb-header">
        <div className="wb-title"><IconBoard size={18} />{t('app.name')}</div>
        <div className="wb-sub">
          {snapshot ? t('header.updated', { time: ago(snapshot.generatedAt, now) }) : t('header.notFetched')}
          {showPrColumn && github?.login ? ` · @${github.login}` : ''}
          {failing > 0 ? ` · ${t('header.failing', { n: failing })}` : ''}
        </div>
        <div className="wb-spacer" />
        <input className="wb-search" placeholder={t('header.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" className={`wb-btn${onlyAttention ? ' on' : ''}`} onClick={() => setOnlyAttention((v) => !v)}
          title={t('header.attentionTip')}>
          {t('header.attention')}
        </button>
        <button type="button" className="wb-btn" disabled={state.refreshing} onClick={() => void store.refresh()}>
          <IconRefresh spin={state.refreshing} />{state.refreshing ? t('header.refreshing') : t('header.refresh')}
        </button>
        <button type="button" className={`wb-btn icon${state.settingsOpen ? ' on' : ''}`} title={t('header.settings')} onClick={() => store.toggleSettings()}><IconGear /></button>
        <button type="button" className="wb-btn icon" title={t('header.close')} onClick={() => store.close()}><IconClose /></button>
      </div>
      {state.error ? <div className="wb-banner err" style={{ margin: '10px 18px 0' }}>{state.error}</div> : null}
      <div className="wb-body">
        <div className="wb-board-wrap">
          <ReleasePanel release={state.data?.release} />
        <div className="wb-board">
          {!showJiraColumn && !showPrColumn ? (
            <div className="wb-nothing">
              <span>{t('board.allHidden')}</span>
              <button type="button" className="wb-btn" onClick={() => store.toggleSettings(true)}>{t('board.chooseShown')}</button>
            </div>
          ) : null}
          {showJiraColumn ? (
          <section className={`wb-col jira${solo}`}>
            <div className="wb-col-title">
              <IconJira />Jira
              {settings ? <span className="wb-pill" title={t('board.windowJiraTip')}>{t('board.window', { n: settings.windowDays })}</span> : null}
            </div>
            <div className="wb-scroll">
              {jiraPending ? <div className="wb-empty">{state.refreshing ? t('board.fetchingJira') : t('board.notFetched')}</div> : null}
              {!jiraPending ? <JiraBanner store={store} jira={jira} settings={settings} /> : null}
              {jira?.truncated && !jiraPending ? (
                <div className="wb-banner hint">{t('board.jiraTruncated', { n: view.maxJiraIssues })}</div>
              ) : null}
              {showSupport ? (
                <Section id="jira-support" title={<>{t('jira.support')}{doneNote(support)}</>} count={support.length}>
                  {support.map((issue) => (
                    <IssueRow key={issue.key} issue={issue} prs={view.jiraShowLinkedPrs ? prsByKey.get(issue.key) ?? [] : []}
                      highlight={highlight === issue.key} now={now} />
                  ))}
                  {support.length === 0 ? <div className="wb-empty">{t('jira.noSupport')}</div> : null}
                </Section>
              ) : null}
              {showAssigned ? (
                <Section id="jira-assigned" title={<>{t('jira.assigned')}{doneNote(assigned)}</>} count={assigned.length}>
                  {assigned.map((issue) => (
                    <IssueRow key={issue.key} issue={issue} prs={view.jiraShowLinkedPrs ? prsByKey.get(issue.key) ?? [] : []}
                      highlight={highlight === issue.key} now={now} showReporter />
                  ))}
                  {assigned.length === 0 ? <div className="wb-empty">{t('jira.noAssigned')}</div> : null}
                </Section>
              ) : null}
              {showMentions ? (
                <Section id="jira-mentions" title={<>{t('jira.mentions')}{newMentions > 0 ? <span className="wb-new">{t('board.newCount', { n: newMentions })}</span> : null}</>} count={mentions.length}>
                  {jira?.mentionError ? <div className="wb-banner err">{t('jira.mentionsError', { error: jira.mentionError })}</div> : null}
                  {mentions.map((mention) => (
                    <MentionRow key={mention.id} mention={mention} now={now} isNew={Date.parse(mention.created) > state.previousSeenAt} />
                  ))}
                  {mentions.length === 0 && !jira?.mentionError ? <div className="wb-empty">{t('jira.noMentions')}</div> : null}
                </Section>
              ) : null}
            </div>
          </section>
          ) : null}
          {showPrColumn ? (
          <section className={`wb-col prs${solo}`}>
            <div className="wb-col-title">
              <IconPr />{t('pr.title')}
              {failing > 0 ? <span className="wb-badge pr" title={t('pr.failingTip')}>{t('pr.failingBadge', { n: failing })}</span> : null}
              {settings ? <span className="wb-pill" title={t('board.windowPrTip')}>{t('board.window', { n: settings.windowDays })}</span> : null}
              <span className="wb-count">{prs.length}</span>
            </div>
            <div className="wb-scroll">
              {github && !github.ok ? (
                <div className="wb-banner err">
                  {t('pr.githubFailed', { error: github.error ?? '' })}{github.fetchedAt ? t('pr.showingFrom', { time: ago(github.fetchedAt, now) }) : ''}
                </div>
              ) : null}
              {github?.truncated ? (
                <div className="wb-banner hint">
                  {t('board.prTruncated', { n: view.maxPullRequests, total: github.total ?? t('board.more') })}
                </div>
              ) : null}
              {prGroups.filter((g) => g.items.length > 0).map((group) => (
                <Section key={group.id} id={`pr-${group.id}`} title={t(`pr.group.${group.id}`)} count={group.items.length}
                  hot={group.id === 'failing'} defaultOpen={group.id !== 'merged'}>
                  <div className="wb-pr-grid">
                    {group.items.map((pr) => (
                      <PrCard key={pr.id} pr={pr} now={now} jiraBase={jira?.site} jiraKeys={jiraKeys} onFocusKey={focusKey}
                        jenkinsLabel={github?.jenkinsLabel ?? 'Jenkins'} view={view} />
                    ))}
                  </div>
                </Section>
              ))}
              {prs.length === 0 ? (
                <div className="wb-empty">
                  {snapshot && !githubPending ? t('pr.noMatch') : state.refreshing ? t('board.fetching') : t('board.noData')}
                </div>
              ) : null}
            </div>
          </section>
          ) : null}
        </div>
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

function ReleasePanel(props: { release: ReleaseOverview | undefined }): JSX.Element | null {
  const { release } = props
  const { t, dateTime } = useI18n()
  if (!release) return null
  const status = (item: ReleaseOverview['items'][number]): { label: string; tone: string } => {
    if (item.status !== 'completed' && item.cannotApprove.length) return { label: t('release.needsApproval'), tone: 'warn' }
    if (item.status === 'waiting_action') return { label: t('release.waitingAction'), tone: 'warn' }
    if (item.status === 'queued') return { label: t('release.queued'), tone: 'info' }
    if (item.status === 'in_progress') return { label: t('release.running'), tone: 'info' }
    if (item.conclusion === 'success') return { label: t('release.success'), tone: 'ok' }
    return { label: t('release.failed'), tone: 'bad' }
  }
  return (
    <section className="wb-release">
      <div className="wb-release-head">
        <IconPr />{t('release.title')}
        <span className="wb-pill">{t('release.window', { n: release.windowDays })}</span>
        {release.lastDiscoveryAt ? <span className="wb-muted-note">{t('release.scanned', { time: dateTime(release.lastDiscoveryAt) })}</span> : null}
        <span className="wb-count">{release.items.length}</span>
      </div>
      {release.items.length ? (
        <div className="wb-release-list">
          {release.items.map((item) => {
            const state = status(item)
            const service = item.repo.split('/').pop() ?? item.repo
            const target = item.runUrl ?? item.prUrl
            return (
              <a className="wb-release-card" href={target} target="_blank" rel="noreferrer" key={`${item.repo}#${item.prNumber}`}>
                <div className="wb-row"><span className="service">{service}</span><span className={`wb-pill ${state.tone}`}>{state.label}</span></div>
                <div className="wb-row"><b>{item.version}</b><span className="wb-key">PR #{item.prNumber}</span></div>
                <div className="wb-meta">
                  <span>{dateTime(item.updatedAt ?? item.createdAt ?? item.mergedAt)}</span>
                  {item.approvals.length ? <span>{t('release.approved', { regions: item.approvals.join(', ') })}</span> : null}
                  {item.cannotApprove.length ? <span>{t('release.blocked', { regions: item.cannotApprove.join(', ') })}</span> : null}
                </div>
              </a>
            )
          })}
        </div>
      ) : <div className="wb-release-empty">{release.enabled ? t('release.empty') : t('release.disabled')}</div>}
    </section>
  )
}

function JiraBanner(props: {
  store: WorkboardStore
  jira: WorkboardSnapshot['jira'] | undefined
  settings: PublicSettings | undefined
}): JSX.Element | null {
  const { jira, store } = props
  const { t } = useI18n()
  if (jira && jira.configured === false) {
    return (
      <div className="wb-banner hint">
        <span>{t('jira.notConfigured')}</span>
        <button type="button" className="wb-btn" onClick={() => store.toggleSettings(true)}>{t('jira.configure')}</button>
      </div>
    )
  }
  if (jira && !jira.ok) return <div className="wb-banner err">{t('jira.failed', { error: jira.error ?? '' })}</div>
  return null
}

/** Jira type icons may need a logged-in session; fall back to a text pill when they fail to load. */
function IssueTypeIcon(props: { issue: JiraIssue }): JSX.Element | null {
  const [failed, setFailed] = useState(false)
  const { issue } = props
  if (issue.issueTypeIcon && !failed) {
    return <img className="wb-ico" src={issue.issueTypeIcon} alt={issue.issueType} title={issue.issueType} onError={() => setFailed(true)} />
  }
  return issue.issueType ? <span className={`wb-pill${/bug/i.test(issue.issueType) ? ' bad' : ''}`}>{issue.issueType}</span> : null
}

function IssueRow(props: { issue: JiraIssue; prs: PullRequest[]; highlight: boolean; now: number; showReporter?: boolean }): JSX.Element {
  const { issue, prs } = props
  const { t, ago, dateTime } = useI18n()
  const failing = prs.some((pr) => pr.overall === 'failure')
  return (
    <article id={`wb-issue-${issue.key}`} className={`wb-card compact${props.highlight ? ' hl' : ''}${failing ? ' fail' : ''}${issue.statusCategory === 'done' ? ' done' : ''}`}>
      <div className="wb-row">
        <IssueTypeIcon issue={issue} />
        <a className="wb-key" href={issue.url} target="_blank" rel="noreferrer">{issue.key}</a>
        <span className={`wb-pill${issue.statusCategory === 'indeterminate' ? ' info' : issue.statusCategory === 'done' ? ' ok' : ''}`}>{issue.status}</span>
        {issue.priorityIcon ? (
          <img className="wb-ico" src={issue.priorityIcon} alt={issue.priority} title={t('jira.priority', { name: issue.priority ?? '' })}
            onError={(e) => { e.currentTarget.style.display = 'none' }} />
        ) : null}
        <span className="wb-spacer" />
        <span className="wb-meta" title={dateTime(issue.updated)}>{ago(issue.updated, props.now)}</span>
      </div>
      <a className="wb-summary" href={issue.url} target="_blank" rel="noreferrer">{issue.summary}</a>
      {(props.showReporter && issue.reporter) || prs.length > 0 ? (
        <div className="wb-meta">
          {props.showReporter && issue.reporter ? <span>{t('jira.from', { name: issue.reporter })}</span> : null}
          {prs.length > 0 ? (
            <span className="wb-linked">
              {prs.map((pr) => (
                <a key={pr.id} href={pr.url} target="_blank" rel="noreferrer" title={pr.title}>
                  <StateIcon state={pr.overall} size={12} />{pr.repo.split('/')[1]}#{pr.number}
                </a>
              ))}
            </span>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

function MentionRow(props: { mention: JiraMention; now: number; isNew?: boolean }): JSX.Element {
  const { mention } = props
  const { t, ago, dateTime } = useI18n()
  return (
    <article className="wb-card compact">
      <div className="wb-row">
        {mention.authorAvatar ? <img className="wb-avatar" src={mention.authorAvatar} alt="" /> : null}
        <b style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{mention.author}</b>
        <span className="wb-meta">{t('jira.in')}</span>
        <a className="wb-key" href={mention.commentUrl} target="_blank" rel="noreferrer">{mention.issueKey}</a>
        {props.isNew ? <span className="wb-new">{t('board.new')}</span> : null}
        <span className="wb-spacer" />
        <span className="wb-meta" title={dateTime(mention.created)}>{ago(mention.created, props.now)}</span>
      </div>
      <a className="wb-excerpt" href={mention.commentUrl} target="_blank" rel="noreferrer">{mention.excerpt}</a>
      <div className="wb-meta" style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', display: 'block' }}>
        {mention.issueSummary}{mention.issueStatus ? ` · ${mention.issueStatus}` : ''}
      </div>
    </article>
  )
}

function Stage(props: { state: AnyState; label: string; url?: string; title?: string }): JSX.Element {
  const content = <><StateIcon state={props.state} size={12} title={props.title} />{props.label}</>
  return props.url ? (
    <a className={`wb-stage ${props.state}`} href={props.url} target="_blank" rel="noreferrer" title={props.title}>{content}</a>
  ) : (
    <span className={`wb-stage ${props.state}`} title={props.title}>{content}</span>
  )
}

function Pipeline(props: { pr: PullRequest; jenkinsLabel: string }): JSX.Element | null {
  const { pr } = props
  const { t, dateTime } = useI18n()
  const hasChecks = pr.checks.some((c) => c.state !== 'skipped')
  if (!hasChecks && pr.jenkins.length === 0 && pr.deployments.length === 0) return null
  const firstFailing = pr.checks.find((c) => c.state === 'failure' || c.state === 'error')
  return (
    <div className="wb-pipeline">
      {hasChecks ? <Stage state={pr.ciState} label="CI" url={firstFailing?.url} title={t('pr.githubChecks', { state: stateTitle(t, pr.ciState) })} /> : null}
      {pr.jenkins.map((build: BuildStatus) => (
        <Stage key={build.name} state={build.state} label={`${props.jenkinsLabel} ${build.name}`} url={build.url}
          title={build.description ?? stateTitle(t, build.state)} />
      ))}
      {pr.deployments.length > 0 ? <span className="wb-arrow">→</span> : null}
      {pr.deployments.map((env: DeployEnv) => (
        <Stage key={env.name} state={env.state} label={env.name} url={env.url}
          title={`${stateTitle(t, env.state)}${env.updatedAt ? ` ${dateTime(env.updatedAt)}` : ''}\n${env.environments.join('\n')}${env.description ? `\n${env.description}` : ''}`} />
      ))}
    </div>
  )
}

function Failures(props: { failures: FailureReason[]; jenkinsLabel: string }): JSX.Element | null {
  const { t } = useI18n()
  if (props.failures.length === 0) return null
  return (
    <div className="wb-failures">
      {props.failures.map((failure, index) => (
        <div key={`${failure.source}-${index}`}>
          <div className="wb-failure-head">
            {failure.url ? <a href={failure.url} target="_blank" rel="noreferrer">{failure.source}</a> : <b>{failure.source}</b>}
            <span className="wb-failure-sum">{failure.summary}</span>
          </div>
          {failure.lines.length > 0 ? <pre className="wb-failure-lines">{failure.lines.join('\n')}</pre> : null}
          {failure.needsAuth ? (
            <div className="wb-failure-hint"><Rich text={t('pr.needsAuth', { name: props.jenkinsLabel })} /></div>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function PrCard(props: {
  pr: PullRequest
  now: number
  jiraBase?: string
  jiraKeys: Set<string>
  jenkinsLabel: string
  onFocusKey: (key: string) => void
  view: WorkboardSettings
}): JSX.Element {
  const { pr, view } = props
  const { t, ago, dateTime } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const counts = { success: 0, failure: 0, pending: 0 }
  for (const check of pr.checks) {
    if (check.state === 'success') counts.success += 1
    else if (check.state === 'failure' || check.state === 'error') counts.failure += 1
    else if (check.state === 'pending') counts.pending += 1
  }
  const visibleChecks = expanded ? pr.checks.filter((c) => c.state !== 'skipped') : []
  return (
    <article className={`wb-card${pr.overall === 'failure' ? ' fail' : ''}`}>
      <div className="wb-row">
        <StateIcon state={pr.overall} />
        <a className="wb-key" href={pr.url} target="_blank" rel="noreferrer" title={pr.repo}>{pr.repo.split('/')[1]}#{pr.number}</a>
        {pr.state === 'MERGED' ? <span className="wb-pill merged" title={pr.mergedAt ? t('pr.mergedAt', { time: dateTime(pr.mergedAt) }) : undefined}>{t('pr.merged')}</span> : null}
        {reviewPill(pr, t)}
        {pr.mergeable === 'CONFLICTING' && pr.state === 'OPEN' ? <span className="wb-pill bad">{t('pr.conflicts')}</span> : null}
        {pr.mergeStateStatus === 'BEHIND' && pr.state === 'OPEN' ? <span className="wb-pill warn">{t('pr.behind')}</span> : null}
        <span className="wb-spacer" />
        <span className="wb-meta" title={dateTime(pr.updatedAt)}>{ago(pr.updatedAt, props.now)}</span>
      </div>
      <a className="wb-summary" href={pr.url} target="_blank" rel="noreferrer">{pr.title}</a>
      {view.prShowLabels && pr.labels.length > 0 ? (
        <div className="wb-meta">
          {pr.labels.map((label) => <span key={label.name} className="wb-label" style={labelStyle(label.color)}>{label.name}</span>)}
        </div>
      ) : null}
      {view.prShowPipeline ? <Pipeline pr={pr} jenkinsLabel={props.jenkinsLabel} /> : null}
      {view.prShowFailureReasons ? <Failures failures={pr.failures} jenkinsLabel={props.jenkinsLabel} /> : null}
      {(view.prShowLinkedIssues && pr.jiraKeys.length > 0) || view.prShowStats || (view.prShowChecks && pr.checks.length > 0) ? (
      <div className="wb-meta">
        {!view.prShowLinkedIssues ? null : pr.jiraKeys.map((key) =>
          props.jiraKeys.has(key) ? (
            <button type="button" key={key} className="wb-pill info" onClick={() => props.onFocusKey(key)} title={t('pr.locate')}>{key}</button>
          ) : (
            <a key={key} className="wb-pill" href={props.jiraBase ? `${props.jiraBase}/browse/${key}` : undefined} target="_blank" rel="noreferrer">{key}</a>
          ),
        )}
        {view.prShowStats ? <span title={t('pr.linesChanged')}>+{pr.additions} -{pr.deletions}</span> : null}
        {view.prShowStats && pr.comments > 0 ? <span>{t('pr.comments', { n: pr.comments })}</span> : null}
        {view.prShowChecks && pr.checks.length > 0 ? (
          <button type="button" className="wb-checks-btn" onClick={() => setExpanded((v) => !v)} title={t('pr.checksTip')}>
            {counts.failure > 0 ? <b style={{ color: 'var(--wb-fail)' }}>x {counts.failure}</b> : null}
            {counts.pending > 0 ? <b style={{ color: 'var(--wb-pending)' }}>● {counts.pending}</b> : null}
            <b style={{ color: 'var(--wb-ok)' }}>✓ {counts.success}</b>
            <span>{expanded ? t('pr.hide') : t('pr.checks')}</span>
          </button>
        ) : null}
      </div>
      ) : null}
      {view.prShowChecks && visibleChecks.length > 0 ? (
        <div className="wb-checks">
          {visibleChecks.map((check: CheckItem, i) =>
            check.url ? (
              <a key={`${check.name}-${i}`} className="wb-check" href={check.url} target="_blank" rel="noreferrer" title={check.description ?? check.name}>
                <StateIcon state={check.state} size={12} /><span>{check.name}</span>
              </a>
            ) : (
              <div key={`${check.name}-${i}`} className="wb-check" title={check.description ?? check.name}>
                <StateIcon state={check.state} size={12} /><span>{check.name}</span>
              </div>
            ),
          )}
        </div>
      ) : null}
    </article>
  )
}

/* ─────────────────────────── Settings ─────────────────────────── */

/** Everything in the form except tokens (they are entered separately and never sent back by the host). */
type Draft = WorkboardSettings

function draftFrom(settings: PublicSettings | undefined): Draft {
  return settings ? normalizeSettings(settings) : { ...DEFAULT_SETTINGS }
}

function Check(props: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode; title?: string }): JSX.Element {
  return (
    <label className="wb-check-label" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />{props.children}
    </label>
  )
}

/** What the board shows. Hidden columns and Jira lists are not fetched, so they are not notified either. */
function BoardSettings(props: { draft: Draft; set: <K extends keyof Draft>(key: K, value: Draft[K]) => void }): JSX.Element {
  const { draft, set } = props
  const { t } = useI18n()
  const jiraOn = draft.showJira
  const prOn = draft.showPullRequests
  return (
    <>
      <small className="wb-muted-note">{t('settings.boardNote')}</small>
      <div className="wb-grid2">
        <div className="wb-field">
          <Check checked={draft.showJira} onChange={(v) => set('showJira', v)}><b>{t('settings.jiraColumn')}</b></Check>
          <div className={`wb-options${jiraOn ? '' : ' off'}`}>
            <Check checked={draft.showJiraSupport} onChange={(v) => set('showJiraSupport', v)}>{t('jira.support')}</Check>
            <Check checked={draft.showJiraAssigned} onChange={(v) => set('showJiraAssigned', v)}>{t('jira.assigned')}</Check>
            <Check checked={draft.showJiraMentions} onChange={(v) => set('showJiraMentions', v)}>{t('jira.mentions')}</Check>
            <Check checked={draft.jiraShowLinkedPrs} onChange={(v) => set('jiraShowLinkedPrs', v)}>{t('settings.linkedPrs')}</Check>
          </div>
        </div>
        <div className="wb-field">
          <Check checked={draft.showPullRequests} onChange={(v) => set('showPullRequests', v)}><b>{t('settings.prColumn')}</b></Check>
          <div className={`wb-options${prOn ? '' : ' off'}`}>
            <Check checked={draft.prShowPipeline} onChange={(v) => set('prShowPipeline', v)}>{t('settings.pipeline')}</Check>
            <Check checked={draft.prShowFailureReasons} onChange={(v) => set('prShowFailureReasons', v)}>{t('settings.failureReasons')}</Check>
            <Check checked={draft.prShowChecks} onChange={(v) => set('prShowChecks', v)}>{t('settings.checksList')}</Check>
            <Check checked={draft.prShowLabels} onChange={(v) => set('prShowLabels', v)}>{t('settings.labels')}</Check>
            <Check checked={draft.prShowLinkedIssues} onChange={(v) => set('prShowLinkedIssues', v)}>{t('settings.linkedKeys')}</Check>
            <Check checked={draft.prShowStats} onChange={(v) => set('prShowStats', v)}>{t('settings.stats')}</Check>
          </div>
        </div>
      </div>
      <div className="wb-field">
        <label>{t('settings.badges')}</label>
        <div className="wb-inline">
          <Check checked={draft.badgeFailingPrs} onChange={(v) => set('badgeFailingPrs', v)}>{t('settings.badgeFailing')}</Check>
          <Check checked={draft.badgeMentions} onChange={(v) => set('badgeMentions', v)}>{t('settings.badgeMentions')}</Check>
        </div>
      </div>
    </>
  )
}

/** The optional macOS desktop pet: whether it is shown and what it pops a speech bubble for. */
function PetSettings(props: {
  draft: Draft
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void
  pet: PetStatus | undefined
}): JSX.Element {
  const { draft, set, pet } = props
  const { t } = useI18n()
  const status = !pet
    ? null
    : !pet.installed
      ? t('settings.petNotInstalled')
      : !pet.running
        ? t('settings.petStopped')
        : pet.visible
          ? t('settings.petShown')
          : t('settings.petHidden')
  return (
    <>
      {status ? <small className="wb-muted-note">{t('settings.petStatus', { status })}</small> : null}
      <Check checked={draft.petVisible} onChange={(v) => set('petVisible', v)}>
        {t('settings.petVisible')}
      </Check>
      <div className="wb-field">
        <label>{t('settings.petBubbles')}</label>
        <div className={`wb-options${draft.petVisible ? '' : ' off'}`}>
          <Check checked={draft.petBubbleFailures} onChange={(v) => set('petBubbleFailures', v)}>{t('settings.petFailures')}</Check>
          <Check checked={draft.petBubbleBuilds} onChange={(v) => set('petBubbleBuilds', v)}>{t('settings.petBuilds')}</Check>
          <Check checked={draft.petBubbleReleases} onChange={(v) => set('petBubbleReleases', v)}>{t('settings.petReleases')}</Check>
          <Check checked={draft.petBubbleMentions} onChange={(v) => set('petBubbleMentions', v)}>{t('settings.petMentions')}</Check>
          <Check checked={draft.petBubbleAssignments} onChange={(v) => set('petBubbleAssignments', v)}>{t('settings.petAssignments')}</Check>
        </div>
        <small>{t('settings.petNote')}</small>
      </div>
    </>
  )
}

function NumberField(props: { value: number; min: number; max: number; onChange: (value: number) => void }): JSX.Element {
  return (
    <input className="wb-input" style={{ width: 80 }} type="number" min={props.min} max={props.max} value={props.value}
      onChange={(e) => props.onChange(Number(e.target.value))} />
  )
}

/** Optional DSH-IM notifications: bot / target pickers from DSH-IM, event switches and a test button. */
function ImSettings(props: {
  store: WorkboardStore
  draft: Draft
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void
}): JSX.Element {
  const { store, draft, set } = props
  const { t, ago } = useI18n()
  const [status, setStatus] = useState<ImStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ sent: boolean; error?: string } | null>(null)

  useEffect(() => {
    let alive = true
    void store.loadIm().then((value) => {
      if (alive) setStatus(value)
    })
    return () => {
      alive = false
    }
  }, [store])

  const bots = status?.bots ?? []
  const bot = bots.find((b) => b.botId === draft.imBotId)
  const test = async (): Promise<void> => {
    setTesting(true)
    setTestResult(await store.testIm(draft.imBotId, draft.imTargetId))
    setTesting(false)
  }

  if (status && !status.available) {
    return (
      <small className="wb-muted-note">{t('settings.imUnavailable')}</small>
    )
  }

  return (
    <>
      <label className="wb-check-label">
        <input type="checkbox" checked={draft.imEnabled} onChange={(e) => set('imEnabled', e.target.checked)} />
        {t('settings.imEnable')}
      </label>
      <div className="wb-field">
        <label>{t('settings.imBot')}</label>
        {bots.length > 0 ? (
          <select className="wb-input" value={draft.imBotId} onChange={(e) => { set('imBotId', e.target.value); set('imTargetId', '') }}>
            <option value="">{t('settings.imChooseBot')}</option>
            {bots.map((b) => <option key={b.botId} value={b.botId}>{b.channel} · {b.botId}</option>)}
          </select>
        ) : (
          <input className="wb-input" value={draft.imBotId} onChange={(e) => set('imBotId', e.target.value)} placeholder="bot_..." />
        )}
      </div>
      <div className="wb-field">
        <label>{t('settings.imTarget')}</label>
        {bot && bot.targets.length > 0 ? (
          <select className="wb-input" value={draft.imTargetId} onChange={(e) => set('imTargetId', e.target.value)}>
            <option value="">{t('settings.imChooseTarget')}</option>
            {bot.targets.map((target) => (
              <option key={target.targetId} value={target.targetId}>
                {target.name ? `${target.name} (${target.targetId})` : target.targetId} · {target.kind}
              </option>
            ))}
          </select>
        ) : (
          <input className="wb-input" value={draft.imTargetId} onChange={(e) => set('imTargetId', e.target.value)} placeholder={t('settings.imTargetPh')} />
        )}
        <small>{t('settings.imTargetNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.imEvents')}</label>
        <label className="wb-check-label"><input type="checkbox" checked={draft.imNotifyFailures} onChange={(e) => set('imNotifyFailures', e.target.checked)} />{t('settings.imFailures')}</label>
        <label className="wb-check-label"><input type="checkbox" checked={draft.imNotifyBuildSuccess} onChange={(e) => set('imNotifyBuildSuccess', e.target.checked)} />{t('settings.imBuilds')}</label>
        <label className="wb-check-label"><input type="checkbox" checked={draft.imNotifyReleaseDeployments} onChange={(e) => set('imNotifyReleaseDeployments', e.target.checked)} />{t('settings.imReleases')}</label>
        <label className="wb-check-label"><input type="checkbox" checked={draft.imNotifyAssignments} onChange={(e) => set('imNotifyAssignments', e.target.checked)} />{t('settings.imAssignments')}</label>
        <label className="wb-check-label"><input type="checkbox" checked={draft.imNotifyMentions} onChange={(e) => set('imNotifyMentions', e.target.checked)} />{t('settings.imMentions')}</label>
        <small>
          {t('settings.imNote')}
          {!draft.showPullRequests ? ` ${t('settings.imNoPrs')}` : ''}
          {!draft.showJira || !draft.showJiraMentions ? ` ${t('settings.imNoMentions')}` : ''}
          {!draft.showJira || (!draft.showJiraSupport && !draft.showJiraAssigned) ? ` ${t('settings.imNoAssignments')}` : ''}
        </small>
      </div>
      <div className="wb-inline">
        <button type="button" className="wb-btn" disabled={testing || !draft.imBotId || !draft.imTargetId} onClick={() => void test()}>
          {testing ? t('settings.imSending') : t('settings.imTest')}
        </button>
        {testResult ? (testResult.sent ? <span className="wb-pill ok">{t('settings.imSent')}</span> : <span className="wb-err-text">{testResult.error ?? t('settings.imNotSent')}</span>) : null}
      </div>
      {status?.last ? (
        <small className="wb-muted-note">
          {status.last.ok
            ? t('settings.imLastOk', { time: ago(status.last.at), n: status.last.events })
            : t('settings.imLastFailed', { time: ago(status.last.at), error: status.last.error ?? t('settings.unknownError') })}
        </small>
      ) : null}
      {status?.error ? <small className="wb-err-text">DSH-IM: {status.error}</small> : null}
    </>
  )
}

export function SettingsForm(props: { store: WorkboardStore }): JSX.Element {
  const { store } = props
  const state = useStore(store)
  const { t } = useI18n()
  const current = state.data?.settings
  const [draft, setDraft] = useState<Draft>(() => draftFrom(current))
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
    setDraft(draftFrom(current))
    setHydrated(true)
  }, [current, hydrated])

  const save = async (): Promise<void> => {
    // The language follows DSH (synced by the store), not this form's copy of it.
    const { language: _language, ...fields } = draft
    const ok = await store.saveSettings({ ...fields, jiraToken: jiraToken || undefined, githubToken: githubToken || undefined })
    if (ok) {
      setJiraToken('')
      setGithubToken('')
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    }
  }

  const github = state.data?.snapshot?.github
  const jiraSnap = state.data?.snapshot?.jira
  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => setDraft((d) => ({ ...d, [key]: value }))
  const releaseRegions = draft.releaseRegionPresets.split(',').flatMap((entry) => {
    const [label, environment] = entry.split('=', 2).map((value) => value.trim())
    return label && environment ? [{ label, environment }] : []
  })
  const releaseEnvSet = new Set(draft.releaseApprovalEnvironments.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean))
  const toggleReleaseRegion = (environment: string, enabled: boolean): void => {
    const values = draft.releaseApprovalEnvironments.split(',').map((value) => value.trim()).filter(Boolean)
    const next = values.filter((value) => value.toLowerCase() !== environment.toLowerCase())
    if (enabled) next.push(environment)
    set('releaseApprovalEnvironments', next.join(', '))
  }
  const jenkinsLabel = github?.jenkinsLabel ?? 'Jenkins'
  const jenkinsStatus = github?.jenkinsAuth === 'configured'
    ? t('settings.jenkinsOk')
    : github?.jenkinsAuth === 'missing-credentials'
      ? t('settings.jenkinsNoCreds')
      : t('settings.jenkinsNoUrl')

  return (
    <div className="wb-form wb-root-vars">
      <h4><IconBoard size={14} />{t('settings.board')}</h4>
      <BoardSettings draft={draft} set={set} />

      <h4 style={{ marginTop: 10 }}><IconBoard size={14} />{t('settings.window')}</h4>
      <div className="wb-field">
        <div className="wb-inline">
          <span>{t('settings.windowBefore')}</span>
          <input className="wb-input" style={{ width: 70 }} type="number" min={1} max={90} value={draft.windowDays}
            onChange={(e) => set('windowDays', Number(e.target.value))} />
          <span>{t('settings.windowAfter')}</span>
        </div>
        <small><Rich text={t('settings.windowNote')} /></small>
      </div>

      <h4 style={{ marginTop: 10 }}><IconJira />Jira</h4>
      <small className="wb-muted-note">
        <Rich text={t('settings.jiraEnv')} />
        {jiraSnap?.authSource ? <> {t('settings.currentSource')} <b>{sourceLabel(t, jiraSnap.authSource)}</b>{jiraSnap.site ? <> ({jiraSnap.site})</> : null}.</> : null}
      </small>
      <div className="wb-field">
        <label>{t('settings.siteUrl')}</label>
        <input className="wb-input" value={draft.jiraBaseUrl} onChange={(e) => set('jiraBaseUrl', e.target.value)} placeholder="https://your-domain.atlassian.net" />
      </div>
      <div className="wb-field">
        <label>{t('settings.email')}</label>
        <input className="wb-input" value={draft.jiraEmail} onChange={(e) => set('jiraEmail', e.target.value)} placeholder="you@example.com" />
      </div>
      <div className="wb-field">
        <label>{t('settings.apiToken')} {current?.hasJiraToken ? <span className="wb-pill ok" style={{ marginLeft: 6 }}>{t('settings.saved')}</span> : null}</label>
        <input className="wb-input" type="password" autoComplete="off" value={jiraToken} onChange={(e) => setJiraToken(e.target.value)}
          placeholder={current?.hasJiraToken ? t('settings.keepToken') : t('settings.pasteJiraToken')} />
        <small>
          {t('settings.createToken')} <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">id.atlassian.com - API tokens</a>.{' '}
          {t('settings.tokenStored')}
          {current?.hasJiraToken ? (
            <> <a href="#" onClick={(e) => { e.preventDefault(); void store.saveSettings({ clearJiraToken: true }) }}>{t('settings.clearToken')}</a></>
          ) : null}
        </small>
      </div>
      <div className="wb-field">
        <label>{t('settings.supportTypes')}</label>
        <input className="wb-input" value={draft.supportIssueTypes} onChange={(e) => set('supportIssueTypes', e.target.value)} placeholder={t('settings.supportTypesPh')} />
        <small>{t('settings.supportTypesNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.ignoredLabels')}</label>
        <input className="wb-input" value={draft.excludedLabels} onChange={(e) => set('excludedLabels', e.target.value)} placeholder={t('settings.ignoredLabelsPh')} />
        <small>{t('settings.ignoredLabelsNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.ignoredProjects')}</label>
        <input className="wb-input" value={draft.excludedProjects} onChange={(e) => set('excludedProjects', e.target.value)} placeholder={t('settings.ignoredProjectsPh')} />
        <small>{t('settings.ignoredProjectsNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.hiddenTypes')}</label>
        <input className="wb-input" value={draft.hiddenIssueTypes} onChange={(e) => set('hiddenIssueTypes', e.target.value)} placeholder={t('settings.hiddenTypesPh')} />
        <small>{t('settings.hiddenTypesNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.canceled')}</label>
        <input className="wb-input" value={draft.canceledStatuses} onChange={(e) => set('canceledStatuses', e.target.value)} placeholder={t('settings.canceledPh')} />
        <small>{t('settings.canceledNote')}</small>
      </div>
      <div className="wb-inline">
        <span>{t('settings.limitsBefore')}</span>
        <NumberField value={draft.maxJiraIssues} min={1} max={100} onChange={(v) => set('maxJiraIssues', v)} />
        <span>{t('settings.limitsMiddle')}</span>
        <NumberField value={draft.maxMentions} min={1} max={100} onChange={(v) => set('maxMentions', v)} />
        <span>{t('settings.limitsAfter')}</span>
      </div>

      <h4 style={{ marginTop: 10 }}><IconPr />GitHub</h4>
      <div className="wb-field">
        <label>{t('settings.prQuery')}</label>
        <textarea className="wb-input" value={draft.githubQuery} onChange={(e) => set('githubQuery', e.target.value)} />
        <small>
          <Rich text={t('settings.prQueryNote')} />{' '}
          <a href="#" onClick={(e) => { e.preventDefault(); set('githubQuery', DEFAULT_GITHUB_QUERY) }}>{t('settings.resetDefault')}</a>
        </small>
      </div>
      <div className="wb-inline">
        <span>{t('settings.prLimitBefore')}</span>
        <NumberField value={draft.maxPullRequests} min={1} max={100} onChange={(v) => set('maxPullRequests', v)} />
        <span>{t('settings.prLimitAfter')}</span>
      </div>
      <label className="wb-check-label">
        <input type="checkbox" checked={draft.includeMerged} onChange={(e) => set('includeMerged', e.target.checked)} />
        {t('settings.includeMerged')}
      </label>
      <div className="wb-field">
        <label>{t('settings.githubToken')}{current?.hasGithubToken ? <span className="wb-pill ok" style={{ marginLeft: 6 }}>{t('settings.saved')}</span> : null}</label>
        <input className="wb-input" type="password" autoComplete="off" value={githubToken} onChange={(e) => setGithubToken(e.target.value)}
          placeholder={current?.hasGithubToken ? t('settings.keepToken') : t('settings.useGh')} />
        <small>
          {t('settings.authSource', { source: github?.tokenSource ? sourceLabel(t, github.tokenSource) : github?.ok === false ? t('settings.unavailable') : '-' })}
          {current?.hasGithubToken ? (
            <> <a href="#" onClick={(e) => { e.preventDefault(); void store.saveSettings({ clearGithubToken: true }) }}>{t('settings.clearGh')}</a></>
          ) : null}
        </small>
      </div>
      <div className="wb-field">
        <label>{t('settings.jenkinsUrl', { name: jenkinsLabel })}</label>
        <input className="wb-input" value={draft.jenkinsUrl} onChange={(e) => set('jenkinsUrl', e.target.value)} placeholder="https://jenkins.example.com" />
        <small>{t('settings.jenkinsUrlNote', { status: jenkinsStatus })}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.jenkinsName')}</label>
        <input className="wb-input" value={draft.jenkinsName} onChange={(e) => set('jenkinsName', e.target.value)} placeholder={t('settings.jenkinsNamePh', { name: jenkinsLabel })} />
        <small>{t('settings.jenkinsNameNote')}</small>
      </div>
      <div className="wb-field">
        <label>{t('settings.jenkinsContexts')}</label>
        <input className="wb-input" value={draft.jenkinsContexts} onChange={(e) => set('jenkinsContexts', e.target.value)} placeholder="continuous-integration/jenkins" />
        <small><Rich text={t('settings.jenkinsContextsNote')} /></small>
      </div>
      <div className="wb-field">
        <label>{t('settings.envs')}</label>
        <input className="wb-input" value={draft.deployEnvironments} onChange={(e) => set('deployEnvironments', e.target.value)}
          placeholder="dev=development, qa, stg=staging|stage, prd=prod|production" />
        <small><Rich text={t('settings.envsNote')} /></small>
      </div>

      <h4 style={{ marginTop: 10 }}><IconPr />{t('settings.releaseAutomation')}</h4>
      <Check checked={draft.releaseApprovalEnabled} onChange={(v) => set('releaseApprovalEnabled', v)}>
        {t('settings.releaseEnable')}
      </Check>
      <div className={`wb-options${draft.releaseApprovalEnabled ? '' : ' off'}`}>
        <div className="wb-field">
          <label>{t('settings.releaseOrg')}</label>
          <input className="wb-input" value={draft.releaseOrganization} onChange={(e) => set('releaseOrganization', e.target.value)} placeholder="YourOrg" />
          <small>{t('settings.releaseOrgNote')}</small>
        </div>
        <div className="wb-field">
          <label>{t('settings.releaseRepos')}</label>
          <input className="wb-input" value={draft.releaseRepositories} onChange={(e) => set('releaseRepositories', e.target.value)} placeholder="YourOrg/service-a, YourOrg/service-b" />
          <small>{t('settings.releaseReposNote')}</small>
        </div>
        <div className="wb-field">
          <label>{t('settings.releaseWorkflow')}</label>
          <input className="wb-input" value={draft.releaseWorkflowName} onChange={(e) => set('releaseWorkflowName', e.target.value)} />
        </div>
        <div className="wb-field">
          <label>{t('settings.releaseRegions')}</label>
          <div className="wb-inline">
            {releaseRegions.map((region) => (
              <Check key={region.environment} checked={releaseEnvSet.has(region.environment.toLowerCase())}
                onChange={(enabled) => toggleReleaseRegion(region.environment, enabled)}>{region.label}</Check>
            ))}
          </div>
          <label>{t('settings.releaseRegionPresets')}</label>
          <input className="wb-input" value={draft.releaseRegionPresets} onChange={(e) => set('releaseRegionPresets', e.target.value)} />
          <small>{t('settings.releaseRegionPresetsNote')}</small>
          <label>{t('settings.releaseEnvs')}</label>
          <input className="wb-input" value={draft.releaseApprovalEnvironments} onChange={(e) => set('releaseApprovalEnvironments', e.target.value)} />
          <small>{t('settings.releaseNote')}</small>
        </div>
        <div className="wb-inline">
          <span>{t('settings.releasePollBefore')}</span>
          <NumberField value={draft.releasePollSeconds} min={15} max={300} onChange={(v) => set('releasePollSeconds', v)} />
          <span>{t('settings.releasePollAfter')}</span>
        </div>
      </div>

      <h4 style={{ marginTop: 10 }}><IconBoard size={14} />{t('settings.im')}</h4>
      <ImSettings store={store} draft={draft} set={set} />

      <h4 style={{ marginTop: 10 }}><IconBoard size={14} />{t('settings.pet')}</h4>
      <PetSettings draft={draft} set={set} pet={state.data?.pet} />

      <h4 style={{ marginTop: 10 }}><IconRefresh />{t('settings.refresh')}</h4>
      <div className="wb-inline">
        <label className="wb-check-label">
          <input type="checkbox" checked={draft.autoRefresh} onChange={(e) => set('autoRefresh', e.target.checked)} />{t('settings.autoRefresh')}
        </label>
        <input className="wb-input" style={{ width: 70 }} type="number" min={1} max={120} value={draft.refreshMinutes}
          onChange={(e) => set('refreshMinutes', Number(e.target.value))} />
        <span>{t('settings.minutes')}</span>
      </div>

      <div className="wb-inline" style={{ marginTop: 6 }}>
        <button type="button" className="wb-btn primary" disabled={state.saving} onClick={() => void save()}>{state.saving ? t('settings.saving') : t('settings.save')}</button>
        {saved ? <span className="wb-pill ok">{t('settings.saved')}</span> : null}
        {jiraSnap && !jiraSnap.ok && jiraSnap.configured ? <span className="wb-err-text">Jira: {jiraSnap.error}</span> : null}
      </div>
    </div>
  )
}

/** "Workboard" section in the settings page. */
export function SettingsSection(props: { store: WorkboardStore }): JSX.Element {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="wb-inline">
        <button type="button" className="wb-btn" onClick={() => props.store.open()}><IconBoard size={14} />{t('settings.open')}</button>
      </div>
      <SettingsForm store={props.store} />
    </div>
  )
}
