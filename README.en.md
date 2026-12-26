# dsh-downgrade

DeepSeek Harness (DSH) desktop downgrade plugin for Windows x64. It rolls the desktop app back to an official previous version, keeps the session history index readable, and switches installed plugins that do not support the target version to compatible releases.

> Unofficial community plugin. Plugins run third-party code on your machine; read the source before installing.

## What it fixes

1. **Missing chat history after downgrade**: DSH 0.4 rewrites `~/.dsh/storages/workspace.json` to workspace domain v3 (`environments` table + `defaultEnvironmentId`). A 0.3.x install cannot read v3, so workspaces and their `sessionIds` disappear from the UI even though the session logs still exist under `~/.dsh/sessions/`. Before restarting, the plugin backs up the storage directory and converts the document back to v2 (`path` per workspace), keeping every workspace and session id.
2. **Verified official installer**: the installer is downloaded only from `download.deepseek.com`, then its Authenticode signer (must contain DeepSeek) and embedded version (must equal the target version) are checked before running it silently.
3. **Post-downgrade plugin compatibility**: after DSH reopens, the plugin scans the other third-party plugins in the profile using their `dsh.compatibility.dshReleases` / `dsh.compatibility.dsh` / `engines.dsh` / `@deepseek-ai/dsh-*` peer ranges. Incompatible plugins are switched to the highest non-deprecated npm version that supports the target DSH version.

## Install

Requires DSH Desktop 0.3.0-rc.1 or later (tested on 0.4.0-alpha.2).

```sh
dsh plugin --profile desktop add github:nfeuism/dsh-downgrade
```

Or from a local checkout:

```sh
npm pack
dsh plugin --profile desktop add ./dsh-downgrade-0.1.0.tgz
```

Fully quit and reopen DSH after installing.

## Usage

### Interactive window (mouse-driven)

After installing and restarting DSH, the left sidebar shows a「降级」entry with an icon. Click it to open the interactive downgrade window:

1. Click a previous version in "选择要回退到的版本" (use "刷新列表" to reload the list).
2. Click "降级到 …", review the confirmation dialog (backup, history-index restore, restart), then click "确认降级并重启".
3. The "插件兼容扫描" card has a "扫描并切换不兼容插件" button and lists per-plugin results; the "当前状态" card shows the pending task, backup directory and errors.

### Slash commands and agent tool

In the DSH chat input:

| Command | Effect |
| --- | --- |
| `/downgrade list` | List official release tags older than the current version |
| `/downgrade 0.3.0-rc.4` | Download, verify and install 0.3.0-rc.4; back up and migrate the history index; restart DSH |
| `/downgrade scan` | Scan third-party plugins against the current version and switch incompatible ones |
| `/downgrade status` | Show the pending task, last scan report and backup path |
| `/downgrade help` | Show help |

The `dsh_downgrade` agent tool exposes the same operations (`list` / `downgrade` / `scan` / `report`).

### Downgrade steps

1. Verify the target is lower than the current version and no other downgrade task is pending.
2. Download the official installer into `~/.dsh/dsh-downgrade/cache/` and check its Authenticode signature and version.
3. Back up `~/.dsh/storages/` and the profile's `package.json`, `pnpm-lock.yaml`, `cordis.patch.yml`, `pnpm-workspace.yaml` under `~/.dsh/dsh-downgrade/backups/<time>-<from>-to-<target>/`. `sessions/` is append-only and is neither copied nor modified.
4. For 0.3.x targets, convert a v3 `workspace.json` to v2. Unknown storage versions abort before anything is changed.
5. Write `~/.dsh/dsh-downgrade/pending.json`; a detached helper waits for DSH to exit, runs the installer silently, checks the installed version, and relaunches DSH.
6. On startup the plugin sees the pending task, runs the compatibility scan, and writes `~/.dsh/dsh-downgrade/last-report.json`.

### Compatibility rules

- `dsh.compatibility.dshReleases[target]` is authoritative when it says `compatible` or `incompatible`.
- Otherwise `dsh.compatibility.dsh`, then `engines.dsh`, checked as SemVer ranges with prerelease semantics.
- Otherwise `@deepseek-ai/dsh-*` `peerDependencies` ranges are checked.
- No declaration means `unknown`: left untouched and reported.
- For incompatible plugins, all npm versions are read from the registry and the highest non-deprecated version supporting the target is installed inside the profile with DSH's bundled pnpm (`pnpm add <name>@<version>`). Missing candidates or install failures are reported; the original plugin is not uninstalled automatically.

## Scope and limits

- Tested path: Windows x64, DSH Desktop `0.4.0-alpha.2` → `0.3.0-rc.4`; the plugin declares compatibility with 0.3.0-rc.4 and 0.4.0-alpha.2.
- Downgrade itself is Windows x64 desktop only (official versioned installers are `win-x64`).
- Switched plugin versions load after a full DSH restart; the plugin reports this and does not restart a second time automatically.
- Installers are verified through Authenticode and version resources rather than a pinned hash.

## Development

```sh
npm install
npm test
```

Tests cover compatibility decisions, compatible version selection, the workspace v3→v2 migration, app.asar version reading, and the scan/switch flow with injected registry and installer doubles.

## License

[MIT](./LICENSE)
