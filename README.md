# environments

A Claude Code mod that shows your project's environments above the prompt, one row each:

- **Local**: the Symfony server (CLI or `php -S`) started from the session's folder, with its
  Docker services, Messenger workers, logged errors and git state.
- **The session's pull requests**, each with its CI and its Heroku review app.
- **The Heroku pipeline apps** (staging, production), with the promotion.

A pull request belongs to the session when it is the branch's one, or when a `gh pr` command of
the session names it. It leaves the band once merged or closed.

## Install

At the prompt of a terminal session:

```
/plugin install environments --marketplace Tilotiti/claude-environments
```

From a shell:

```bash
claude plugin install environments --marketplace Tilotiti/claude-environments
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins,
Add marketplace with `Tilotiti/claude-environments`, then Add plugin.

## Start and stop

“Start” wakes Docker Desktop when `bin/server` needs it, runs `bin/server`, then stays on
“Starting…” until the site answers with its services and workers. After 3 minutes the row says
“Incomplete start” and names what is missing. A project whose Messenger queues nothing
(`sync://`) expects no worker. The mod starts no worker itself: `bin/server` does. Without a
`bin/server`, “Start” runs `symfony server:start -d`.

## Promotion

The row of the first stage (staging) says whether its code can go to production: “Ready” when it
runs the head of the default branch with a passing CI and nothing under way, else “Wait”,
“main CI failed” or “CI unknown”. The button then reads “Force”: it promotes what already runs
on staging, and the confirmation names what stays out. Only a press on “Confirm” or
“Force promotion” starts a promotion.

## Requirements

- macOS (the mod uses `open`, `lsof` and `pgrep`).
- Claude Code with mods; built and tested on 2.1.331.
- For the Heroku rows: the `heroku` and `gh` CLIs, both signed in.
- For the Local row: a Symfony project and the Symfony CLI; Docker when the project uses it.

## Command

`/environments` refreshes the band, `/environments <pipeline>` links the repository to a Heroku
pipeline by hand.

A click on “Local” opens the session's folder; a click on an app opens Heroku. Links open in
Google Chrome, or in the default browser without it.

## What it touches

It reads Heroku, GitHub, git, Docker and the project's logs. It changes something only on your
press: start or stop the local server, and promote on Heroku. App logs are read on a press, and
“Give to Claude” puts error lines in the prompt box without sending them.

## License

MIT
