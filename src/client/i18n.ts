/**
 * UI copy in English and Chinese, following the DSH language (Settings > General > Language).
 *
 * The dictionaries are registered with the DSH `locale` service under {@link NS}; `useI18n()` re-renders on a
 * language switch, so the board, the settings section and the sidebar entry change language without a reload.
 * Supported DSH profiles provide the locale service; the helpers retain an English fallback for defensive rendering.
 * Inline code in a message is written in backticks and rendered by `Rich` in board.tsx.
 */
import { useSyncExternalStore } from 'react'

export const NS = 'dsh-plugin-workboard'

const en = {
  'app.name': 'Workboard',
  'app.tagline': 'Jira + GitHub PRs',

  'time.justNow': 'just now',
  'time.minutes': '{n}m ago',
  'time.hours': '{n}h ago',
  'time.days': '{n}d ago',

  'state.success': 'Passed',
  'state.failure': 'Failed',
  'state.pending': 'Running',
  'state.skipped': 'Skipped',
  'state.neutral': 'Neutral',
  'state.inactive': 'Superseded',
  'state.none': 'No checks',

  'sidebar.failing': '{n} PR(s) failing',
  'sidebar.mentions': '{n} new Jira mention(s)',

  'header.updated': 'Updated {time}',
  'header.notFetched': 'Not fetched yet',
  'header.failing': '{n} PR(s) failing',
  'header.filter': 'Filter: key / title / repo / label...',
  'header.attention': 'Needs attention',
  'header.attentionTip': 'Support tickets, plus issues and PRs with failing checks, requested changes or conflicts',
  'header.refresh': 'Refresh',
  'header.refreshing': 'Refreshing...',
  'header.settings': 'Settings',
  'header.close': 'Close (Esc)',

  'board.allHidden': 'Every part of the board is hidden.',
  'board.chooseShown': 'Choose what to show',
  'board.window': 'last {n}d',
  'board.windowJiraTip': 'Only issues with activity inside the time window (settings)',
  'board.windowPrTip': 'Only PRs updated inside the time window (settings)',
  'board.fetchingJira': 'Fetching Jira...',
  'board.fetching': 'Fetching...',
  'board.notFetched': 'Not fetched yet, click Refresh',
  'board.noData': 'No data yet, click Refresh',
  'board.jiraTruncated': 'Lists are cut at {n} issues; raise the limit in settings to see more.',
  'board.prTruncated': 'Showing the first {n} of {total} matching PRs; raise the limit in settings or narrow the PR query.',
  'board.more': 'more',
  'board.done': '{n} done',
  'board.new': 'New',
  'board.newCount': '{n} new',

  'jira.support': 'Support tickets & bugs',
  'jira.assigned': 'Assigned to me by others',
  'jira.mentions': 'Mentions',
  'jira.noSupport': 'Nothing assigned to you',
  'jira.noAssigned': 'Nothing new',
  'jira.noMentions': 'No recent mentions',
  'jira.mentionsError': 'Mentions unavailable: {error}',
  'jira.notConfigured': 'Jira is not configured. Set it in settings or export the ATLASSIAN_* variables in your shell.',
  'jira.configure': 'Configure',
  'jira.failed': 'Jira fetch failed: {error}',
  'jira.priority': 'Priority: {name}',
  'jira.from': 'from {name}',
  'jira.in': 'in',

  'pr.title': 'My pull requests',
  'pr.failingBadge': '{n} failing',
  'pr.failingTip': 'PRs with at least one failing check, build or deployment (one per PR)',
  'pr.githubFailed': 'GitHub fetch failed: {error}',
  'pr.showingFrom': ' (showing data from {time})',
  'pr.noMatch': 'No matching PRs',
  'pr.group.failing': 'Failing',
  'pr.group.running': 'Running',
  'pr.group.open': 'Open',
  'pr.group.merged': 'Merged',
  'pr.merged': 'Merged',
  'pr.mergedAt': 'Merged {time}',
  'pr.draft': 'Draft',
  'pr.approved': 'Approved',
  'pr.changesRequested': 'Changes requested',
  'pr.reviewRequired': 'Review required',
  'pr.conflicts': 'Conflicts',
  'pr.behind': 'Behind base',
  'pr.locate': 'Locate on the board',
  'pr.linesChanged': 'Lines changed',
  'pr.comments': '{n} comments',
  'pr.checksTip': 'Expand / collapse GitHub checks',
  'pr.checks': 'checks',
  'pr.hide': 'hide',
  'pr.githubChecks': 'GitHub checks: {state}',
  'pr.needsAuth': 'To see why it failed, export `JENKINS_USER` and `JENKINS_API_TOKEN` in your shell and set the {name} URL in settings.',

  'settings.board': 'Board',
  'settings.boardNote': 'Hidden columns and Jira lists are not fetched at all (no API calls, no errors), so the IM messages and the desktop pet skip them too. Card details and badges only change what is drawn.',
  'settings.jiraColumn': 'Jira column',
  'settings.linkedPrs': 'Linked PRs on each issue',
  'settings.prColumn': 'Pull request column',
  'settings.pipeline': 'Pipeline (CI, Jenkins, deployments)',
  'settings.failureReasons': 'Why it failed',
  'settings.checksList': 'GitHub checks list',
  'settings.labels': 'Labels',
  'settings.linkedKeys': 'Linked Jira keys',
  'settings.stats': 'Lines changed and comments',
  'settings.badges': 'Sidebar badges',
  'settings.badgeFailing': 'Failing PRs',
  'settings.badgeMentions': 'New Jira mentions',

  'settings.window': 'Time window',
  'settings.windowBefore': 'Only show Jira issues, mentions and PRs with activity in the last',
  'settings.windowAfter': 'days',
  'settings.windowNote': 'Default 14 days (one two-week sprint). Jira: updated inside the window, and done issues only if finished inside it. PRs: pushes, comments or reviews inside the window (not applied when the PR query already contains `updated:`).',

  'settings.jiraEnv': 'Empty fields fall back to `ATLASSIAN_SITE_NAME` / `ATLASSIAN_USER_EMAIL` / `ATLASSIAN_API_TOKEN` (or `JIRA_URL` / `JIRA_USERNAME` / `JIRA_API_TOKEN`), read from the app environment or your login shell.',
  'settings.currentSource': 'Current source:',
  'settings.siteUrl': 'Site URL',
  'settings.email': 'Account email',
  'settings.apiToken': 'API token',
  'settings.saved': 'Saved',
  'settings.keepToken': 'Leave empty to keep the saved token',
  'settings.pasteJiraToken': 'Paste an Atlassian API token',
  'settings.createToken': 'Create one at',
  'settings.tokenStored': 'Stored only on this machine in the DSH data directory (plugins/dsh-plugin-workboard/settings.json, mode 600).',
  'settings.clearToken': 'Clear token',
  'settings.supportTypes': 'Support ticket issue types',
  'settings.supportTypesPh': 'e.g. Support, Bug',
  'settings.supportTypesNote': 'Comma-separated. Issues of these types assigned to you are listed under "Support tickets & bugs".',
  'settings.ignoredLabels': 'Ignored labels',
  'settings.ignoredLabelsPh': 'e.g. automation, noise',
  'settings.ignoredLabelsNote': 'Issues with any of these labels are hidden everywhere (useful for automation-generated tickets).',
  'settings.ignoredProjects': 'Ignored projects',
  'settings.ignoredProjectsPh': 'Project keys, e.g. OPS, CHG',
  'settings.ignoredProjectsNote': 'Issues and mentions from these Jira projects are hidden everywhere.',
  'settings.hiddenTypes': 'Hidden issue types',
  'settings.hiddenTypesPh': 'e.g. Epic',
  'settings.hiddenTypesNote': 'Comma-separated. Issues of these types are never listed. Empty: show every type.',
  'settings.canceled': 'Canceled statuses',
  'settings.canceledPh': "e.g. Canceled, Won't Do",
  'settings.canceledNote': 'Comma-separated status names (case-insensitive). Issues in these statuses are hidden like canceled work.',
  'settings.limitsBefore': 'Up to',
  'settings.limitsMiddle': 'issues per list and',
  'settings.limitsAfter': 'mentions',

  'settings.prQuery': 'PR search query',
  'settings.prQueryNote': 'GitHub search syntax, e.g. append `org:your-org`. Closed-unmerged PRs are hidden.',
  'settings.resetDefault': 'Reset to default',
  'settings.prLimitBefore': 'Fetch up to',
  'settings.prLimitAfter': 'pull requests (the board says so when more match)',
  'settings.includeMerged': 'Include merged PRs (to follow their deployments)',
  'settings.githubToken': 'Personal access token (optional)',
  'settings.useGh': 'Leave empty to use the gh CLI login',
  'settings.authSource': 'Current auth source: {source}.',
  'settings.unavailable': 'unavailable',
  'settings.clearGh': 'Clear token and use gh CLI',
  'settings.jenkinsUrl': '{name} (Jenkins) URL',
  'settings.jenkinsUrlNote': 'Used to read failed stages and console errors. Credentials are only sent to this origin. Status: {status}.',
  'settings.jenkinsOk': 'credentials found',
  'settings.jenkinsNoCreds': 'credentials missing: export JENKINS_USER / JENKINS_API_TOKEN in your shell',
  'settings.jenkinsNoUrl': 'set the URL to read failure details',
  'settings.jenkinsName': 'Jenkins display name',
  'settings.jenkinsNamePh': 'Empty: from the host name (now "{name}")',
  'settings.jenkinsNameNote': 'How Jenkins builds are labeled on cards and in messages.',
  'settings.jenkinsContexts': 'Jenkins status names',
  'settings.jenkinsContextsNote': 'Comma-separated prefixes of GitHub commit status names that are Jenkins builds; the rest of the name becomes the build name (e.g. `continuous-integration/jenkins/pr-merge` is shown as `pr-merge`). Statuses linking to the Jenkins URL always count.',
  'settings.envs': 'Deployment environments',
  'settings.envsNote': 'In pipeline order. `name=alias|alias` groups GitHub deployment environments under one name (e.g. `routing-production-eu` becomes `prd`). Other environments are shown as they are, after these.',
  'settings.releaseAutomation': 'Production release automation',
  'settings.releaseEnable': 'Treat my approved release PRs as releases to monitor and auto-approve',
  'settings.releaseOrg': 'GitHub organization',
  'settings.releaseOrgNote': 'A release is eligible only when you submitted an APPROVED review, the PR is merged, its title contains a semantic release version, and the production Action uses the same version.',
  'settings.releaseRepos': 'Repository allowlist',
  'settings.releaseReposNote': 'Comma-separated exact owner/repo names. A trailing * is allowed for a trusted prefix.',
  'settings.releaseWorkflow': 'Exact production workflow name',
  'settings.releaseRegions': 'Regions to auto-approve',
  'settings.releaseRegionPresets': 'Region toggle mapping',
  'settings.releaseRegionPresetsNote': 'Comma-separated LABEL=environment pairs used by the quick toggles.',
  'settings.releaseEnvs': 'Exact environment allowlist (editable)',
  'settings.releaseNote': 'Safety allowlist: only these exact environment names are approved. Existing approved release PRs are baselined when first enabled; only future approvals/merges are automated.',
  'settings.releaseDiscoveryBefore': 'Scan approved release PRs from the last',
  'settings.releaseDiscoveryAfter': 'days',
  'settings.releasePollBefore': 'Check active releases every',
  'settings.releasePollAfter': 'seconds',
  'release.title': 'Production release automation',
  'release.window': 'Last {n} days',
  'release.scanned': 'Scanned {time}',
  'release.waitingAction': 'Waiting for Action',
  'release.queued': 'Queued',
  'release.running': 'Deploying',
  'release.needsApproval': 'Needs approval',
  'release.success': 'Released',
  'release.failed': 'Failed',
  'release.approved': 'Approved: {regions}',
  'release.blocked': 'Blocked: {regions}',
  'release.empty': 'No production releases in the last 5 days.',
  'release.disabled': 'Production release automation is disabled.',

  'settings.im': 'IM notifications (DSH-IM, optional)',
  'settings.imUnavailable': 'DSH-IM is not loaded in this DSH, so IM notifications are unavailable. Install and enable the DSH-IM plugin to use them; the board works the same without it.',
  'settings.imEnable': 'Push new events to an IM chat through DSH-IM',
  'settings.imBot': 'Bot',
  'settings.imChooseBot': 'Choose a bot',
  'settings.imTarget': 'Delivery target',
  'settings.imChooseTarget': 'Choose a target',
  'settings.imTargetPh': 'Target ID',
  'settings.imTargetNote': 'Targets are created in Settings > IM Bot > bot settings > New target (send the bot a message first so the chat appears there).',
  'settings.imEvents': 'Notify me about',
  'settings.imFailures': 'A PR starts failing (CI, Jenkins or deployment), with the reason',
  'settings.imBuilds': 'A Jenkins build of my PR passes (e.g. branch / pr-merge)',
  'settings.imReleases': 'A monitored production release needs approval or finishes',
  'settings.imAssignments': 'A Jira issue is newly assigned to me',
  'settings.imMentions': 'Someone mentions me in a Jira comment',
  'settings.imNote': 'Each event is sent once; events from one refresh are combined into a single message. Works while DSH is running. Messages use the DSH language.',
  'settings.imNoPrs': 'PR events are off while the pull request column is hidden.',
  'settings.imNoMentions': 'Mention events are off while Jira mentions are hidden.',
  'settings.imNoAssignments': 'Assignment events are off while the Jira issue lists are hidden.',
  'settings.imTest': 'Send test message',
  'settings.imSending': 'Sending...',
  'settings.imSent': 'Sent',
  'settings.imNotSent': 'Not sent',
  'settings.imLastOk': 'Last notification {time}: sent {n} event(s)',
  'settings.imLastFailed': 'Last notification {time}: failed ({error})',
  'settings.unknownError': 'unknown error',

  'settings.pet': 'Desktop pet (macOS, optional)',
  'settings.petStatus': 'Status: {status}',
  'settings.petNotInstalled': 'Not installed. Install it with pet/install.sh in the plugin directory; it then follows these settings.',
  'settings.petStopped': 'Installed but not running (it starts at login, or open WorkboardPet in ~/Applications).',
  'settings.petShown': 'Running and shown.',
  'settings.petHidden': 'Running, hidden.',
  'settings.petVisible': 'Show the pet on the desktop',
  'settings.petBubbles': 'Speech bubble when',
  'settings.petFailures': 'A PR starts failing',
  'settings.petBuilds': 'A Jenkins build of my PR passes',
  'settings.petReleases': 'A production release completes, fails, or needs manual approval',
  'settings.petMentions': 'Someone mentions me in Jira',
  'settings.petAssignments': 'A Jira issue is newly assigned to me',
  'settings.petNote': 'The pet shows what the board shows (columns, lists, failure reasons and badges above) in the DSH language and applies changes within a few seconds. While hidden it keeps track quietly, so showing it again does not replay old events.',

  'settings.refresh': 'Refresh',
  'settings.autoRefresh': 'Auto refresh every',
  'settings.minutes': 'minutes',
  'settings.save': 'Save and refresh',
  'settings.saving': 'Saving...',
  'settings.open': 'Open workboard',

  'source.settings': 'settings',
  'source.settings token': 'settings token',
  'source.environment': 'environment',
  'source.environment variable': 'environment variable',
  'source.login shell environment': 'login shell environment',
  'source.gh CLI login': 'gh CLI login',

  'error.backend': 'Cannot reach the plugin backend: {error}',
  'error.refresh': 'Refresh failed: {error}',
  'error.save': 'Save failed: {error}',
}

export type Key = keyof typeof en

const zh: Record<Key, string> = {
  'app.name': '工作看板',
  'app.tagline': 'Jira + GitHub PR',

  'time.justNow': '刚刚',
  'time.minutes': '{n} 分钟前',
  'time.hours': '{n} 小时前',
  'time.days': '{n} 天前',

  'state.success': '通过',
  'state.failure': '失败',
  'state.pending': '运行中',
  'state.skipped': '已跳过',
  'state.neutral': '中性',
  'state.inactive': '已被替代',
  'state.none': '没有检查',

  'sidebar.failing': '{n} 个 PR 失败',
  'sidebar.mentions': '{n} 条新的 Jira 提及',

  'header.updated': '更新于 {time}',
  'header.notFetched': '尚未获取',
  'header.failing': '{n} 个 PR 失败',
  'header.filter': '筛选：编号 / 标题 / 仓库 / 标签...',
  'header.attention': '需要处理',
  'header.attentionTip': '支持工单，以及检查失败、被要求修改或有冲突的 issue 和 PR',
  'header.refresh': '刷新',
  'header.refreshing': '刷新中...',
  'header.settings': '设置',
  'header.close': '关闭 (Esc)',

  'board.allHidden': '面板的所有部分都已隐藏。',
  'board.chooseShown': '选择要显示的内容',
  'board.window': '近 {n} 天',
  'board.windowJiraTip': '只显示时间窗口内有活动的 issue（见设置）',
  'board.windowPrTip': '只显示时间窗口内有更新的 PR（见设置）',
  'board.fetchingJira': '正在获取 Jira...',
  'board.fetching': '正在获取...',
  'board.notFetched': '尚未获取，请点击刷新',
  'board.noData': '暂无数据，请点击刷新',
  'board.jiraTruncated': '每个列表最多显示 {n} 条；在设置中提高上限可查看更多。',
  'board.prTruncated': '显示了 {total} 个匹配 PR 中的前 {n} 个；可在设置中提高上限或缩小 PR 查询范围。',
  'board.more': '更多',
  'board.done': '{n} 个已完成',
  'board.new': '新',
  'board.newCount': '{n} 条新',

  'jira.support': '支持工单与缺陷',
  'jira.assigned': '别人分配给我的',
  'jira.mentions': '提及我的',
  'jira.noSupport': '没有分配给你的工单',
  'jira.noAssigned': '暂无新分配',
  'jira.noMentions': '最近没有人提及你',
  'jira.mentionsError': '无法获取提及：{error}',
  'jira.notConfigured': 'Jira 尚未配置。请在设置中填写，或在 shell 中导出 ATLASSIAN_* 环境变量。',
  'jira.configure': '去配置',
  'jira.failed': 'Jira 获取失败：{error}',
  'jira.priority': '优先级：{name}',
  'jira.from': '来自 {name}',
  'jira.in': '在',

  'pr.title': '我的 PR',
  'pr.failingBadge': '{n} 个失败',
  'pr.failingTip': '至少有一个检查、构建或部署失败的 PR（每个 PR 计一次）',
  'pr.githubFailed': 'GitHub 获取失败：{error}',
  'pr.showingFrom': '（显示的是 {time}的数据）',
  'pr.noMatch': '没有匹配的 PR',
  'pr.group.failing': '失败',
  'pr.group.running': '运行中',
  'pr.group.open': '进行中',
  'pr.group.merged': '已合并',
  'pr.merged': '已合并',
  'pr.mergedAt': '合并于 {time}',
  'pr.draft': '草稿',
  'pr.approved': '已批准',
  'pr.changesRequested': '要求修改',
  'pr.reviewRequired': '待评审',
  'pr.conflicts': '有冲突',
  'pr.behind': '落后于基线',
  'pr.locate': '在面板中定位',
  'pr.linesChanged': '改动行数',
  'pr.comments': '{n} 条评论',
  'pr.checksTip': '展开 / 收起 GitHub 检查',
  'pr.checks': '检查',
  'pr.hide': '收起',
  'pr.githubChecks': 'GitHub 检查：{state}',
  'pr.needsAuth': '要查看失败原因，请在 shell 中导出 `JENKINS_USER` 和 `JENKINS_API_TOKEN`，并在设置中填写 {name} 地址。',

  'settings.board': '面板',
  'settings.boardNote': '隐藏的栏和 Jira 列表完全不会获取（不调接口、不报错），IM 消息和桌面宠物也会跳过它们。卡片细节和角标只影响显示。',
  'settings.jiraColumn': 'Jira 栏',
  'settings.linkedPrs': '每个 issue 下显示关联的 PR',
  'settings.prColumn': 'PR 栏',
  'settings.pipeline': '流水线（CI、Jenkins、部署）',
  'settings.failureReasons': '失败原因',
  'settings.checksList': 'GitHub 检查列表',
  'settings.labels': '标签',
  'settings.linkedKeys': '关联的 Jira 编号',
  'settings.stats': '改动行数和评论数',
  'settings.badges': '侧栏角标',
  'settings.badgeFailing': '失败的 PR',
  'settings.badgeMentions': '新的 Jira 提及',

  'settings.window': '时间窗口',
  'settings.windowBefore': '只显示最近',
  'settings.windowAfter': '天内有活动的 Jira issue、提及和 PR',
  'settings.windowNote': '默认 14 天（一个两周的迭代）。Jira：窗口内有更新的 issue；已完成的只保留窗口内完成的。PR：窗口内有推送、评论或评审的（PR 查询里已写了 `updated:` 时不再追加）。',

  'settings.jiraEnv': '留空的字段会依次使用 `ATLASSIAN_SITE_NAME` / `ATLASSIAN_USER_EMAIL` / `ATLASSIAN_API_TOKEN`（或 `JIRA_URL` / `JIRA_USERNAME` / `JIRA_API_TOKEN`），从应用环境或登录 shell 中读取。',
  'settings.currentSource': '当前来源：',
  'settings.siteUrl': '站点地址',
  'settings.email': '账号邮箱',
  'settings.apiToken': 'API Token',
  'settings.saved': '已保存',
  'settings.keepToken': '留空则保留已保存的 Token',
  'settings.pasteJiraToken': '粘贴 Atlassian API Token',
  'settings.createToken': '在这里创建：',
  'settings.tokenStored': '只保存在本机的 DSH 数据目录中（plugins/dsh-plugin-workboard/settings.json，权限 600）。',
  'settings.clearToken': '清除 Token',
  'settings.supportTypes': '算作支持工单的 issue 类型',
  'settings.supportTypesPh': '例如 Support, Bug',
  'settings.supportTypesNote': '用逗号分隔。分配给你的这些类型的 issue 会列在“支持工单与缺陷”中。',
  'settings.ignoredLabels': '忽略的标签',
  'settings.ignoredLabelsPh': '例如 automation, noise',
  'settings.ignoredLabelsNote': '带有任一这些标签的 issue 在所有地方都隐藏（适合自动化生成的工单）。',
  'settings.ignoredProjects': '忽略的项目',
  'settings.ignoredProjectsPh': '项目 key，例如 OPS, CHG',
  'settings.ignoredProjectsNote': '这些 Jira 项目的 issue 和提及在所有地方都隐藏。',
  'settings.hiddenTypes': '隐藏的 issue 类型',
  'settings.hiddenTypesPh': '例如 Epic',
  'settings.hiddenTypesNote': '用逗号分隔。这些类型的 issue 不会列出。留空则显示所有类型。',
  'settings.canceled': '算作已取消的状态',
  'settings.canceledPh': "例如 Canceled, Won't Do",
  'settings.canceledNote': '用逗号分隔的状态名（不区分大小写）。处于这些状态的 issue 会像已取消的工作一样隐藏。',
  'settings.limitsBefore': '每个列表最多',
  'settings.limitsMiddle': '条 issue，提及最多',
  'settings.limitsAfter': '条',

  'settings.prQuery': 'PR 搜索条件',
  'settings.prQueryNote': 'GitHub 搜索语法，例如追加 `org:your-org`。关闭但未合并的 PR 会被隐藏。',
  'settings.resetDefault': '恢复默认',
  'settings.prLimitBefore': '最多获取',
  'settings.prLimitAfter': '个 PR（超出时面板上会提示）',
  'settings.includeMerged': '包含已合并的 PR（用于跟踪部署）',
  'settings.githubToken': 'Personal Access Token（可选）',
  'settings.useGh': '留空则使用 gh CLI 的登录',
  'settings.authSource': '当前认证来源：{source}。',
  'settings.unavailable': '不可用',
  'settings.clearGh': '清除 Token，改用 gh CLI',
  'settings.jenkinsUrl': '{name}（Jenkins）地址',
  'settings.jenkinsUrlNote': '用于读取失败的阶段和控制台错误。凭据只会发送到这个地址。状态：{status}。',
  'settings.jenkinsOk': '已找到凭据',
  'settings.jenkinsNoCreds': '缺少凭据：请在 shell 中导出 JENKINS_USER / JENKINS_API_TOKEN',
  'settings.jenkinsNoUrl': '填写地址后才能读取失败详情',
  'settings.jenkinsName': 'Jenkins 显示名称',
  'settings.jenkinsNamePh': '留空则从域名推断（当前为 "{name}"）',
  'settings.jenkinsNameNote': 'Jenkins 构建在卡片和消息中显示的名称。',
  'settings.jenkinsContexts': 'Jenkins 状态名前缀',
  'settings.jenkinsContextsNote': '用逗号分隔的 GitHub 提交状态名前缀，匹配的就是 Jenkins 构建，名称剩下的部分作为构建名（例如 `continuous-integration/jenkins/pr-merge` 显示为 `pr-merge`）。链接到 Jenkins 地址的状态始终算作 Jenkins 构建。',
  'settings.envs': '部署环境',
  'settings.envsNote': '按流水线顺序填写。`name=alias|alias` 把多个 GitHub 部署环境归到一个名称下（例如 `routing-production-eu` 归为 `prd`）。其它环境按原名显示，排在这些之后。',
  'settings.releaseAutomation': '生产发布自动化',
  'settings.releaseEnable': '把我已 APPROVED 的 release PR 视为我要发版，并自动审批允许的区域',
  'settings.releaseOrg': 'GitHub 组织',
  'settings.releaseOrgNote': '只有你提交了 APPROVED review、PR 已合并、标题含语义版本号，并且生产 Action 使用相同版本号时才会自动处理。',
  'settings.releaseRepos': '仓库白名单',
  'settings.releaseReposNote': '用逗号分隔精确的 owner/repo；可信前缀可在末尾使用 *。',
  'settings.releaseWorkflow': '精确的生产 workflow 名称',
  'settings.releaseRegions': '自动审批的区域',
  'settings.releaseRegionPresets': '区域开关映射',
  'settings.releaseRegionPresetsNote': '用逗号分隔 LABEL=environment；上方快捷开关由这里生成。',
  'settings.releaseEnvs': '精确环境白名单（可编辑）',
  'settings.releaseNote': '安全白名单：只审批这里完全匹配的环境名。首次开启时会把已有的已审批 release PR 设为基线，只自动处理之后的审批/合并。',
  'settings.releaseDiscoveryBefore': '扫描最近',
  'settings.releaseDiscoveryAfter': '天内审批的 release PR',
  'settings.releasePollBefore': '运行中的发布每',
  'settings.releasePollAfter': '秒检查一次',
  'release.title': '生产发布自动化',
  'release.window': '最近 {n} 天',
  'release.scanned': '扫描于 {time}',
  'release.waitingAction': '等待生产 Action',
  'release.queued': '排队中',
  'release.running': '发布中',
  'release.needsApproval': '等待人工审批',
  'release.success': '已发布',
  'release.failed': '发布失败',
  'release.approved': '已审批：{regions}',
  'release.blocked': '卡在：{regions}',
  'release.empty': '最近 5 天没有生产发布。',
  'release.disabled': '生产发布自动化未开启。',

  'settings.im': 'IM 通知（DSH-IM，可选）',
  'settings.imUnavailable': '当前 DSH 没有加载 DSH-IM，因此无法使用 IM 通知。安装并启用 DSH-IM 插件后即可使用；没有它面板也照常工作。',
  'settings.imEnable': '通过 DSH-IM 把新事件推送到 IM 会话',
  'settings.imBot': '机器人',
  'settings.imChooseBot': '选择机器人',
  'settings.imTarget': '投递目标',
  'settings.imChooseTarget': '选择目标',
  'settings.imTargetPh': '目标 ID',
  'settings.imTargetNote': '目标在“设置 > IM Bot > 机器人设置 > 新建目标”中创建（先给机器人发一条消息，会话才会出现在那里）。',
  'settings.imEvents': '通知我',
  'settings.imFailures': 'PR 开始失败（CI、Jenkins 或部署），并附上原因',
  'settings.imBuilds': '我的 PR 的 Jenkins 构建通过（例如 branch / pr-merge）',
  'settings.imReleases': '监控的生产发布需要审批或已结束',
  'settings.imAssignments': '有 Jira issue 新分配给我',
  'settings.imMentions': '有人在 Jira 评论中提及我',
  'settings.imNote': '每个事件只发送一次；同一次刷新的事件合并成一条消息。DSH 运行时才会发送。消息使用 DSH 的界面语言。',
  'settings.imNoPrs': 'PR 栏隐藏时，PR 相关事件不会发送。',
  'settings.imNoMentions': 'Jira 提及隐藏时，提及事件不会发送。',
  'settings.imNoAssignments': 'Jira issue 列表隐藏时，分配事件不会发送。',
  'settings.imTest': '发送测试消息',
  'settings.imSending': '发送中...',
  'settings.imSent': '已发送',
  'settings.imNotSent': '未发送',
  'settings.imLastOk': '上次通知 {time}：发送了 {n} 个事件',
  'settings.imLastFailed': '上次通知 {time}：失败（{error}）',
  'settings.unknownError': '未知错误',

  'settings.pet': '桌面宠物（macOS，可选）',
  'settings.petStatus': '状态：{status}',
  'settings.petNotInstalled': '未安装。在插件目录中运行 pet/install.sh 安装后，它会跟随这些设置。',
  'settings.petStopped': '已安装但没有运行（登录时会自动启动，也可以打开 ~/Applications 中的 WorkboardPet）。',
  'settings.petShown': '运行中，已显示。',
  'settings.petHidden': '运行中，已隐藏。',
  'settings.petVisible': '在桌面上显示宠物',
  'settings.petBubbles': '在这些情况下弹出气泡',
  'settings.petFailures': 'PR 开始失败',
  'settings.petBuilds': '我的 PR 的 Jenkins 构建通过',
  'settings.petReleases': '生产发布完成、失败或需要人工审批',
  'settings.petMentions': '有人在 Jira 中提及我',
  'settings.petAssignments': '有 Jira issue 新分配给我',
  'settings.petNote': '宠物显示的内容与面板一致（上面的栏、列表、失败原因和角标），使用 DSH 的界面语言，设置改动几秒内生效。隐藏期间它会在后台继续记录，重新显示时不会重复提醒旧事件。',

  'settings.refresh': '刷新',
  'settings.autoRefresh': '自动刷新，每',
  'settings.minutes': '分钟一次',
  'settings.save': '保存并刷新',
  'settings.saving': '保存中...',
  'settings.open': '打开工作看板',

  'source.settings': '设置',
  'source.settings token': '设置中的 Token',
  'source.environment': '应用环境变量',
  'source.environment variable': '环境变量',
  'source.login shell environment': '登录 shell 的环境变量',
  'source.gh CLI login': 'gh CLI 登录',

  'error.backend': '无法连接插件后端：{error}',
  'error.refresh': '刷新失败：{error}',
  'error.save': '保存失败：{error}',
}

export type Params = Record<string, string | number>
export type T = (key: Key, params?: Params) => string

/** The subset of the DSH `locale` service used here. */
export interface LocaleService {
  register(ns: string, dicts: Record<string, Record<string, string>>): () => void
  bind(ns: string): (key: string, params?: Params) => string
  getSnapshot(): { active: string; revision: number }
  subscribe(fn: () => void): () => void
}

let service: LocaleService | null = null
const listeners = new Set<() => void>()
let revision = 0

const format = (template: string, params?: Params): string =>
  params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : template

/** Register the dictionaries and start following the DSH language. Returns the disposer. */
export function installLocale(locale: LocaleService): () => void {
  service = locale
  const unregister = locale.register(NS, { en, zh })
  const unsubscribe = locale.subscribe(() => {
    revision += 1
    for (const fn of [...listeners]) fn()
  })
  revision += 1
  for (const fn of [...listeners]) fn()
  return () => {
    unsubscribe()
    unregister()
    if (service === locale) service = null
  }
}

/** 'zh' when the DSH language is Chinese (any zh-* tag), otherwise 'en'. */
export function currentLang(): 'zh' | 'en' {
  const active = service?.getSnapshot().active ?? ''
  return /^zh\b/i.test(active) ? 'zh' : 'en'
}

/** Translate outside React (e.g. store errors); components use `useI18n()` so they re-render on a switch. */
export const tr: T = (key, params) => {
  if (service) return service.bind(NS)(key, params)
  return format(en[key] ?? key, params)
}

const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export interface I18n {
  t: T
  lang: 'zh' | 'en'
  /** "3m ago" / "3 分钟前"; dates older than 30 days in the local date format. */
  ago: (iso: string | undefined, now?: number) => string
  /** Date and time in the current language. */
  dateTime: (iso: string | undefined) => string
}

export function i18n(): I18n {
  const lang = currentLang()
  const tag = lang === 'zh' ? 'zh-CN' : 'en'
  return {
    t: tr,
    lang,
    ago: (iso, now = Date.now()) => {
      if (!iso) return '-'
      const time = Date.parse(iso)
      if (!Number.isFinite(time)) return '-'
      const seconds = Math.max(0, now - time) / 1000
      if (seconds < 60) return tr('time.justNow')
      if (seconds < 3600) return tr('time.minutes', { n: Math.floor(seconds / 60) })
      if (seconds < 86400) return tr('time.hours', { n: Math.floor(seconds / 3600) })
      if (seconds < 86400 * 30) return tr('time.days', { n: Math.floor(seconds / 86400) })
      return new Date(time).toLocaleDateString(tag)
    },
    dateTime: (iso) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString(tag) : ''),
  }
}

/** Credential sources reported by the host ("settings + login shell environment") in the current language. */
export function sourceLabel(t: T, source: string): string {
  return source.split(' + ').map((part) => {
    const key = `source.${part}` as Key
    const label = t(key)
    return label === key ? part : label
  }).join(' + ')
}

/** Re-renders the component when the DSH language changes (or the dictionaries arrive). */
export function useI18n(): I18n {
  useSyncExternalStore(subscribe, () => revision, () => revision)
  return i18n()
}
