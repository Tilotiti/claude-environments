# claude-environments

Two Claude Code mods that show your project's environments above the prompt. Install one or both:
with both, the local server sits above the pipeline, in the same style.

| Mod | Shows |
| --- | --- |
| [local-server](local-server/README.md) | The Symfony server of the session's folder |
| [heroku-pipeline](heroku-pipeline/README.md) | Review apps, staging and production of the repository's Heroku pipeline |

## Install

At the prompt of a terminal session:

```
/plugin install local-server --marketplace Tilotiti/claude-environments
/plugin install heroku-pipeline --marketplace Tilotiti/claude-environments
```

From a shell:

```bash
claude plugin install local-server --marketplace Tilotiti/claude-environments
```

```bash
claude plugin install heroku-pipeline --marketplace Tilotiti/claude-environments
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins,
Add marketplace with `Tilotiti/claude-environments`, then Add plugin.

The earlier `environments` mod is gone: uninstall it, then install the two above.

## Requirements

- macOS (the mods use `open`, `lsof` and `pgrep`).
- Claude Code with mods; built and tested on 2.1.331.

Links open in Google Chrome, or in the default browser without it.

## License

MIT
