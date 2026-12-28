# dsh-version-control

DeepSeek Harness（DSH）桌面版**版本控制插件**（Windows x64 / macOS Apple Silicon）：用鼠标点选即可**升级或回退**官方版本，自动保护历史对话，并自动识别、切换不兼容的插件版本。

> 非 DeepSeek 官方插件。安装插件会在本机运行第三方代码，请先阅读源码。

## 它解决什么问题

1. **升级和回退都能点**：侧边栏「版本控制」窗口列出高于当前版本的「可升级」版本和低于当前版本的「可降级 / 回退」版本；选中后点一次按钮即可下载、校验并静默安装官方安装包。
2. **历史对话不丢**：DSH 0.4 把 `~/.dsh/storages/workspace.json` 升级到 v3，并在会话日志里写入 0.4 新增事件（例如 `environment/change`）。直接装回 0.3.x 时，前者让工作区列表消失，后者让旧版以“newer harness”为由拒绝加载整个会话。插件在回退前自动备份并把 workspace 还原为 v2，同时把旧版不认识的事件标记为 `ignorable: true`，历史会话即可继续加载。
3. **官方包可校验**：只从 `download.deepseek.com` 下载对应版本的官方安装包。Windows 校验 Authenticode 签名与版本资源；macOS 使用官方 `mac-arm64` 压缩包，解压后校验 `codesign` 签名（DeepSeek 开发者 ID）、`Info.plist` 版本号，再替换 `/Applications/DeepSeek Harness.app` 并重新打开。
4. **自动识别并适配插件版本**：切换版本后重新打开 DSH，插件会自动扫描其它第三方插件；兼容的保持原样，不兼容的从 npm 找出支持当前版本的最高兼容版本——可能是升级，也可能是回退——自动安装。
5. **可选的回滚快照**（默认关闭）：在窗口「回滚快照（可选）」里勾选后，每次升级/回退前会把 `~/.dsh/storages` 与 profile 配置文件复制到 `~/.dsh/dsh-version-control/snapshots/<快照 ID>/`；可在窗口查看历史快照并一键恢复（恢复前自动备份当前状态，恢复后需完整重启 DSH）。不包含会话日志、已装插件或 DSH 应用本体，也不依赖 Git。
6. **升级前先排查插件兼容性**：点击升级/回退按钮时，先检查已安装的第三方插件是否支持目标版本。若有插件声明不支持，确认弹窗会逐个列出它们并提示“升级/回退后可能被 DSH 停用”，用户可以选择取消或继续；继续后重启时会自动尝试把它们切换到兼容版本，找不到兼容版本则保持停用并在报告中提示。

## 安装

需要 DSH 桌面版 0.3.0-rc.1 及以上（已在 0.3.0-rc.4 与 0.4.0-alpha.2 实测）。

通过官方 CLI（GitHub 安装）：

```sh
dsh plugin --profile desktop add github:nfeuism/dsh-version-control
```

或者下载仓库后安装本地包：

```sh
npm pack
dsh plugin --profile desktop add ./dsh-version-control-0.4.0.tgz
```

装好后完整退出并重新打开 DSH。

## 使用

### 交互窗口（鼠标点击）

重启 DSH 后，左侧侧边栏会出现带图标的「版本控制」入口，点击即可打开交互窗口：

1. 在「选择目标版本」里点击选中一个版本：
   - **可升级**：高于当前版本（最新版带「最新」标记）；
   - **可降级 / 回退**：低于当前版本（上一版带「上一版」标记）。
2. 点「升级到 …」或「回退到 …」：先自动检查已安装插件是否支持目标版本，随后弹出确认框；若有不支持的插件，会逐个列出并提示升级/回退后可能被 DSH 停用，并给出「仍然升级并重启」/「仍然回退并重启」或「取消」。确认后才会退出并重启安装。
3. 「插件版本适配」区域可点「扫描并适配插件」，并直接查看每个插件的兼容结果、被升级或被回退到的版本；「当前状态」区域显示版本任务、备份目录与错误信息。
4. 「回滚快照（可选）」默认关闭：勾选后每次切换前自动创建快照；下面会列出快照 ID、版本变化与时间，点「恢复」并确认即可回滚 `storages` 与 profile 配置文件（恢复前自动备份当前状态；会话日志、插件与应用本体不变；恢复后需完整重启 DSH）。

### 斜杠命令与 Agent 工具

在 DSH 对话框中也可使用：

| 命令 | 作用 |
| --- | --- |
| `/downgrade list` | 列出可升级的较新版本与可回退的旧版本 |
| `/downgrade <版本>` / `/upgrade <版本>` | 高于当前版本即升级、低于即回退；自动下载校验、备份、迁移数据并重启 |
| `/downgrade preflight <版本>` | 切换前检查已安装插件是否支持目标版本，不兼容会列出并提示可能停用 |
| `/downgrade scan` | 按当前 DSH 版本扫描第三方插件，并把不兼容插件升级或回退到兼容版本 |
| `/downgrade status` | 查看版本任务、上次插件适配报告与备份目录 |
| `/downgrade help` | 帮助 |

Agent 工具 `dsh_version_control` 暴露同样的能力（`action`：`list` / `preflight` / `apply` / `scan` / `report`）。

### 版本切换过程

1. 确认目标版本与当前版本不同、且没有未完成的任务。
2. 下载官方安装包到 `~/.dsh/dsh-version-control/cache/` 并校验签名与版本。
3. 备份 `~/.dsh/storages/` 与 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`pnpm-workspace.yaml` 到 `~/.dsh/dsh-version-control/backups/<时间>-<旧版本>-to-<目标版本>/`。
4. **升级方向**：无需预迁移，新版本 DSH 启动时自行升级 workspace 存储。
   **回退方向**：若目标是 0.3.x 且 `workspace.json` 是 v3，还原为 v2；逐个扫描 `~/.dsh/sessions/` 下的 `.jsonl.zstd` 日志，把目标 0.3.x 不认识且未标记 `ignorable` 的事件标记为 `ignorable: true`，保留原始日志备份并清除对应会话的投影缓存（`session_projcache`），让旧版重新构建。遇到不认识的 workspace 版本直接中止，不做猜测。
5. 写入 `~/.dsh/dsh-version-control/pending.json`，由独立助手进程等待 DSH 退出后静默运行安装包、核对新版本并重新打开 DSH。
6. 重新打开后插件检测到待处理任务（或检测到手动降级），自动执行插件适配扫描并写入 `~/.dsh/dsh-version-control/last-report.json`。

### 插件版本适配规则

- 先看 `dsh.compatibility.dshReleases[当前版本]`；`compatible` / `incompatible` 直接生效。
- 否则看 `dsh.compatibility.dsh`，再否则看 `engines.dsh`（SemVer 范围，按 prerelease 语义判断）。
- 都没写时检查 `@deepseek-ai/dsh-*` 的 `peerDependencies` 范围。
- 仍然没有声明时记为 `unknown`，保持原样不自动替换。
- 对判定为不兼容的插件，从 npm registry 读取全部已发布版本，选出支持当前 DSH 版本的最高非废弃版本：
  - 比已装版本新 → 升级；
  - 比已装版本旧 → 回退；
  - 用 DSH 自带的 pnpm 在该 profile 内执行 `pnpm add <名称>@<版本>`。
- 找不到兼容版本或安装失败会在报告里写明，不会卸载原插件。

## 与 dsh-purge 共存

- `dsh-purge` 应用后会移动 `app.asar` 并改用解包目录 `resources/app`。此时版本控制插件会从 `resources/app/package.json` 读取当前版本，版本列表、升级前检查、插件适配和状态查询仍可使用。
- 升级/回退会被阻止并提示：只要 `app.asar` 尚未恢复（DSH 仍从 `resources/app` 运行），插件就会保持拦截。Purge 面板的还原/完全停用和 `/purge revert` 只还原宿主补丁，**不会**把解包目录打包回 `app.asar`。需要先完整退出 DSH，用官方安装包重装当前版本，或把最新的 `app.asar.purge-*.bak` 改名回 `app.asar`，重开 DSH 后再升级或回退，避免官方安装包与 Purge 补丁冲突。
- 插件不会修改或删除 Purge 的 `resources/app`、`app.asar.purge-*.bak` 和 `.dsh/dsh-purge` 状态。

## 实测范围与限制

- 实测路径：Windows x64，DSH Desktop `0.4.0-alpha.2` ↔ `0.3.0-rc.4`（含历史会话修复与插件适配）；并实测与已应用的 `dsh-purge-community@1.9.0` 共存（解包布局下可读取版本与列表，切换版本被安全拦截）。
- macOS Apple Silicon（arm64）：支持官方 `mac-arm64` zip 下载、解压、`codesign` 签名与版本校验及后台替换助手；已在 Mac Mini 上验证官方 0.3.0-rc.4 安装包校验、版本读取与插件预检。
- 支持平台：Windows x64 与 macOS Apple Silicon（arm64）；官方当前未提供 macOS Intel（x64）安装包，Intel Mac 可查看状态但不能切换。
- 自动切换的插件来自 npm registry；本地 tgz / link 安装的插件若需要切换且 npm 上有同名包，会改为 npm 版本。
- 切换插件版本后需要完整重启 DSH 才会加载新版本；插件会在报告中提示，不会自动再次重启。
- 安装包未做独立哈希比对，依赖 Authenticode 签名与版本资源；会话日志兼容处理针对 0.3.x 目标（0.4 新增事件标记为 `ignorable`）。

## 开发与测试

```sh
npm install
npm test
```

测试覆盖：兼容范围判断、兼容版本选择、可升级/可回退版本分组、workspace v3→v2 迁移、会话日志事件兼容处理与还原、app.asar 版本读取、插件适配扫描与切换流程、本地 HTTP 接口与客户端模块注册。

## 许可

[MIT](./LICENSE)
