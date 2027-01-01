# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [3.6.1] - 2027-01-01

This version is released so every Qodalis package keeps one version, together with the other Qodalis packages at 3.6.1. The bundled AI guide (`docs/llms-full.txt`) is unchanged. No changes in this package.

## [3.6.0] - 2027-01-01

This version is released so every Qodalis package keeps one version. The bundled AI guide (`docs/llms-full.txt`) is refreshed from web-cli 3.6.0. No other changes in this package.

## [3.5.0] - 2026-12-31

This version is released so every Qodalis package keeps one version. The bundled AI guide (`docs/llms-full.txt`) is refreshed from web-cli 3.5.0. No other changes in this package.

## [3.4.0] - 2026-12-31

This version is released so every Qodalis package keeps one version. It has no changes of its own in this package.

## [3.3.0] - 2026-12-30

This version is released so every Qodalis package keeps one version (3.3.0 adds the `logs-seq` plugin for the Node and Python servers, and a Docker plugin fix). Changes in this package:

### Changed

- The bundled plugin guide mentions the `logs-seq` plugin of the Node and Python servers.

## [3.2.0] - 2026-12-30

This version is released so every Qodalis package keeps one version (3.2.0 adds a setup wizard for Plugin store plugins in the servers and Qodalis Console). Changes in this package:

### Changed

- **`qd_scaffold_plugin` no longer falls back to `@qodalis/create-cli-plugin`.** That package was removed in web-cli 3.0.
  When the `qodalis` package cannot be resolved from npm, the tool returns one error for every kind (web, console and
  server) naming the command that was run, and nothing is created.
- The bundled plugin guide is refreshed from web-cli (the `@qodalis/cli-panel` peer dependency of the wrappers, secret
  parameters, `bootCliModule` with two terminals on a page).
- The bundled plugin guide has the setup wizard section for Plugin store plugins (all servers).

## [3.1.1] - 2026-12-30

This version has no changes of its own. It is released so every Qodalis package keeps one version, together with a Node server fix for a crash in the secrets routes.

## [3.1.0] - 2026-12-30

The version is now the one of the Qodalis packages (3.1.0): 0.3.x jumps to 3.1.0.

### Changes that need action

- **Needs a server 3.1.** The proxied endpoint is `<QD_URL>/api/qd/mcp`; a server before 3.1 serves it at `/api/qcli/mcp`
  and is not reached.
- **The environment variables are `QD_*`.** All 13 variables are renamed: `QCLI_URL` is `QD_URL`, and the same for
  `TOKEN`, `USER`, `PASSWORD`, `READ_ONLY`, `TOOLS`, `EXCLUDE`, `CONNECTION_TIMEOUT`, `REQUEST_TIMEOUT`, `TRUST_CERT`,
  `ENV_FILE`, `DEV_TOOLS` and `DOCS_URL`. The old names are not read: when one is set (in the environment or in the
  `.env` file), the process exits with status 1 and prints one line per variable, `QCLI_X is no longer read; set QD_X`.
- **The `QODALIS_CLI_*` alias is gone too**: a set `QODALIS_CLI_X` gets the same refusal line, `QODALIS_CLI_X is no longer read; set QD_X`.
- **Tokens start with `qd_pat_`.** Create a new token (`token create` in the web CLI): `qcli_pat_...` tokens stop
  working with a 3.1 server.
- **The tools are `qd_docs_search`, `qd_docs_read`, `qd_api` and `qd_scaffold_plugin`**, the docs resources use the
  scheme `qd-docs://`, and the Claude Code server name in the examples is `qd`
  (`claude mcp add qd -e QD_URL=http://localhost:8047 -e QD_TOKEN=<token> -- npx -y @qodalis/mcp-cli`). A client that
  allow-lists tools or calls them by name must use the new names (`mcp__qd__qd_api`).

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 3.1.0.
- When the server answers 404 on `/api/qd/mcp`, one request to `/api/qcli/versions` tells a server older than 3.1 ("upgrade the server") from one with MCP switched off.
- `npm run check-names` fails on names from before the rename.

## [0.3.1] - 2026-12-27

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 2.15.0: calling commands from code, files from a
  command, translating a plugin's commands and options, and the Data explorer topics (workbench routes, source
  configuration, writing a provider, the security model, the server `data` command).

## [0.3.0] - 2026-12-24

### Changed

- `qcli_scaffold_plugin` runs `npx qodalis init` (the `qd` tool) instead of `@qodalis/create-cli-plugin`, and takes the
  new inputs `kind` (`web`, `console`, `server`), `scope`, `package`, `title`, `icon` and `platform` (server), checked
  against the published `qodalis` 2.14.0. Only when the `qodalis` package itself cannot be resolved (E404), a plain web
  plugin falls back to `@qodalis/create-cli-plugin`; other kinds report that `qodalis` is needed.
- A failed dependency install after scaffolding (`EINSTALL`, e.g. pnpm 11 ignoring esbuild's build script in a console
  page) is reported as a warning with the created files instead of an error, because the project exists.
- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 2.14.0: the `qd` tool and its plugin kinds.
- The `create-web-plugin` and `create-server-command` prompts point to `qd init` / `npx qodalis init`.

## [0.2.8] - 2026-12-04

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 2.12.0 and the servers' 1.0.0-beta.39: the Docker
  plugin (containers, images, compose, an exec session from the web terminal) and the `session` block of output v2.

## [0.2.7] - 2026-12-04

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 2.11.0 and the servers' 1.0.0-beta.38: rich
  output for server commands (output v2: typed columns, blocks, prompts, actions) and the plugin commands for
  managing plugins from the terminal.
- The `create-server-command` prompt points to the output v2 topic and asks for the output method when a command
  prints tables, statuses, sizes, dates or asks a question.

## [0.2.6] - 2026-12-03

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for web-cli 2.10.0 and the servers' 1.0.0-beta.36: plugin
  dependencies (`requires`, `optional`, `requiresCapability`, `provides`, the `needs-dependencies` status,
  `admin plugins deps`) and the Qodalis Console names (`@qodalis/console`, `@qodalis/console-kit`,
  `addConsoleExtension`, `console:install`, `admin console ...`; the dashboard names keep working as deprecated aliases).
- README links the Console's repository under its new name, `qodalis-console`.

## [0.2.5] - 2026-11-06

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for the servers' 1.0.0-beta.19: the dashboard statistics
  endpoints (`/jobs/stats`, `/logs/histogram`, `/status/history`, `/commands/stats`) and the audit log's time filter.

## [0.2.4] - 2026-11-05

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for the servers' 1.0.0-beta.18: the logs API's filters
  (several levels, service, time range) and the .NET Seq logs plugin (`Qodalis.Cli.Plugin.Logs.Seq`).

## [0.2.3] - 2026-11-05

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for the servers' 1.0.0-beta.17: the audit log is a
  plugin of its own on every server (.NET `Qodalis.Cli.Plugin.Audit` and `Audit.EfCore`, Node
  `@qodalis/cli-server-plugin-audit`, Python `qodalis-cli-server-plugin-audit`), how to add it alone and set its
  store.

## [0.2.2] - 2026-11-05

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed for the servers' 1.0.0-beta.15: inside a
  job (run properties, discard, a service scope per run in .NET), stable job ids, run on start,
  executions across jobs and pruning; the audit log (target, properties, actor and offset
  filters, the .NET EF Core store); the installed plugins list. For all three servers.

## [0.2.1] - 2026-11-05

### Changed

- Bundled plugin guide (`docs/llms-full.txt`) refreshed from web-cli 2.1.0: the CLI's
  `branding` option (name and icon), .NET jobs that run elsewhere (`ICliJobManager`,
  `SetJobManager`), the admin dashboard's name and icon on all three servers, and the
  opt-in filesystem API.

## [0.2.0] - 2026-10-27

### Added

- Plugin-development tools, served locally: `qcli_docs_search` and
  `qcli_docs_read` over the plugin guide (`llms-full.txt` from
  `QCLI_DOCS_URL`, default https://cli.qodalis.com/llms-full.txt, cached for an
  hour, with a snapshot bundled in the package for offline use), `qcli_api`
  (TypeScript declarations of the `@qodalis/*` packages from the project's
  node_modules or the latest npm version) and `qcli_scaffold_plugin`
  (`@qodalis/create-cli-plugin`).
- MCP prompts `create-web-plugin` and `create-server-command`, and the docs
  topics as resources (`qcli-docs://<section>/<topic>`).
- `QCLI_DEV_TOOLS` (default `true`) and `QCLI_DOCS_URL`; `npm run sync-docs`
  refreshes the bundled docs snapshot.

### Changed

- `QCLI_URL` is optional: without it the server runs in developer mode with only
  the plugin-development tools. With it, the dev tools are listed before the
  server's tools, and still listed when the server is unreachable.
- `QCLI_READ_ONLY`, `QCLI_TOOLS` and `QCLI_EXCLUDE` apply to the dev tools too
  (read-only mode hides `qcli_scaffold_plugin`).
- `createProxyServer(remote, config, { dev })` accepts the dev tools and an
  `undefined` remote.

## [0.1.0] - 2026-10-15

### Added

- First release: a stdio MCP server that proxies Claude Code (or any MCP client)
  to a Qodalis CLI server's MCP endpoint (`<QCLI_URL>/api/qcli/mcp`). Tools are
  taken from the server's `tools/list` and passed through unchanged; calls are
  forwarded.
- Authentication with an API token or the server's static MCP token
  (`QCLI_TOKEN`), or with `QCLI_USER` / `QCLI_PASSWORD` (signs in again after a
  401).
- `QCLI_READ_ONLY`, `QCLI_TOOLS` and `QCLI_EXCLUDE` client-side tool filters.
- Resilience: connect on first use, failed connects are not cached, one retry on
  connection loss, fast failure (`QCLI_CONNECTION_TIMEOUT`) with actionable
  messages for unreachable servers, rejected credentials, missing permissions and
  MCP not enabled; 60 s tool-list cache refreshed for unknown tools.
- `QCLI_REQUEST_TIMEOUT`, `QCLI_TRUST_CERT`, `--env-file` / `QCLI_ENV_FILE`,
  `QODALIS_CLI_*` aliases, `--help`, `--version`.
