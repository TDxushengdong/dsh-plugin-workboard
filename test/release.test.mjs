import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { environmentAllowed, extractReleaseVersion, formatReleaseMessage, matchingProductionRun, ReleaseApprovalWorker, repositoryAllowed, selectApprovableDeployments } from '../lib/release.js'
import { normalizeSettings } from '../lib/shared.js'

const run = { id: 101, name: '🔒 Deploy (PRD)', event: 'workflow_dispatch', status: 'in_progress', conclusion: null, head_branch: '3.57.3', created_at: '2026-11-04T08:43:43Z', updated_at: '2026-11-04T09:26:38Z', html_url: 'https://github.com/ExampleOrg/example-service/actions/runs/101' }
const pr = { key: 'exampleorg/example-service#1', repo: 'ExampleOrg/example-service', number: 1, title: 'chore(master): release 3.57.3', url: 'https://github.com/ExampleOrg/example-service/pull/1', version: '3.57.3', mergedAt: '2026-11-04T08:22:13Z', approvedAt: '2026-11-04T08:00:00Z' }
const releaseSettings = (overrides = {}) => normalizeSettings({ releaseApprovalEnabled: true, releaseOrganization: 'ExampleOrg', releaseRepositories: 'ExampleOrg/*', releaseApprovalEnvironments: 'prod-uk, prod-ca', ...overrides })

test('pet release reminders and automatic regions are user-configurable', () => {
  const defaults = normalizeSettings({})
  assert.equal(defaults.petBubbleReleases, true)
  const custom = normalizeSettings({ petBubbleReleases: false, releaseApprovalEnvironments: 'prod-uk, prod-eu' })
  assert.equal(custom.petBubbleReleases, false)
  assert.equal(custom.releaseApprovalEnvironments, 'prod-uk, prod-eu')
})

test('repository allowlist accepts only exact names or trusted trailing-star prefixes', () => {
  assert.equal(repositoryAllowed('ExampleOrg/service-a', 'ExampleOrg/service-a'), true)
  assert.equal(repositoryAllowed('ExampleOrg/service-b', 'ExampleOrg/service-*'), true)
  assert.equal(repositoryAllowed('ExampleOrg/admin', 'ExampleOrg/service-*'), false)
  assert.equal(repositoryAllowed('OtherOrg/service-a', 'ExampleOrg/*'), false)
})

test('extracts release-please versions including trailing period', () => {
  assert.equal(extractReleaseVersion('chore(master): release 3.57.2'), '3.57.2')
  assert.equal(extractReleaseVersion('chore(master): release 2.3.0.'), '2.3.0')
  assert.equal(extractReleaseVersion('feat: something else'), null)
})

test('matches production action only when repo PR version and post-merge timing agree', () => {
  assert.equal(matchingProductionRun([run], pr, '🔒 Deploy (PRD)')?.id, 101)
  assert.equal(matchingProductionRun([{ ...run, head_branch: '3.57.4' }], pr, '🔒 Deploy (PRD)'), null)
  assert.equal(matchingProductionRun([{ ...run, name: '🔒 Snyk Container Scan' }], pr, '🔒 Deploy (PRD)'), null)
  assert.equal(matchingProductionRun([{ ...run, name: '🔒 Deploy (PRD) copy' }], pr, '🔒 Deploy (PRD)'), null)
  assert.equal(matchingProductionRun([{ ...run, created_at: '2026-11-04T08:00:00Z' }], pr, '🔒 Deploy (PRD)'), null)
  const completed = { ...run, id: 100, status: 'completed', conclusion: 'failure', created_at: '2026-11-04T09:00:00Z' }
  const active = { ...run, id: 102, created_at: '2026-11-04T08:50:00Z' }
  assert.equal(matchingProductionRun([completed, active], pr, '🔒 Deploy (PRD)')?.id, 102)
})

test('exact and glob environment allowlists select only configured regions with permission', () => {
  assert.equal(environmentAllowed('service-prod-uk-rollout-15%', ['*prod-uk*']), true)
  assert.equal(environmentAllowed('service-prod-ap-rollout-15%', ['*prod-uk*']), false)
  const pending = [
    { environment: { id: 1, name: 'service-prod-uk-rollout-15%' }, current_user_can_approve: true },
    { environment: { id: 2, name: 'prod-ca' }, current_user_can_approve: false },
    { environment: { id: 3, name: 'prod-ap' }, current_user_can_approve: true },
  ]
  const result = selectApprovableDeployments(pending, ['*prod-uk*', 'prod-ca'])
  assert.deepEqual(result.approvable.map((item) => item.environment.id), [1])
  assert.deepEqual(result.blocked.map((item) => item.environment.id), [2])
})

function graph(prs) {
  return { data: { viewer: { login: 'release-reviewer' }, search: { nodes: prs.map((item) => ({ number: item.number, title: item.title, url: item.url, state: 'MERGED', mergedAt: item.mergedAt, repository: { nameWithOwner: item.repo }, reviews: { nodes: [{ submittedAt: item.approvedAt, author: { login: 'release-reviewer' } }] } })) } } }
}

test('cross-service worker baselines old approvals then tracks a newly approved PR and exact version run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workboard-release-test-')); const statePath = join(dir, 'state.json')
  const settings = releaseSettings({ language: 'zh' })
  const old = { ...pr, number: 1, key: 'exampleorg/example-service#1' }
  const fresh = { ...pr, repo: 'ExampleOrg/another-service', number: 398, key: 'exampleorg/another-service#398', version: '3.4.0', title: 'chore(master): release 3.4.0', url: 'https://github.com/ExampleOrg/another-service/pull/398' }
  let prs = [old]; let actionRuns = []; const approvals = []; const notifications = []
  const request = async (_token, path, init = {}) => {
    if (path === '/graphql') return graph(prs)
    if (path.includes('/actions/runs?')) return { workflow_runs: actionRuns }
    if (path.endsWith('/pending_deployments') && init.method === 'POST') { approvals.push(JSON.parse(init.body)); return {} }
    if (path.endsWith('/pending_deployments')) return [{ environment: { id: 11, name: 'prod-uk' }, current_user_can_approve: true }]
    if (/\/actions\/runs\/\d+$/.test(path)) return actionRuns[0]
    throw new Error(`Unexpected request: ${path}`)
  }
  const worker = new ReleaseApprovalWorker({ statePath, getSettings: () => settings, getToken: async () => 'test', request, notify: async (m) => { notifications.push(m); return true }, log: () => {} })
  try {
    await worker.tick(true)
    prs = [fresh, old]
    actionRuns = [{ ...run, id: 202, head_branch: '3.4.0', html_url: 'https://github.com/ExampleOrg/another-service/actions/runs/202' }]
    await worker.tick(true)
    assert.deepEqual(approvals[0].environment_ids, [11])
    actionRuns = [{ ...actionRuns[0], status: 'completed', conclusion: 'success' }]
    await worker.tick(true)
    assert.equal(notifications.length, 1)
    assert.match(notifications[0], /another-service 3\.4\.0/)
    assert.match(notifications[0], /release PR #398/)
    const state = JSON.parse(await readFile(statePath, 'utf8'))
    assert.equal(state.version, 2); assert.equal(state.records[0].repo, 'ExampleOrg/another-service')
    assert.equal(state.recentReleases.find((item) => item.repo === 'ExampleOrg/another-service')?.runId, 202)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('idle worker limits organization PR discovery to once per minute', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workboard-release-rate-')); const statePath = join(dir, 'state.json')
  const settings = releaseSettings(); let graphqlCalls = 0
  const request = async (_token, path) => { if (path === '/graphql') { graphqlCalls += 1; return graph([]) } throw new Error(`Unexpected request: ${path}`) }
  const worker = new ReleaseApprovalWorker({ statePath, getSettings: () => settings, getToken: async () => 'test', request, notify: async () => true, log: () => {} })
  try { await worker.tick(true); await worker.tick(false); assert.equal(graphqlCalls, 1) } finally { await rm(dir, { recursive: true, force: true }) }
})

test('changing configured regions preserves a release already waiting for its action', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workboard-release-policy-')); const statePath = join(dir, 'state.json')
  let settings = releaseSettings()
  const request = async (_token, path) => {
    if (path === '/graphql') return graph([])
    if (path.includes('/actions/runs?')) return { workflow_runs: [] }
    throw new Error(`Unexpected request: ${path}`)
  }
  const worker = new ReleaseApprovalWorker({ statePath, getSettings: () => settings, getToken: async () => 'test', request, notify: async () => true, log: () => {} })
  try {
    await worker.tick(true)
    const state = JSON.parse(await readFile(statePath, 'utf8')); state.pendingPullRequests = [pr]
    await writeFile(statePath, JSON.stringify(state))
    settings = normalizeSettings({ ...settings, releaseApprovalEnvironments: 'prod-uk, prod-eu' })
    await worker.tick(true)
    const after = JSON.parse(await readFile(statePath, 'utf8'))
    assert.deepEqual(after.pendingPullRequests.map((item) => item.key), [pr.key])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('completed release retries local notification without re-fetching the run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workboard-release-completed-')); const statePath = join(dir, 'state.json')
  const settings = releaseSettings(); let requests = 0; let notifications = 0
  const request = async (_token, path) => { requests += 1; if (path === '/graphql') return graph([]); throw new Error(`Unexpected request: ${path}`) }
  const worker = new ReleaseApprovalWorker({ statePath, getSettings: () => settings, getToken: async () => 'test', request, notify: async () => { notifications += 1; return false }, log: () => {} })
  try {
    await worker.tick(true)
    const state = JSON.parse(await readFile(statePath, 'utf8'))
    state.records = [{ runId: 7, name: run.name, repo: pr.repo, prNumber: pr.number, prUrl: pr.url, version: pr.version, url: run.html_url, createdAt: run.created_at, status: 'completed', conclusion: 'success', completedAt: run.updated_at, approvals: [], cannotApprove: [] }]
    await writeFile(statePath, JSON.stringify(state)); requests = 0
    await worker.tick(false)
    assert.equal(requests, 0)
    assert.equal(notifications, 1)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('re-enabling baselines approvals created while automation was disabled', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'workboard-release-rearm-')); const statePath = join(dir, 'state.json')
  let settings = releaseSettings(); let prs = []
  const request = async (_token, path) => {
    if (path === '/graphql') return graph(prs)
    if (path.includes('/actions/runs?')) return { workflow_runs: [] }
    throw new Error(`Unexpected request: ${path}`)
  }
  const worker = new ReleaseApprovalWorker({ statePath, getSettings: () => settings, getToken: async () => 'test', request, notify: async () => true, log: () => {} })
  try {
    await worker.tick(true)
    settings = releaseSettings({ releaseApprovalEnabled: false }); await worker.tick(true)
    prs = [pr]; settings = releaseSettings(); await worker.tick(true)
    const state = JSON.parse(await readFile(statePath, 'utf8'))
    assert.equal(state.enabled, true)
    assert.deepEqual(state.pendingPullRequests, [])
    assert.ok(state.seenPullRequests.includes(pr.key))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('completion message names service, matching release PR and duration', () => {
  const text = formatReleaseMessage({ runId: 1, name: run.name, repo: pr.repo, prNumber: pr.number, prUrl: pr.url, version: pr.version, url: run.html_url, createdAt: run.created_at, completedAt: run.updated_at, status: 'completed', conclusion: 'success', approvals: ['prod-uk'], cannotApprove: [] }, 'zh', 'completed')
  assert.match(text, /example-service 3\.57\.3/); assert.match(text, /release PR #1/); assert.match(text, /43 分钟/)
})
