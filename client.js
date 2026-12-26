// DSH client bundle in the module loader's lazy-CJS factory format.
// The host half lives in index.js / lib/http.js; this file only renders the
// sidebar entry and the interactive downgrade window.
window.__ModuleLoader__.load({
  id: "dsh-downgrade",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    var React = require("react");
    var h = React.createElement;
    var useState = React.useState;
    var useEffect = React.useEffect;
    var useCallback = React.useCallback;

    var STATUS_TEXT = {
      "awaiting-install": "等待 DSH 退出并安装",
      installed: "安装完成，等待兼容扫描",
      scanning: "正在扫描插件兼容性",
      done: "已完成",
      "install-failed": "安装失败",
      "scan-failed": "兼容扫描失败",
    };

    var CSS = `
.dshdg-root { box-sizing: border-box; height: 100%; overflow: auto; padding: 24px 28px 40px; color: var(--dsw-alias-label-primary, #1f2328); font-family: inherit; }
.dshdg-window { max-width: 900px; margin: 0 auto; background: var(--dsw-alias-bg-layer-1, #fff); border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.22)); border-radius: 16px; box-shadow: 0 14px 44px rgba(15,23,42,.10); overflow: hidden; }
.dshdg-bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 18px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.06)); border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.16)); }
.dshdg-logo { width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, #3b82f6 0%, #4f46e5 55%, #7c3aed 100%); box-shadow: 0 4px 12px rgba(79,70,229,.28); flex: 0 0 auto; }
.dshdg-titles { min-width: 0; flex: 1 1 180px; }
.dshdg-title { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.3; }
.dshdg-sub { margin: 2px 0 0; font-size: 12px; color: var(--dsw-alias-label-tertiary, #8c959f); line-height: 1.4; }
.dshdg-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.14)); color: var(--dsw-alias-label-primary, inherit); white-space: nowrap; }
.dshdg-body { padding: 20px 22px 24px; display: flex; flex-direction: column; gap: 16px; }
.dshdg-banner { border-radius: 10px; padding: 10px 12px; font-size: 13px; line-height: 1.6; display: flex; gap: 8px; align-items: flex-start; border: 1px solid transparent; }
.dshdg-banner svg { flex: 0 0 auto; margin-top: 2px; }
.dshdg-banner-info { background: rgba(79,70,229,.10); border-color: rgba(79,70,229,.22); }
.dshdg-banner-ok { background: rgba(16,185,129,.10); border-color: rgba(16,185,129,.24); }
.dshdg-banner-warn { background: rgba(245,158,11,.12); border-color: rgba(245,158,11,.26); }
.dshdg-banner-bad { background: rgba(239,68,68,.10); border-color: rgba(239,68,68,.24); }
.dshdg-card { border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18)); border-radius: 12px; padding: 16px 16px 18px; background: var(--dsw-alias-bg-layer-1, transparent); }
.dshdg-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dshdg-step { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; background: rgba(79,70,229,.14); color: var(--dsw-alias-label-brand, #4f46e5); flex: 0 0 auto; }
.dshdg-card-title { margin: 0; font-size: 14px; font-weight: 650; flex: 1 1 auto; }
.dshdg-hint { margin: 7px 0 12px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); }
.dshdg-muted { color: var(--dsw-alias-label-tertiary, #8c959f); font-size: 12px; line-height: 1.5; }
.dshdg-btn { appearance: none; border: 1px solid transparent; border-radius: 9px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 600; line-height: 1.2; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: background .15s, border-color .15s, opacity .15s, transform .05s; white-space: nowrap; }
.dshdg-btn:active:not(:disabled) { transform: translateY(1px); }
.dshdg-btn:disabled { opacity: .45; cursor: not-allowed; }
.dshdg-btn:focus-visible, .dshdg-version:focus-visible { outline: 2px solid var(--dsw-alias-label-brand, #4f46e5); outline-offset: 2px; }
.dshdg-btn-primary { background: linear-gradient(135deg, #4f46e5, #2563eb); color: #fff; box-shadow: 0 3px 10px rgba(37,99,235,.28); }
.dshdg-btn-primary:hover:not(:disabled) { filter: brightness(1.06); }
.dshdg-btn-secondary { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.10)); color: var(--dsw-alias-label-primary, inherit); border-color: var(--dsw-alias-border-l2, rgba(127,127,127,.22)); }
.dshdg-btn-secondary:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.18)); }
.dshdg-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary, #57606a); padding: 6px 10px; }
.dshdg-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.10)); color: var(--dsw-alias-label-primary, inherit); }
.dshdg-btn-danger { background: #dc2626; color: #fff; box-shadow: 0 3px 10px rgba(220,38,38,.24); }
.dshdg-versions { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 8px; max-height: 246px; overflow: auto; padding: 2px; }
.dshdg-version { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22)); border-radius: 9px; background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); font: inherit; font-size: 13px; text-align: left; cursor: pointer; transition: border-color .15s, background .15s; }
.dshdg-version:hover:not(:disabled) { border-color: var(--dsw-alias-label-brand, #6366f1); background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); }
.dshdg-version:disabled { opacity: .55; cursor: not-allowed; }
.dshdg-version.is-selected { border-color: var(--dsw-alias-label-brand, #4f46e5); background: rgba(79,70,229,.10); box-shadow: inset 0 0 0 1px var(--dsw-alias-label-brand, #4f46e5); font-weight: 650; }
.dshdg-radio { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid var(--dsw-alias-border-l1, #9ca3af); display: inline-grid; place-items: center; flex: 0 0 auto; }
.dshdg-version.is-selected .dshdg-radio { border-color: var(--dsw-alias-label-brand, #4f46e5); }
.dshdg-version.is-selected .dshdg-radio::after { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-brand, #4f46e5); }
.dshdg-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
.dshdg-note { margin: 12px 0 0; padding: 10px 12px; border-radius: 9px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); }
.dshdg-report { margin-top: 12px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18)); border-radius: 10px; overflow: hidden; }
.dshdg-report-head { padding: 9px 12px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); font-size: 12.5px; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dshdg-entry { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border-top: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.16)); }
.dshdg-entry-icon { width: 18px; height: 18px; margin-top: 1px; flex: 0 0 auto; display: grid; place-items: center; }
.dshdg-entry-main { min-width: 0; flex: 1; }
.dshdg-entry-name { font-size: 13px; font-weight: 600; word-break: break-word; }
.dshdg-entry-detail { margin-top: 2px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary, #8c959f); word-break: break-word; }
.dshdg-kv { display: flex; flex-direction: column; gap: 7px; margin-top: 8px; }
.dshdg-kv-row { display: flex; gap: 10px; font-size: 12.5px; line-height: 1.55; flex-wrap: wrap; }
.dshdg-kv-key { flex: 0 0 92px; color: var(--dsw-alias-label-tertiary, #8c959f); }
.dshdg-kv-val { flex: 1 1 220px; min-width: 0; word-break: break-all; }
.dshdg-spinner { width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; display: inline-block; animation: dshdg-spin .8s linear infinite; flex: 0 0 auto; }
@keyframes dshdg-spin { to { transform: rotate(360deg); } }
.dshdg-overlay { position: fixed; inset: 0; z-index: 2147483000; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
.dshdg-dialog { width: min(500px, 100%); max-height: calc(100vh - 48px); overflow: auto; box-sizing: border-box; background: var(--dsw-alias-bg-layer-1, #fff); color: var(--dsw-alias-label-primary, #111); border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.24)); border-radius: 16px; box-shadow: 0 24px 80px rgba(0,0,0,.28); padding: 22px; }
.dshdg-dialog h2 { margin: 0 0 8px; font-size: 16px; font-weight: 650; }
.dshdg-dialog p { margin: 0 0 8px; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); }
.dshdg-dialog ul { margin: 8px 0 4px; padding-left: 19px; font-size: 13px; line-height: 1.75; color: var(--dsw-alias-label-secondary, #57606a); }
.dshdg-dialog-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; flex-wrap: wrap; }
@media (max-width: 640px) { .dshdg-root { padding: 12px; } .dshdg-body { padding: 14px; } .dshdg-kv-key { flex-basis: 100%; } }
`;

    function apiUrl(path) {
      try {
        var base = new URL(document.baseURI || window.location.href);
        if (!base.pathname.endsWith("/")) base.pathname = base.pathname.replace(/[^/]*$/, "");
        base.search = "";
        base.hash = "";
        return new URL(String(path).replace(/^\//, ""), base).toString();
      } catch (error) {
        return path;
      }
    }

    async function api(path, init) {
      var request = Object.assign({ cache: "no-store", credentials: "same-origin" }, init || {});
      if (request.body !== undefined) {
        request.headers = Object.assign({ "content-type": "application/json" }, request.headers || {});
      }
      var response = await fetch(apiUrl(path), request);
      var text = await response.text();
      var data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (error) {
        throw new Error("服务返回了无法解析的内容（HTTP " + response.status + "）");
      }
      if (!response.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || "请求失败（HTTP " + response.status + "）");
      }
      return data;
    }

    function fmtTime(value) {
      if (!value) return "";
      var date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString("zh-CN", { hour12: false });
    }

    function DowngradeIcon(props) {
      var size = (props && props.size) || 16;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false },
        h("path", { d: "M12 4v10.5" }),
        h("path", { d: "M7.6 10.4 12 14.8l4.4-4.4" }),
        h("path", { d: "M5 19.5h14" })
      );
    }

    function StatusGlyph(props) {
      var tone = props.tone || "idle";
      var size = props.size || 16;
      var color = tone === "ok" ? "#10b981" : tone === "info" ? "#6366f1" : tone === "warn" ? "#f59e0b" : tone === "bad" ? "#ef4444" : "#9ca3af";
      var common = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: color, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
      if (tone === "ok") return h("svg", common, h("path", { d: "M3.5 8.4 6.5 11.2 12.5 4.8" }));
      if (tone === "info") return h("svg", common, h("path", { d: "M8 3v9.5" }), h("path", { d: "M4.5 9 8 12.5 11.5 9" }));
      if (tone === "warn") return h("svg", common, h("path", { d: "M8 2.8 14 13H2L8 2.8Z" }), h("path", { d: "M8 6.3v3.4" }), h("path", { d: "M8 11.4h.01" }));
      if (tone === "bad") return h("svg", common, h("path", { d: "M4.3 4.3l7.4 7.4" }), h("path", { d: "M11.7 4.3l-7.4 7.4" }));
      return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.4 }), h("path", { d: "M6.2 6.2c.3-.8 1-1.2 1.8-1.2 1 0 1.8.6 1.8 1.5 0 1.3-1.8 1.2-1.8 2.6" }), h("path", { d: "M8 11.7h.01" }));
    }

    function Spinner() {
      return h("span", { className: "dshdg-spinner", "aria-hidden": true });
    }

    function Banner(props) {
      return h("div", { className: "dshdg-banner dshdg-banner-" + (props.tone || "info"), role: props.tone === "bad" ? "alert" : "status" },
        h(StatusGlyph, { tone: props.tone || "info" }),
        h("span", null, props.children)
      );
    }

    function VersionPicker(props) {
      var versions = props.versions;
      var loading = props.loading;
      var error = props.error;
      var selected = props.selected;
      var disabled = props.disabled;
      return h("section", { className: "dshdg-card", "aria-labelledby": "dshdg-versions-title" },
        h("div", { className: "dshdg-card-head" },
          h("span", { className: "dshdg-step", "aria-hidden": true }, "1"),
          h("h2", { className: "dshdg-card-title", id: "dshdg-versions-title" }, "选择要回退到的版本"),
          h("button", { type: "button", className: "dshdg-btn dshdg-btn-ghost", onClick: props.onReload, disabled: disabled || loading }, loading ? h(React.Fragment, null, h(Spinner), "加载中…") : "刷新列表")
        ),
        h("p", { className: "dshdg-hint" }, "下面只列出低于当前版本的官方发布标签。点击一个版本即可选中；下载安装前还会校验 DeepSeek 签名和版本号。"),
        error ? h(Banner, { tone: "warn" }, error) : null,
        loading && versions.length === 0
          ? h("p", { className: "dshdg-muted" }, h(Spinner), " 正在获取版本列表…")
          : versions.length === 0
            ? h("p", { className: "dshdg-muted" }, "没有找到更旧的版本。")
            : h("div", { className: "dshdg-versions", role: "radiogroup", "aria-label": "可回退的旧版本" },
                versions.map(function (version) {
                  var isSelected = selected === version;
                  return h("button", {
                    key: version,
                    type: "button",
                    role: "radio",
                    "aria-checked": isSelected ? "true" : "false",
                    className: "dshdg-version" + (isSelected ? " is-selected" : ""),
                    onClick: function () { props.onSelect(version); },
                    disabled: disabled
                  },
                    h("span", { className: "dshdg-radio", "aria-hidden": true }),
                    h("span", null, version)
                  );
                })
              ),
        h("div", { className: "dshdg-actions" },
          h("button", { type: "button", className: "dshdg-btn dshdg-btn-primary", onClick: props.onDowngrade, disabled: disabled || !selected },
            h(DowngradeIcon, { size: 15 }),
            props.installing ? "正在退出并安装…" : (selected ? ("降级到 " + selected) : "先选择一个版本")
          ),
          selected ? h("span", { className: "dshdg-selected-hint" }, "已选择：" + selected) : h("span", { className: "dshdg-selected-hint" }, "选中版本后点击左侧按钮")
        ),
        h("p", { className: "dshdg-note" }, "降级前会自动备份 storages、会话日志与 profile 配置，并把 0.4 的 workspace.json 还原为 0.3 可读的 v2；0.4 新增的会话事件会被标记为 ignorable，避免旧版拒绝加载历史会话。随后 DSH 退出并静默安装官方旧版本，完成后自动重新打开。")
      );
    }

    function entryTone(entry) {
      if (entry.action === "installed") return "info";
      if (entry.action === "not-found" || entry.action === "install-failed") return "bad";
      if (entry.action === "skipped" || entry.status === "unknown") return "idle";
      return "ok";
    }

    function entryDetail(entry) {
      if (entry.action === "installed") return "不兼容（" + entry.detail + "）→ 已安装 " + entry.name + "@" + entry.installedVersion + "（" + (entry.afterStatus || "unknown") + "）";
      if (entry.action === "not-found") return "不兼容（" + entry.detail + "）→ " + entry.note;
      if (entry.action === "install-failed") return "不兼容（" + entry.detail + "）→ 安装 " + entry.targetVersion + " 失败：" + entry.error;
      if (entry.action === "skipped") return entry.detail;
      if (entry.status === "compatible") return "兼容（" + entry.detail + "）";
      return (entry.detail || "未声明兼容信息") + "，保持原样";
    }

    function ScanPanel(props) {
      var report = props.report;
      var disabled = props.disabled;
      var scanning = props.scanning;
      var installedCount = report ? (report.entries || []).filter(function (entry) { return entry.action === "installed"; }).length : 0;
      return h("section", { className: "dshdg-card", "aria-labelledby": "dshdg-scan-title" },
        h("div", { className: "dshdg-card-head" },
          h("span", { className: "dshdg-step", "aria-hidden": true }, "2"),
          h("h2", { className: "dshdg-card-title", id: "dshdg-scan-title" }, "插件兼容扫描"),
          h("button", { type: "button", className: "dshdg-btn dshdg-btn-secondary", onClick: props.onScan, disabled: disabled },
            scanning ? h(React.Fragment, null, h(Spinner), "扫描中…") : "扫描并切换不兼容插件"
          )
        ),
        h("p", { className: "dshdg-hint" }, "按当前 DSH 版本检查已安装的第三方插件；不兼容的插件会从 npm 安装支持当前版本的最新兼容版本。未声明兼容信息的插件保持原样。"),
        !report
          ? h("p", { className: "dshdg-muted" }, "还没有扫描报告，点击右上角按钮运行一次扫描。")
          : h("div", { className: "dshdg-report" },
              h("div", { className: "dshdg-report-head" },
                h("span", null, "目标版本 " + report.targetVersion),
                h("span", null, (installedCount > 0 ? "已切换 " + installedCount + " 个插件" : "没有需要切换的插件") + " · " + fmtTime(report.scannedAt))
              ),
              (report.entries || []).map(function (entry) {
                var version = entry.action === "installed"
                  ? entry.previousVersion + " → " + entry.installedVersion
                  : (entry.installedVersion || entry.previousVersion || "");
                return h("div", { className: "dshdg-entry", key: entry.name },
                  h("span", { className: "dshdg-entry-icon" }, h(StatusGlyph, { tone: entryTone(entry) })),
                  h("div", { className: "dshdg-entry-main" },
                    h("div", { className: "dshdg-entry-name" }, entry.name + (version ? "  " + version : "")),
                    h("div", { className: "dshdg-entry-detail" }, entryDetail(entry))
                  )
                );
              })
            ),
        report && report.restartRequired
          ? h("div", { style: { marginTop: "12px" } }, h(Banner, { tone: "warn" }, "已切换插件版本，请完整退出并重新打开 DSH 以加载新版本。"))
          : null
      );
    }

    function StatusPanel(props) {
      var pending = props.pending;
      var state = props.state || {};
      return h("section", { className: "dshdg-card", "aria-labelledby": "dshdg-status-title" },
        h("div", { className: "dshdg-card-head" },
          h("span", { className: "dshdg-step", "aria-hidden": true }, "3"),
          h("h2", { className: "dshdg-card-title", id: "dshdg-status-title" }, "当前状态")
        ),
        !pending
          ? h("p", { className: "dshdg-hint", style: { marginBottom: 0 } }, "没有进行中的降级任务。上次记录版本：" + (state.lastSeenVersion || "暂无"))
          : h("div", { className: "dshdg-kv" },
              h("div", { className: "dshdg-kv-row" }, h("span", { className: "dshdg-kv-key" }, "任务状态"), h("span", { className: "dshdg-kv-val" }, (STATUS_TEXT[pending.status] || pending.status || "未知") + (pending.fromVersion && pending.targetVersion ? "（" + pending.fromVersion + " → " + pending.targetVersion + "）" : ""))),
              pending.finishedAt ? h("div", { className: "dshdg-kv-row" }, h("span", { className: "dshdg-kv-key" }, "完成时间"), h("span", { className: "dshdg-kv-val" }, fmtTime(pending.finishedAt))) : null,
              pending.backupDir ? h("div", { className: "dshdg-kv-row" }, h("span", { className: "dshdg-kv-key" }, "备份目录"), h("span", { className: "dshdg-kv-val" }, pending.backupDir)) : null,
              pending.error ? h("div", { className: "dshdg-kv-row" }, h("span", { className: "dshdg-kv-key" }, "错误"), h("span", { className: "dshdg-kv-val" }, pending.error)) : null,
              pending.scanError ? h("div", { className: "dshdg-kv-row" }, h("span", { className: "dshdg-kv-key" }, "扫描错误"), h("span", { className: "dshdg-kv-val" }, pending.scanError)) : null
            )
      );
    }

    function ConfirmDialog(props) {
      return h("div", { className: "dshdg-overlay", role: "presentation" },
        h("div", { className: "dshdg-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "dshdg-confirm-title" },
          h("h2", { id: "dshdg-confirm-title" }, "确认降级到 " + props.version + "？"),
          h("p", null, "此操作会退出并重启 DSH，请先保存手头正在处理的内容。"),
          h("ul", null,
            h("li", null, "备份 storages、会话日志与 profile 配置到 ~/.dsh/dsh-downgrade/backups/"),
            h("li", null, "把 workspace.json 从 v3 还原为 v2，保留历史会话索引"),
            h("li", null, "把 0.4 新增的会话事件标记为 ignorable，让 0.3 能加载历史会话"),
            h("li", null, "下载并校验 DeepSeek 官方安装包（签名 + 版本号）"),
            h("li", null, "静默安装 " + props.version + " 并重新打开 DSH"),
            h("li", null, "重新打开后自动扫描其他插件，并切换不兼容的版本")
          ),
          h("div", { className: "dshdg-dialog-actions" },
            h("button", { type: "button", className: "dshdg-btn dshdg-btn-secondary", onClick: props.onCancel, disabled: props.busy }, "取消"),
            h("button", { type: "button", className: "dshdg-btn dshdg-btn-danger", onClick: props.onConfirm, disabled: props.busy }, h(DowngradeIcon, { size: 15 }), "确认降级并重启")
          )
        )
      );
    }

    function DowngradePage() {
      var stateHook = useState(null);
      var data = stateHook[0];
      var setData = stateHook[1];
      var versionsHook = useState([]);
      var versions = versionsHook[0];
      var setVersions = versionsHook[1];
      var selectedHook = useState("");
      var selected = selectedHook[0];
      var setSelected = selectedHook[1];
      var loadingVersionsHook = useState(false);
      var loadingVersions = loadingVersionsHook[0];
      var setLoadingVersions = loadingVersionsHook[1];
      var versionsErrorHook = useState("");
      var versionsError = versionsErrorHook[0];
      var setVersionsError = versionsErrorHook[1];
      var busyHook = useState("");
      var busy = busyHook[0];
      var setBusy = busyHook[1];
      var errorHook = useState("");
      var error = errorHook[0];
      var setError = errorHook[1];
      var noticeHook = useState("");
      var notice = noticeHook[0];
      var setNotice = noticeHook[1];
      var confirmHook = useState(false);
      var confirming = confirmHook[0];
      var setConfirming = confirmHook[1];
      var reportHook = useState(null);
      var scanReport = reportHook[0];
      var setScanReport = reportHook[1];

      var refresh = useCallback(async function () {
        try {
          var state = await api("/dsh-downgrade/state");
          setData(state);
          if (state.report) setScanReport(state.report);
        } catch (fetchError) {
          setError("读取状态失败：" + (fetchError && fetchError.message ? fetchError.message : fetchError));
        }
      }, []);

      var loadVersions = useCallback(async function () {
        setLoadingVersions(true);
        setVersionsError("");
        try {
          var result = await api("/dsh-downgrade/versions");
          setVersions(result.versions || []);
        } catch (fetchError) {
          setVersionsError("获取版本列表失败：" + (fetchError && fetchError.message ? fetchError.message : fetchError));
        } finally {
          setLoadingVersions(false);
        }
      }, []);

      useEffect(function () {
        refresh();
        loadVersions();
      }, [refresh, loadVersions]);

      useEffect(function () {
        function onFocus() { refresh(); }
        window.addEventListener("focus", onFocus);
        return function () { window.removeEventListener("focus", onFocus); };
      }, [refresh]);

      var supported = !data || data.supported !== false;
      var installing = busy === "installing";
      var busyAny = busy !== "";
      var pending = data && data.pending ? data.pending : null;
      var report = scanReport || (data && data.report) || null;

      var onReload = function () {
        setError("");
        loadVersions();
        refresh();
      };

      var runScan = async function () {
        setBusy("scan");
        setError("");
        setNotice("");
        try {
          var result = await api("/dsh-downgrade/scan", { method: "POST", body: "{}" });
          setScanReport(result.report);
          var changed = (result.report.entries || []).filter(function (entry) { return entry.action === "installed"; });
          setNotice(changed.length > 0 ? "扫描完成：已切换 " + changed.length + " 个不兼容插件，请完整重启 DSH 以加载新版本。" : "扫描完成：没有发现需要切换的插件。");
          refresh();
        } catch (scanError) {
          setError("兼容扫描失败：" + (scanError && scanError.message ? scanError.message : scanError));
        } finally {
          setBusy("");
        }
      };

      var askDowngrade = function () {
        if (!selected || busyAny || !supported) return;
        setConfirming(true);
      };

      var confirmDowngrade = async function () {
        var target = selected;
        setConfirming(false);
        setBusy("downgrade");
        setError("");
        setNotice("正在下载并校验官方安装包，请稍候…");
        try {
          var result = await api("/dsh-downgrade/downgrade", { method: "POST", body: JSON.stringify({ version: target }) });
          setBusy("installing");
          setNotice("已开始从 " + result.fromVersion + " 降级到 " + result.targetVersion + (result.migratedSessions > 0 ? "，已兼容处理 " + result.migratedSessions + " 个会话日志" : "") + "。DSH 将在约 3 秒后退出并安装，完成后自动重新打开。");
        } catch (downgradeError) {
          setBusy("");
          setNotice("");
          setError("降级失败：" + (downgradeError && downgradeError.message ? downgradeError.message : downgradeError));
        }
      };

      var current = data && data.currentVersion ? data.currentVersion : "…";

      return h("div", { className: "dshdg-root" },
        h("style", null, CSS),
        h("div", { className: "dshdg-window" },
          h("div", { className: "dshdg-bar" },
            h("div", { className: "dshdg-logo", "aria-hidden": true }, h(DowngradeIcon, { size: 21 })),
            h("div", { className: "dshdg-titles" },
              h("h1", { className: "dshdg-title" }, "DSH 降级"),
              h("p", { className: "dshdg-sub" }, "鼠标点选即可回退版本 · 自动保护历史会话索引 · 自动适配插件")
            ),
            h("span", { className: "dshdg-pill" }, current === "…" ? "读取版本中…" : "当前 " + current),
            h("button", { type: "button", className: "dshdg-btn dshdg-btn-ghost", onClick: onReload, disabled: busyAny, title: "刷新状态" }, "刷新")
          ),
          h("div", { className: "dshdg-body" },
            data === null ? h(Banner, { tone: "info" }, h(Spinner), " 正在加载…") : null,
            !supported ? h(Banner, { tone: "warn" }, "当前环境不是受支持的 Windows x64 桌面版，只能查看状态，不能执行降级。") : null,
            error ? h(Banner, { tone: "bad" }, error) : null,
            notice ? h(Banner, { tone: installing ? "info" : "ok" }, notice) : null,
            h(VersionPicker, {
              versions: versions,
              loading: loadingVersions,
              error: versionsError,
              selected: selected,
              disabled: busyAny || !supported,
              installing: installing,
              onReload: onReload,
              onSelect: function (version) { setSelected(version); setError(""); },
              onDowngrade: askDowngrade
            }),
            h(ScanPanel, {
              report: report,
              scanning: busy === "scan",
              disabled: busyAny || !supported,
              onScan: runScan
            }),
            h(StatusPanel, { pending: pending, state: data && data.state ? data.state : {} }),
            h("p", { className: "dshdg-muted", style: { margin: 0 } }, "也可以在对话框中输入 /downgrade 或让 Agent 调用 dsh_downgrade 工具。安装包来源：download.deepseek.com；仅支持 Windows x64 桌面版。")
          )
        ),
        confirming ? h(ConfirmDialog, { version: selected, onCancel: function () { setConfirming(false); }, onConfirm: confirmDowngrade, busy: installing }) : null
      );
    }

    function apply(ctx) {
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register(
          { name: "sidebar.panellist", id: "dsh-downgrade", order: 35, label: "降级" },
          DowngradeIcon
        );
      });
      ctx.slots.inject("main", function () {
        return ctx.slots.register(
          { name: "main", key: "dsh-downgrade" },
          DowngradePage
        );
      });
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    return module.exports;
  }
});
