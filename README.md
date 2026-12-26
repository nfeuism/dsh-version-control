# dsh-downgrade

DeepSeek Harness（DSH）桌面版降级插件（Windows x64）。把桌面应用回退到官方旧版本，同时保留历史对话索引，并在降级后为不兼容的已装插件切换兼容版本。

> 非 DeepSeek 官方插件。安装插件会在本机运行第三方代码，请先阅读源码。

## 它解决什么问题

1. **历史对话不丢**：DSH 0.4 把 `~/.dsh/storages/workspace.json` 的工作区域格式升级到 v3（`environments` 表 + `defaultEnvironmentId`）。直接装回 0.3.x 后，0.3 读不懂 v3，工作区和 `sessionIds` 索引从界面消失，看起来像历史对话没了（会话日志其实还在 `~/.dsh/sessions/`）。本插件在降级前把这一改动备份并还原为 0.3 能读的 v2（`path` 字段），保留全部工作区和会话 ID。
2. **官方包可校验**：只从 `download.deepseek.com` 下载对应版本的官方安装包，校验 Authenticode 签名者包含 DeepSeek、且安装包版本号等于目标版本后才执行静默安装。
3. **降级后插件适配**：重新打开 DSH 后自动扫描 profile 中其它第三方插件，读取其 `dsh.compatibility.dshReleases` / `dsh.compatibility.dsh` / `engines.dsh` / `@deepseek-ai/dsh-*` peer 依赖范围；对不兼容的插件从 npm 找出并安装支持目标版本的最高版本。

## 安装

需要 DSH 桌面版 0.3.0-rc.1 及以上（0.4.0-alpha.2 实测）。

通过官方 CLI（GitHub 安装）：

```sh
dsh plugin --profile desktop add github:nfeuism/dsh-downgrade
```

或者下载仓库后安装本地包：

```sh
npm pack
dsh plugin --profile desktop add ./dsh-downgrade-0.1.0.tgz
```

装好后完整退出并重新打开 DSH。

## 使用

### 交互式窗口（鼠标点击）

装好并重启 DSH 后，左侧侧边栏会出现带图标的「降级」入口，点击即可打开交互式降级窗口：

1. 在「选择要回退到的版本」里点击选中一个旧版本（可点「刷新列表」重新获取）。
2. 点「降级到 …」，在确认弹窗里核对备份、历史索引还原与重启说明后，点「确认降级并重启」。
3. 「插件兼容扫描」区域可点「扫描并切换不兼容插件」，并直接查看每个插件的兼容结果；「当前状态」区域显示降级任务、备份目录与错误信息。

### 斜杠命令与 Agent 工具

在 DSH 对话框输入：

| 命令 | 作用 |
| --- | --- |
| `/downgrade list` | 列出低于当前版本的官方发布标签 |
| `/downgrade 0.3.0-rc.4` | 下载、校验并安装 0.3.0-rc.4，自动备份与迁移历史索引，退出后重新打开 |
| `/downgrade scan` | 立即按当前版本扫描第三方插件，不兼容的切换到兼容版本 |
| `/downgrade status` | 查看降级任务、上次扫描报告与备份目录 |
| `/downgrade help` | 帮助 |

也可以直接对 Agent 说“把 DSH 降级到 0.3.0-rc.4”，Agent 会调用 `dsh_downgrade` 工具（`list` / `downgrade` / `scan` / `report`）。

### 降级过程

1. 确认目标版本低于当前版本；已有未完成降级任务时拒绝重复执行。
2. 下载官方安装包到 `~/.dsh/dsh-downgrade/cache/` 并校验签名与版本。
3. 备份 `~/.dsh/storages/` 与 profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`pnpm-workspace.yaml` 到 `~/.dsh/dsh-downgrade/backups/<时间>-<旧版本>-to-<目标版本>/`。`sessions/` 只追加、不复制也不修改。
4. 若目标是 0.3.x 且 `workspace.json` 是 v3，则还原为 v2；遇到不认识的版本直接中止，不做猜测。
5. 写入 `~/.dsh/dsh-downgrade/pending.json`，由独立助手进程等待 DSH 退出后静默运行安装包、核对新版本并重新打开 DSH。
6. 重新打开后插件检测到待处理任务，自动执行兼容扫描并写入 `~/.dsh/dsh-downgrade/last-report.json`。

### 兼容扫描规则

- 先看 `dsh.compatibility.dshReleases[目标版本]`；`compatible` / `incompatible` 直接生效。
- 否则看 `dsh.compatibility.dsh`，再否则看 `engines.dsh`（SemVer 范围，按 prerelease 语义判断）。
- 都没写时检查 `@deepseek-ai/dsh-*` 的 `peerDependencies` 范围。
- 仍然没有声明时记为 `unknown`，保持原样不自动替换。
- 对判定为不兼容的插件，从 npm registry 读取全部已发布版本，选出支持目标版本的最高非废弃版本，用 DSH 自带的 pnpm 在该 profile 内执行 `pnpm add <名称>@<版本>`。找不到兼容版本或安装失败会在报告里写明，不会卸载原插件。

## 实测范围与限制

- 实测路径：Windows x64，DSH Desktop `0.4.0-alpha.2` → `0.3.0-rc.4`；插件自身在 0.3.0-rc.4 与 0.4.0-alpha.2 上声明兼容。
- 目前只支持 Windows x64 桌面版的官方版本化安装包；Web / Linux / macOS 上 `/downgrade list` 等命令可用，但降级本身会拒绝执行。
- 自动切换的插件来自 npm registry；本地 tgz / link 安装的插件若需要切换且 npm 上有同名包，会改为 npm 版本。
- 切换插件版本后需要完整重启 DSH 才会加载新版本；插件会在报告中提示，不会自动再次重启。
- 安装包未做独立哈希比对，依赖 Authenticode 签名与版本资源；如需固定哈希，请在 [Issues](https://github.com/nfeuism/dsh-downgrade/issues) 提出。

## 开发与测试

```sh
npm install
npm test
```

测试覆盖：兼容范围判断、兼容版本选择、workspace v3→v2 迁移、app.asar 版本读取、扫描与切换流程（模拟 registry 与安装器）。

## 许可

[MIT](./LICENSE)
