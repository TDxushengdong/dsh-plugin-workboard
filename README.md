# @dsh-external/dsh-plugin-workboard

A DSH plugin that puts **my Jira issues** and **my GitHub pull requests (CI / review / merge state)** on one board.

## Features

- "Workboard" entry at the bottom of the DSH sidebar; the red badge shows how many PRs have failing CI
- Full-screen board (press Esc to close)
  - Jira board with one column per actual status (in workflow order; all done statuses share a "Done (7d)" column), the active sprint in the header, and optional separate swimlanes per project (e.g. change-control projects), collapsible
  - Epics (configurable hidden issue types) and canceled issues are hidden
  - My pull requests grouped by CI failing / running / passing / no CI, with review decision, conflicts, behind-base and diff size
  - Expandable check list per PR (failures first, linking to the CI logs)
  - Jira keys found in PR titles or branch names (e.g. `PROJ-123`) link PRs to issues: issue cards list their PRs with CI status, and clicking a key on a PR scrolls to the issue
  - Text filter and a "Needs attention" toggle (CI failures, requested changes, conflicts)
- Settings (gear icon on the board, or Settings > Workboard)
  - Jira: site URL (e.g. `https://your-domain.atlassian.net`), email, API token, JQL (default: my issues in open sprints or in progress, plus work completed in the last 7 days), separate swimlane projects, hidden issue types
  - GitHub: PR search query (default `is:pr is:open author:@me archived:false`), active window (default: PRs updated in the last 7 days, 0 = no limit), optional personal access token
  - Auto refresh interval (default 5 minutes)

## Authentication

| Source | Method |
|---|---|
| Jira | Basic auth (email + [API token](https://id.atlassian.com/manage-profile/security/api-tokens)). Each empty settings field falls back to `ATLASSIAN_SITE_NAME` / `ATLASSIAN_USER_EMAIL` / `ATLASSIAN_API_TOKEN` (or `JIRA_URL` / `JIRA_USERNAME` / `JIRA_API_TOKEN`) from the app environment, then from an interactive login shell (apps launched from the Dock do not inherit shell rc exports). `/rest/api/3/myself` is called first, because Jira answers bad credentials as an anonymous user with an empty result instead of an error. |
| GitHub | Settings token, then `GITHUB_TOKEN` / `GH_TOKEN`, then `gh auth token` (default, no setup needed). |

Tokens are stored only in `$DSH_HOME/plugins/dsh-plugin-workboard/settings.json` (mode 600) and are never returned by the HTTP API.
The cached snapshot lives next to it in `data.json`; logs go to `$DSH_HOME/super-injector/dsh-plugin-workboard.log`.

## HTTP API (same origin, served by the host half)

- `GET /api/dsh-plugin-workboard/data`: snapshot and public settings
- `GET`/`PUT /api/dsh-plugin-workboard/settings`
- `POST /api/dsh-plugin-workboard/refresh`: refresh synchronously and return the latest data

## Development

```bash
# Use a regular Node.js install. The Node.js binary bundled with some DSH desktop builds
# cannot load rolldown's native module because of code-signing restrictions.
pnpm install --ignore-workspace
pnpm run build       # tsc (host) + tsdown (client)
pnpm run typecheck
```

## Installation

DSH Settings > Plugins > Install, then enter the absolute path of this directory.

Manual alternative: symlink this directory into the profile's `node_modules/@dsh-external/`, then add
`"@dsh-external/dsh-plugin-workboard": "link:<this directory>"` to the profile's `dependencies` and the same name to
`dsh.profile.bundles` in the profile `package.json`. Profiles with `patchReload: live` load it without a restart.
