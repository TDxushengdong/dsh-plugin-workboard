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

## IM notifications (optional, through DSH-IM)

When the DSH-IM plugin (`@xmanrui/dsh-im`) is loaded in the same DSH, the board can push new events to an IM chat
(Feishu, Slack, Telegram, ...). It is an optional integration: without DSH-IM nothing changes and nothing fails; the
settings section just says that DSH-IM is not loaded.

1. In DSH-IM (Settings > IM Bot), create a delivery target for the chat that should receive the messages.
2. In Workboard settings > IM notifications, enable it, pick the bot and the target, choose the events and press
   "Send test message".

Events: a PR that starts failing (with the failing checks and reason), a Jenkins build of my PR that passes (e.g. KCI
branch / pr-merge; every new run that passes is announced once), a Jira issue newly assigned to me, a new comment
that mentions me. Each event is sent once (the announced state is kept in `notify-state.json`, so restarts do not repeat
messages and the first run only records the current state); events from one refresh are combined into one Markdown
message. A changed failure on the same PR, or a PR failing again after being fixed, is a new event. When notifications
are switched on (or pointed at another chat), the PRs that are failing at that moment are sent once right away. Sends are not
retried, following DSH-IM's delivery semantics. Notifications are sent by the DSH host, so DSH has to be running.

## Authentication

| Source | Method |
|---|---|
| Jira | Basic auth (email + [API token](https://id.atlassian.com/manage-profile/security/api-tokens)). Each empty settings field falls back to `ATLASSIAN_SITE_NAME` / `ATLASSIAN_USER_EMAIL` / `ATLASSIAN_API_TOKEN` (or `JIRA_URL` / `JIRA_USERNAME` / `JIRA_API_TOKEN`) from the app environment, then from an interactive login shell (apps launched from the Dock do not inherit shell rc exports). `/rest/api/3/myself` is called first, because Jira answers bad credentials as an anonymous user with an empty result instead of an error. |
| GitHub | Settings token, then `GITHUB_TOKEN` / `GH_TOKEN`, then `gh auth token` (default, no setup needed). |
| Jenkins | `KCI_USERNAME` / `KCI_TOKEN` or `JENKINS_USER` / `JENKINS_API_TOKEN` from the environment or login shell, plus the Jenkins URL in settings (or `KCI_URL` / `JENKINS_URL`). Credentials are only sent to that origin. Without them the board still shows each build's status and link. |

Tokens are stored only in `$DSH_HOME/plugins/dsh-plugin-workboard/settings.json` (mode 600) and are never returned by the HTTP API.
The cached snapshot lives next to it in `data.json` (IM notification state in `notify-state.json`); logs go to `$DSH_HOME/super-injector/dsh-plugin-workboard.log`.

## HTTP API (same origin, served by the host half)

- `GET /api/dsh-plugin-workboard/data`: snapshot and public settings
- `GET`/`PUT /api/dsh-plugin-workboard/settings`
- `POST /api/dsh-plugin-workboard/refresh`: refresh synchronously and return the latest data
- `GET /api/dsh-plugin-workboard/im`: DSH-IM availability, bots and targets (no routes or credentials)
- `POST /api/dsh-plugin-workboard/im/test`: send a test message (`{ botId?, targetId? }`, defaults to the saved ones)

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

## Desktop pet (macOS, optional)

A small always-on-top pet that shows the same state without opening DSH, refreshing every 5 minutes on its own
(it runs `lib/cli.js`, which reuses the plugin's settings and credentials, so DSH does not need to be running):

The pet is the dark figure of an icon image, recolored per state (`pet/install.sh --icon <image>`; by default the
DeepSeek Harness app icon when that app is installed; the image is read at runtime and not shipped in this repo).
Without an icon a simple drawn cat is used.

Instead of one recolored icon, the pet can show a full-color image per state (`happy`, `alarm`, `watching`, `excited`,
`confused`): `pet/install.sh --mood-images <dir>`. A light background around each image is removed automatically.
`pet/fetch-blue-fish-stickers.sh` downloads such a set from the fan-made
[Blue Fish Archive](https://github.com/EDMOK/blue-fish-archive) (DeepSeek whale girl stickers; redesign licensed
CC BY-NC-SA 4.0, non-commercial; credits are written next to the downloaded files). The images stay on your machine
and are not part of this repository.

| Pet | Meaning |
|---|---|
| blue (green cat; "big fat fish" sticker) | all good |
| red, shaking, sweat drop, badge `PR n` | n of my PRs are failing (CI, Jenkins or deployment) and I have not marked them as read |
| amber, `...`, gray badge `PR n` | PRs are still failing but already marked as read; a new kind of failure turns it red again |
| bright blue, jumping, sparkle, badges `+n` / `@n` | new issues assigned to me / new Jira mentions |
| gray with `?` | the last refresh failed |

A speech bubble announces each new event (a PR that just started failing, a Jenkins build that passed, a new mention,
a new assignment). The menu also lists my other PRs with their CI and Jenkins status.
Click the pet for the list (items open in the browser, plus "Mark all as read" and "Refresh now"); drag it anywhere.
"Mark all as read" clears new assignments and mentions and acknowledges the current PR failures.

```bash
pnpm run build                       # builds lib/cli.js
pet/install.sh --dsh-home <DSH home>  # builds the app (needs Xcode command line tools), installs it to ~/Applications,
                                      # writes ~/.config/workboard-pet/config.json and starts it at login
pet/uninstall.sh                     # removes it again
```

The pet logs each refresh and bubble to `~/Library/Logs/WorkboardPet.log`.

`node lib/cli.js --dsh-home <dir>` can also be used on its own: it prints a JSON summary (no tokens) of the board.
