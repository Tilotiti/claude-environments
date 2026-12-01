# claude-environments (moved)

This repository is archived. Each mod now has its own repository:

| Mod | Shows | Repository |
| --- | --- | --- |
| local-server | The Symfony server of the session's folder | [Tilotiti/claude-mod-local-server](https://github.com/Tilotiti/claude-mod-local-server) |
| heroku-pipeline | The repository's Heroku pipeline | [Tilotiti/claude-mod-heroku-pipeline](https://github.com/Tilotiti/claude-mod-heroku-pipeline) |

A copy installed from here keeps working and gets no update. To move, uninstall it, then install
from the new repository:

```bash
claude plugin uninstall local-server@claude-environments
claude plugin install local-server --marketplace Tilotiti/claude-mod-local-server
```

```bash
claude plugin uninstall heroku-pipeline@claude-environments
claude plugin install heroku-pipeline --marketplace Tilotiti/claude-mod-heroku-pipeline
```

## License

MIT
