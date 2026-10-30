# @dsh-external/dsh-plugin-workboard

A DSH plugin that puts **my Jira issues** and **my GitHub pull requests (CI / review / merge state)** on one board.

## Features

- "Workboard" entry at the bottom of the DSH sidebar with two badges: red `PR n` = PRs with at least one failure (one per PR),
  blue `@ n` = Jira mentions since the board was last opened (opening the board marks them read)
- Full-screen board (press Esc to close)
  - **Jira** (left), three collapsible lists:
    - *Support tickets & bugs* assigned to me (issue types are configurable)
    - *Assigned to me by others* (reporter is someone else)
    - *Mentions*: recent comments that @mention me (real mention nodes only; my own and app/bot comments are skipped)
    - Epics, canceled issues and issues from ignored projects or with ignored labels are hidden
  - **My pull requests** (right), open only by default (merged ones can be enabled in settings), grouped as Failing / Running / Open / Merged:
    - labels, review decision, conflicts, behind-base
    - pipeline: GitHub checks -> Jenkins builds (e.g. branch / pr-merge) -> deployments per environment (dev / qa / stg / prd, grouped from GitHub Deployments)
    - **why it failed**, right on the card: GitHub Actions failure annotations plus the failing command from the job log;
      Jenkins failed stages plus console error lines (needs Jenkins credentials); failed deployment descriptions
  - One **time window** (default 14 days, one two-week sprint) for everything: Jira issues and mentions need activity inside it
    (done issues only if finished inside it), PRs must have been updated inside it
  - Jira keys found in PR titles or branch names (e.g. `PROJ-123`) link PRs and issues
  - Every Jira list and PR group is collapsible; the collapsed state is remembered
  - Text filter and a "Needs attention" toggle
- Settings (gear icon on the board, or Settings > Workboard): Jira site / email / token, support issue types, ignored labels,
  ignored projects; time window (default 14 days); GitHub query, include merged PRs (default off), token; Jenkins URL; auto refresh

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
