# dsh-version-control

DeepSeek Harness (DSH) desktop **version control plugin** for Windows x64 and macOS Apple Silicon. Use mouse clicks to **upgrade or roll back** between official desktop versions, keep chat history readable across the change, and automatically detect and switch incompatible plugins.

> Unofficial community plugin. Plugins run third-party code on your machine; read the source before installing.

## What it fixes

1. **Upgrade and rollback from one window**: the "版本控制" sidebar entry lists newer versions under "可升级" and older versions under "可降级 / 回退". Pick one and click once to download, verify and silently install the official installer.
2. **Chat history survives**: DSH 0.4 rewrote `~/.dsh/storages/workspace.json` to workspace domain v3 and added new session event types such as `environment/change`. Installing 0.3.x directly then hides the workspace list and makes the older harness refuse whole session logs as "written by a newer harness". Before downgrading, the plugin backs everything up, restores workspace v3 to v2, and marks unknown events `ignorable: true` so the older validator accepts the logs.
3. **Verified official installer**: downloaded only from `download.deepseek.com`. On Windows the Authenticode signer and version resources are checked before silent install. On macOS the official `mac-arm64` zip is extracted, its `codesign` signature (DeepSeek Developer ID) and `Info.plist` version are verified, then `/Applications/DeepSeek Harness.app` is replaced and reopened.
4. **Automatic plugin version adaptation**: after DSH reopens, the plugin scans the other third-party plugins. Compatible ones stay untouched; for incompatible ones it finds the highest non-deprecated npm version that supports the current DSH version and installs it — an upgrade or a downgrade as needed.
5. **Optional rollback snapshots** (off by default): enable "回滚快照（可选）" in the window and every upgrade/rollback first copies `~/.dsh/storages` plus profile config files into `~/.dsh/dsh-version-control/snapshots/<snapshot ID>/`. Snapshots are listed in the window and can be restored with one click (current state is backed up first; a full DSH restart is required afterwards). Session logs, installed plugins and the DSH app bundle are not included, and no Git dependency is needed.
6. **Pre-upgrade plugin compatibility check**: before upgrading or rolling back, installed third-party plugins are checked against the target version. If any declare no support for it, the confirmation dialog lists each one and warns that it may be disabled by DSH afterwards; the user can cancel or continue. On restart the plugin automatically tries to switch them to a compatible version; if none exists they stay disabled and are reported.

## Install

Requires DSH Desktop 0.3.0-rc.1 or later (tested on 0.3.0-rc.4 and 0.4.0-alpha.2).

```sh
dsh plugin --profile desktop add github:nfeuism/dsh-version-control
```

Or from a local checkout:

```sh
npm pack
dsh plugin --profile desktop add ./dsh-version-control-0.4.0.tgz
```

Fully quit and reopen DSH after installing.

## Usage

### Interactive window (mouse-driven)

After restarting DSH, click the "版本控制" entry with an icon in the left sidebar:

1. In "选择目标版本", click a version:
   - **可升级**: newer than the current version (the newest carries a "最新" tag);
   - **可降级 / 回退**: older than the current version (the previous one carries a "上一版" tag).
2. Click "升级到 …" or "回退到 …": installed plugins are first checked against the target version, then a confirmation dialog opens. If any plugins declare no support for the target, they are listed with a warning that they may be disabled by DSH afterwards, and the button becomes "仍然升级并重启" / "仍然回退并重启" (or "取消" to abort). Only confirming exits DSH and restarts into the installer.
3. The "插件版本适配" card has a "扫描并适配插件" button and lists each plugin's result and the version it was switched to; "当前状态" shows the pending task, backup directory and errors.
4. "回滚快照（可选）" is off by default. When enabled, each switch first creates a snapshot; the list shows snapshot ID, version change and time. Click "恢复" and confirm to roll back `storages` and profile config files (current state is backed up first; session logs, plugins and the app bundle are untouched; restart DSH afterwards).

### Slash commands and agent tool

| Command | Effect |
| --- | --- |
| `/downgrade list` | List upgrade candidates newer than current and rollback candidates older than current |
| `/downgrade <version>` / `/upgrade <version>` | Higher than current upgrades, lower rolls back; verifies, backs up, migrates and restarts |
| `/downgrade preflight <version>` | Check installed plugins against the target version and list incompatible ones that may be disabled |
| `/downgrade scan` | Scan third-party plugins against the current DSH version and switch incompatible ones (up or down) |
| `/downgrade status` | Show the pending task, last adaptation report and backup path |
| `/downgrade help` | Show help |

The `dsh_version_control` agent tool exposes the same operations (`action`: `list` / `preflight` / `apply` / `scan` / `report`).

### What a version change does

1. Verifies the target differs from current and no other task is pending.
2. Downloads the official installer into `~/.dsh/dsh-version-control/cache/` and checks its Authenticode signature and version.
3. Backs up `~/.dsh/storages/` and the profile's `package.json`, `pnpm-lock.yaml`, `cordis.patch.yml`, `pnpm-workspace.yaml` under `~/.dsh/dsh-version-control/backups/<time>-<from>-to-<target>/`.
4. **Upgrade direction**: no pre-migration; the newer DSH upgrades workspace storage on startup.
   **Downgrade direction**: for 0.3.x targets, converts a v3 `workspace.json` to v2; scans `~/.dsh/sessions/**/session.v*.jsonl.zstd` and sets `ignorable: true` on events unknown to the target 0.3.x harness, keeping original logs backed up and removing the affected derived projection-cache files so the older harness rebuilds them. Unknown storage versions abort without guessing.
5. Writes `~/.dsh/dsh-version-control/pending.json`; a detached helper waits for DSH to exit, runs the installer silently, verifies the installed version and relaunches DSH.
6. On startup the plugin sees the pending task (or a manually detected downgrade), runs the plugin adaptation scan, and writes `~/.dsh/dsh-version-control/last-report.json`.

### Plugin adaptation rules

- `dsh.compatibility.dshReleases[current]` is authoritative when it says `compatible` or `incompatible`.
- Otherwise `dsh.compatibility.dsh`, then `engines.dsh`, checked as SemVer ranges with prerelease semantics.
- Otherwise `@deepseek-ai/dsh-*` `peerDependencies` ranges are checked.
- No declaration means `unknown`: left untouched and reported.
- For incompatible plugins, all npm versions are read from the registry and the highest non-deprecated version supporting the current DSH version is picked:
  - newer than installed → upgrade;
  - older than installed → downgrade;
  - installed inside the profile with DSH's bundled pnpm (`pnpm add <name>@<version>`).
- Missing candidates or install failures are reported; the original plugin is not uninstalled automatically.

## Coexistence with dsh-purge

- Once `dsh-purge` is applied it moves `app.asar` aside and runs the unpacked `resources/app` directory. The version-control plugin then reads the current version from `resources/app/package.json`, so version lists, preflight, plugin adaptation and status still work.
- Upgrades/rollbacks stay blocked as long as `app.asar` is missing (DSH is running from `resources/app`). The Purge panel's revert/disable actions and `/purge revert` only restore host patches; they do **not** repack the unpacked directory back into `app.asar`. Fully quit DSH first, then either reinstall the current official version with the official installer or rename the newest `app.asar.purge-*.bak` back to `app.asar`; reopen DSH and retry the switch. This avoids conflicts between the official installer and Purge's patches.
- The plugin never modifies or deletes Purge's `resources/app`, `app.asar.purge-*.bak` files or `.dsh/dsh-purge` state.

## Scope and limits

- Tested path: Windows x64, DSH Desktop `0.4.0-alpha.2` ↔ `0.3.0-rc.4` (history repair and plugin adaptation included); also tested with an applied `dsh-purge-community@1.9.0` (version/list reading works in the unpacked layout and version switching is safely blocked).
- macOS Apple Silicon (arm64): official `mac-arm64` zip download, extraction, `codesign` signature/version verification and detached swap helper are implemented; verified on a Mac Mini with the official 0.3.0-rc.4 package, installed-version reading and plugin preflight.
- Supported platforms: Windows x64 and macOS Apple Silicon (arm64); official macOS Intel (x64) packages are not available, so Intel Macs can read status but cannot switch versions.
- Switched plugin versions load after a full DSH restart; the plugin reports this and does not restart a second time automatically.
- Installers are verified through Authenticode and version resources rather than a pinned hash. Session-log compatibility handling targets 0.3.x (it marks 0.4-only events as `ignorable`).

## Development

```sh
npm install
npm test
```

Tests cover compatibility decisions, compatible version selection, upgrade/downgrade grouping, workspace v3→v2 migration, session-log event compatibility and restore, app.asar version reading, the plugin adaptation scan/switch flow, local HTTP API and client module registration.

## License

[MIT](./LICENSE)
