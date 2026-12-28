// DSH client bundle in the module loader's lazy-CJS factory format.
// The host half lives in index.js / lib/http.js; this file renders the sidebar
// entry and the interactive version-control window.
window.__ModuleLoader__.load({
  id: "dsh-version-control",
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
      installed: "安装完成，等待插件适配扫描",
      scanning: "正在扫描并适配插件",
      done: "已完成",
      "install-failed": "安装失败",
      "scan-failed": "插件适配失败",
    };

    var CSS = `
.dshvc-root { box-sizing: border-box; height: 100%; overflow: auto; padding: 24px 28px 40px; color: var(--dsw-alias-label-primary, #1f2328); font-family: inherit; }
.dshvc-window { max-width: 900px; margin: 0 auto; background: var(--dsw-alias-bg-layer-1, #fff); border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.22)); border-radius: 16px; box-shadow: 0 14px 44px rgba(15,23,42,.10); overflow: hidden; }
.dshvc-bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 18px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.06)); border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.16)); }
.dshvc-logo { width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, #3b82f6 0%, #4f46e5 55%, #7c3aed 100%); box-shadow: 0 4px 12px rgba(79,70,229,.28); flex: 0 0 auto; }
.dshvc-titles { min-width: 0; flex: 1 1 180px; }
.dshvc-title { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.3; }
.dshvc-sub { margin: 2px 0 0; font-size: 12px; color: var(--dsw-alias-label-tertiary, #8c959f); line-height: 1.4; }
.dshvc-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.14)); color: var(--dsw-alias-label-primary, inherit); white-space: nowrap; }
.dshvc-body { padding: 20px 22px 24px; display: flex; flex-direction: column; gap: 16px; }
.dshvc-banner { border-radius: 10px; padding: 10px 12px; font-size: 13px; line-height: 1.6; display: flex; gap: 8px; align-items: flex-start; border: 1px solid transparent; }
.dshvc-banner svg { flex: 0 0 auto; margin-top: 2px; }
.dshvc-banner-info { background: rgba(79,70,229,.10); border-color: rgba(79,70,229,.22); }
.dshvc-banner-ok { background: rgba(16,185,129,.10); border-color: rgba(16,185,129,.24); }
.dshvc-banner-warn { background: rgba(245,158,11,.12); border-color: rgba(245,158,11,.26); }
.dshvc-banner-bad { background: rgba(239,68,68,.10); border-color: rgba(239,68,68,.24); }
.dshvc-card { border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18)); border-radius: 12px; padding: 16px 16px 18px; background: var(--dsw-alias-bg-layer-1, transparent); }
.dshvc-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dshvc-step { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; background: rgba(79,70,229,.14); color: var(--dsw-alias-label-brand, #4f46e5); flex: 0 0 auto; }
.dshvc-card-title { margin: 0; font-size: 14px; font-weight: 650; flex: 1 1 auto; }
.dshvc-hint { margin: 7px 0 12px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-muted { color: var(--dsw-alias-label-tertiary, #8c959f); font-size: 12px; line-height: 1.5; }
.dshvc-btn { appearance: none; border: 1px solid transparent; border-radius: 9px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 600; line-height: 1.2; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: background .15s, border-color .15s, opacity .15s, transform .05s; white-space: nowrap; }
.dshvc-btn:active:not(:disabled) { transform: translateY(1px); }
.dshvc-btn:disabled { opacity: .45; cursor: not-allowed; }
.dshvc-btn:focus-visible, .dshvc-version:focus-visible { outline: 2px solid var(--dsw-alias-label-brand, #4f46e5); outline-offset: 2px; }
.dshvc-btn-primary { background: linear-gradient(135deg, #4f46e5, #2563eb); color: #fff; box-shadow: 0 3px 10px rgba(37,99,235,.28); }
.dshvc-btn-primary:hover:not(:disabled) { filter: brightness(1.06); }
.dshvc-btn-upgrade { background: linear-gradient(135deg, #059669, #2563eb); color: #fff; box-shadow: 0 3px 10px rgba(5,150,105,.28); }
.dshvc-btn-upgrade:hover:not(:disabled) { filter: brightness(1.06); }
.dshvc-btn-secondary { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.10)); color: var(--dsw-alias-label-primary, inherit); border-color: var(--dsw-alias-border-l2, rgba(127,127,127,.22)); }
.dshvc-btn-secondary:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.18)); }
.dshvc-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary, #57606a); padding: 6px 10px; }
.dshvc-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.10)); color: var(--dsw-alias-label-primary, inherit); }
.dshvc-btn-danger { background: #dc2626; color: #fff; box-shadow: 0 3px 10px rgba(220,38,38,.24); }
.dshvc-group { margin-bottom: 12px; }
.dshvc-group:last-of-type { margin-bottom: 0; }
.dshvc-group-title { display: flex; align-items: center; gap: 7px; margin: 0 0 8px; font-size: 12px; font-weight: 650; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-group-title .up { color: #059669; }
.dshvc-group-title .down { color: #d97706; }
.dshvc-versions { display: grid; grid-template-columns: repeat(auto-fill, minmax(182px, 1fr)); gap: 8px; max-height: 192px; overflow: auto; padding: 2px; }
.dshvc-version { position: relative; display: flex; align-items: center; gap: 8px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22)); border-radius: 9px; background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); font: inherit; font-size: 13px; text-align: left; cursor: pointer; transition: border-color .15s, background .15s; white-space: nowrap; }
.dshvc-version:hover:not(:disabled) { border-color: var(--dsw-alias-label-brand, #6366f1); background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); }
.dshvc-version:disabled { opacity: .55; cursor: not-allowed; }
.dshvc-version.is-selected { border-color: var(--dsw-alias-label-brand, #4f46e5); background: rgba(79,70,229,.10); box-shadow: inset 0 0 0 1px var(--dsw-alias-label-brand, #4f46e5); font-weight: 650; }
.dshvc-version.is-upgrade.is-selected { border-color: #059669; box-shadow: inset 0 0 0 1px #059669; background: rgba(5,150,105,.10); }
.dshvc-radio { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid var(--dsw-alias-border-l1, #9ca3af); display: inline-grid; place-items: center; flex: 0 0 auto; }
.dshvc-version.is-selected .dshvc-radio { border-color: var(--dsw-alias-label-brand, #4f46e5); }
.dshvc-version.is-upgrade.is-selected .dshvc-radio { border-color: #059669; }
.dshvc-version.is-selected .dshvc-radio::after { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-brand, #4f46e5); }
.dshvc-version.is-upgrade.is-selected .dshvc-radio::after { background: #059669; }
.dshvc-tag { margin-left: auto; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 650; line-height: 1.5; background: rgba(5,150,105,.14); color: #047857; white-space: nowrap; }
.dshvc-tag.down { background: rgba(217,119,6,.14); color: #b45309; }
.dshvc-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
.dshvc-selected-hint { font-size: 12.5px; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-note { margin: 12px 0 0; padding: 10px 12px; border-radius: 9px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); }
.dshvc-report { margin-top: 12px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18)); border-radius: 10px; overflow: hidden; }
.dshvc-report-head { padding: 9px 12px; background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); font-size: 12.5px; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dshvc-entry { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border-top: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.16)); }
.dshvc-entry-icon { width: 18px; height: 18px; margin-top: 1px; flex: 0 0 auto; display: grid; place-items: center; }
.dshvc-entry-main { min-width: 0; flex: 1; }
.dshvc-entry-name { font-size: 13px; font-weight: 600; word-break: break-word; }
.dshvc-entry-detail { margin-top: 2px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-tertiary, #8c959f); word-break: break-word; }
.dshvc-kv { display: flex; flex-direction: column; gap: 7px; margin-top: 8px; }
.dshvc-kv-row { display: flex; gap: 10px; font-size: 12.5px; line-height: 1.55; flex-wrap: wrap; }
.dshvc-kv-key { flex: 0 0 92px; color: var(--dsw-alias-label-tertiary, #8c959f); }
.dshvc-kv-val { flex: 1 1 220px; min-width: 0; word-break: break-all; }
.dshvc-spinner { width: 14px; height: 14px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; display: inline-block; animation: dshvc-spin .8s linear infinite; flex: 0 0 auto; }
@keyframes dshvc-spin { to { transform: rotate(360deg); } }
.dshvc-overlay { position: fixed; inset: 0; z-index: 2147483000; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
.dshvc-dialog { width: min(500px, 100%); max-height: calc(100vh - 48px); overflow: auto; box-sizing: border-box; background: var(--dsw-alias-bg-layer-1, #fff); color: var(--dsw-alias-label-primary, #111); border: 1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.24)); border-radius: 16px; box-shadow: 0 24px 80px rgba(0,0,0,.28); padding: 22px; }
.dshvc-dialog h2 { margin: 0 0 8px; font-size: 16px; font-weight: 650; }
.dshvc-dialog p { margin: 0 0 8px; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-dialog ul { margin: 8px 0 4px; padding-left: 19px; font-size: 13px; line-height: 1.75; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-warn-box { margin: 10px 0 12px; padding: 10px 12px; border-radius: 9px; background: rgba(245,158,11,.12); border: 1px solid rgba(245,158,11,.34); font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-primary, inherit); }
.dshvc-warn-box .title { font-weight: 650; color: #d97706; margin-bottom: 4px; }
.dshvc-warn-box ul { margin: 4px 0 6px; padding-left: 18px; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-warn-box .note { color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-ok-box { margin: 10px 0 12px; padding: 9px 12px; border-radius: 9px; background: rgba(16,185,129,.10); border: 1px solid rgba(16,185,129,.28); font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary, #57606a); }
.dshvc-snap-option { display: flex; align-items: center; gap: 8px; margin: 10px 0 4px; font-size: 13px; cursor: pointer; user-select: none; }
.dshvc-snap-option input { width: 16px; height: 16px; margin: 0; accent-color: var(--dsw-alias-label-brand, #4f46e5); flex: 0 0 auto; }
.dshvc-snapshots { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; max-height: 210px; overflow: auto; }
.dshvc-snapshot { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.18)); border-radius: 9px; background: var(--dsw-alias-bg-layer-1, transparent); }
.dshvc-snapshot-main { flex: 1; min-width: 0; }
.dshvc-snapshot-id { font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--dsw-alias-label-primary, inherit); word-break: break-all; }
.dshvc-snapshot-meta { margin-top: 2px; font-size: 12px; color: var(--dsw-alias-label-tertiary, #8c959f); }
.dshvc-dialog-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; flex-wrap: wrap; }
@media (max-width: 640px) { .dshvc-root { padding: 12px; } .dshvc-body { padding: 14px; } .dshvc-kv-key { flex-basis: 100%; } }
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

    function VersionControlIcon(props) {
      var size = (props && props.size) || 16;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false },
        h("path", { d: "M8.5 4.5v12" }),
        h("path", { d: "M5.2 8 8.5 4.5 11.8 8" }),
        h("path", { d: "M15.5 19.5v-12" }),
        h("path", { d: "M12.2 16 15.5 19.5 18.8 16" })
      );
    }

    function MoveIcon(props) {
      var size = (props && props.size) || 15;
      var upgrade = props && props.direction === "upgrade";
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false },
        upgrade ? h("path", { d: "M12 19V5" }) : h("path", { d: "M12 5v14" }),
        upgrade ? h("path", { d: "M6 11l6-6 6 6" }) : h("path", { d: "M6 13l6 6 6-6" }),
        upgrade ? h("path", { d: "M5 21h14" }) : h("path", { d: "M5 21h14" })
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
      return h("span", { className: "dshvc-spinner", "aria-hidden": true });
    }

    function Banner(props) {
      return h("div", { className: "dshvc-banner dshvc-banner-" + (props.tone || "info"), role: props.tone === "bad" ? "alert" : "status" },
        h(StatusGlyph, { tone: props.tone || "info" }),
        h("span", null, props.children)
      );
    }

    function VersionGroup(props) {
      var direction = props.direction;
      var list = props.versions;
      if (!list || list.length === 0) return null;
      return h("div", { className: "dshvc-group" },
        h("h3", { className: "dshvc-group-title" },
          h("span", { className: direction === "upgrade" ? "up" : "down" }, direction === "upgrade" ? "↑" : "↓"),
          direction === "upgrade" ? "可升级（高于当前版本）" : "可降级 / 回退（低于当前版本）",
          h("span", { className: "dshvc-muted" }, "（" + list.length + " 个）")
        ),
        h("div", { className: "dshvc-versions", role: "radiogroup", "aria-label": direction === "upgrade" ? "可升级版本" : "可回退版本" },
          list.map(function (version, index) {
            var isSelected = props.selected === version;
            return h("button", {
              key: version,
              type: "button",
              role: "radio",
              "aria-checked": isSelected ? "true" : "false",
              className: "dshvc-version" + (direction === "upgrade" ? " is-upgrade" : "") + (isSelected ? " is-selected" : ""),
              onClick: function () { props.onSelect(version); },
              disabled: props.disabled
            },
              h("span", { className: "dshvc-radio", "aria-hidden": true }),
              h("span", null, version),
              direction === "upgrade" && index === 0 ? h("span", { className: "dshvc-tag" }, "最新") : null,
              direction === "downgrade" && index === 0 ? h("span", { className: "dshvc-tag down" }, "上一版") : null
            );
          })
        )
      );
    }

    function VersionPicker(props) {
      var upgrades = props.upgrades || [];
      var downgrades = props.downgrades || [];
      var selected = props.selected;
      var direction = upgrades.indexOf(selected) !== -1 ? "upgrade" : "downgrade";
      var empty = upgrades.length === 0 && downgrades.length === 0;
      var loading = props.loading;
      var error = props.error;
      var disabled = props.disabled;
      return h("section", { className: "dshvc-card", "aria-labelledby": "dshvc-versions-title" },
        h("div", { className: "dshvc-card-head" },
          h("span", { className: "dshvc-step", "aria-hidden": true }, "1"),
          h("h2", { className: "dshvc-card-title", id: "dshvc-versions-title" }, "选择目标版本"),
          h("button", { type: "button", className: "dshvc-btn dshvc-btn-ghost", onClick: props.onReload, disabled: disabled || loading }, loading ? h(React.Fragment, null, h(Spinner), "加载中…") : "刷新列表")
        ),
        h("p", { className: "dshvc-hint" }, "点击选择任意官方版本：比当前版本更高即为升级，更低即为回退。下载安装前会校验 DeepSeek 官方签名和目标版本号。"),
        error ? h(Banner, { tone: "warn" }, error) : null,
        loading && upgrades.length === 0 && downgrades.length === 0
          ? h("p", { className: "dshvc-muted" }, h(Spinner), " 正在获取官方版本列表…")
          : empty
            ? h("p", { className: "dshvc-muted" }, "没有找到其他官方版本。")
            : h("div", null,
                h(VersionGroup, { direction: "upgrade", versions: upgrades, selected: selected, onSelect: props.onSelect, disabled: disabled }),
                h(VersionGroup, { direction: "downgrade", versions: downgrades, selected: selected, onSelect: props.onSelect, disabled: disabled })
              ),
        h("div", { className: "dshvc-actions" },
          h("button", { type: "button", className: "dshvc-btn " + (direction === "upgrade" ? "dshvc-btn-upgrade" : "dshvc-btn-primary"), onClick: props.onApply, disabled: disabled || !selected },
            h(MoveIcon, { direction: direction }),
            props.checking
              ? h(React.Fragment, null, h(Spinner), "正在检查插件兼容性…")
              : props.installing
                ? (direction === "upgrade" ? "正在退出并升级…" : "正在退出并回退…")
                : (selected ? ((direction === "upgrade" ? "升级到 " : "回退到 ") + selected) : "先选择一个版本")
          ),
          selected ? h("span", { className: "dshvc-selected-hint" }, "目标：" + selected + "（" + (direction === "upgrade" ? "升级" : "回退") + "）") : h("span", { className: "dshvc-selected-hint" }, "选中版本后点击左侧按钮")
        ),
        h("p", { className: "dshvc-note" }, "切换前会自动备份 storages、会话日志与 profile 配置到 ~/.dsh/dsh-version-control/backups/。回退到 0.3.x 时会自动把 workspace.json 还原为 v2，并把 0.4 新增的会话事件标记为 ignorable，避免旧版拒绝加载历史会话；升级时由新版本自行升级 workspace 存储。")
      );
    }

    function entryTone(entry) {
      if (entry.action === "installed") return "info";
      if (entry.action === "not-found" || entry.action === "install-failed") return "bad";
      if (entry.action === "skipped" || entry.status === "unknown") return "idle";
      return "ok";
    }

    function entryDetail(entry) {
      if (entry.action === "installed") {
        var moveText = entry.switchType === "upgrade" ? "已升级到" : "已回退到";
        return "不兼容（" + entry.detail + "）→ " + moveText + " " + entry.name + "@" + entry.installedVersion + "（" + (entry.afterStatus || "unknown") + "）";
      }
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
      var entries = report ? (report.entries || []) : [];
      var installedCount = entries.filter(function (entry) { return entry.action === "installed"; }).length;
      return h("section", { className: "dshvc-card", "aria-labelledby": "dshvc-scan-title" },
        h("div", { className: "dshvc-card-head" },
          h("span", { className: "dshvc-step", "aria-hidden": true }, "2"),
          h("h2", { className: "dshvc-card-title", id: "dshvc-scan-title" }, "插件版本适配"),
          h("button", { type: "button", className: "dshvc-btn dshvc-btn-secondary", onClick: props.onScan, disabled: disabled },
            scanning ? h(React.Fragment, null, h(Spinner), "扫描中…") : "扫描并适配插件"
          )
        ),
        h("p", { className: "dshvc-hint" }, "自动识别已安装插件是否兼容当前 DSH 版本：兼容的保持原样；不兼容的会从 npm 自动升级或回退到支持当前版本的最新兼容版本。"),
        !report
          ? h("p", { className: "dshvc-muted" }, "还没有适配报告，点击右上角按钮运行一次扫描。")
          : h("div", { className: "dshvc-report" },
              h("div", { className: "dshvc-report-head" },
                h("span", null, "目标 DSH " + report.targetVersion),
                h("span", null, (installedCount > 0 ? "已切换 " + installedCount + " 个插件" : "没有需要切换的插件") + " · " + fmtTime(report.scannedAt))
              ),
              entries.map(function (entry) {
                var version = entry.action === "installed"
                  ? entry.previousVersion + " → " + entry.installedVersion
                  : (entry.installedVersion || entry.previousVersion || "");
                return h("div", { className: "dshvc-entry", key: entry.name },
                  h("span", { className: "dshvc-entry-icon" }, h(StatusGlyph, { tone: entryTone(entry) })),
                  h("div", { className: "dshvc-entry-main" },
                    h("div", { className: "dshvc-entry-name" }, entry.name + (version ? "  " + version : "")),
                    h("div", { className: "dshvc-entry-detail" }, entryDetail(entry))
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
      var direction = pending && pending.direction === "upgrade" ? "升级" : "回退";
      return h("section", { className: "dshvc-card", "aria-labelledby": "dshvc-status-title" },
        h("div", { className: "dshvc-card-head" },
          h("span", { className: "dshvc-step", "aria-hidden": true }, "3"),
          h("h2", { className: "dshvc-card-title", id: "dshvc-status-title" }, "当前状态")
        ),
        !pending
          ? h("p", { className: "dshvc-hint", style: { marginBottom: 0 } }, "没有进行中的版本任务。上次记录版本：" + (state.lastSeenVersion || "暂无"))
          : h("div", { className: "dshvc-kv" },
              h("div", { className: "dshvc-kv-row" }, h("span", { className: "dshvc-kv-key" }, direction + "任务"), h("span", { className: "dshvc-kv-val" }, (STATUS_TEXT[pending.status] || pending.status || "未知") + (pending.fromVersion && pending.targetVersion ? "（" + pending.fromVersion + " → " + pending.targetVersion + "）" : ""))),
              pending.finishedAt ? h("div", { className: "dshvc-kv-row" }, h("span", { className: "dshvc-kv-key" }, "完成时间"), h("span", { className: "dshvc-kv-val" }, fmtTime(pending.finishedAt))) : null,
              pending.backupDir ? h("div", { className: "dshvc-kv-row" }, h("span", { className: "dshvc-kv-key" }, "备份目录"), h("span", { className: "dshvc-kv-val" }, pending.backupDir)) : null,
              pending.error ? h("div", { className: "dshvc-kv-row" }, h("span", { className: "dshvc-kv-key" }, "错误"), h("span", { className: "dshvc-kv-val" }, pending.error)) : null,
              pending.scanError ? h("div", { className: "dshvc-kv-row" }, h("span", { className: "dshvc-kv-key" }, "扫描错误"), h("span", { className: "dshvc-kv-val" }, pending.scanError)) : null
            )
      );
    }

    function SnapshotPanel(props) {
      var snapshots = props.snapshots || [];
      var disabled = props.disabled;
      return h("section", { className: "dshvc-card", "aria-labelledby": "dshvc-snapshot-title" },
        h("div", { className: "dshvc-card-head" },
          h("span", { className: "dshvc-step", "aria-hidden": true }, "4"),
          h("h2", { className: "dshvc-card-title", id: "dshvc-snapshot-title" }, "回滚快照（可选）")
        ),
        h("label", { className: "dshvc-snap-option" },
          h("input", {
            type: "checkbox",
            checked: Boolean(props.enabled),
            disabled: disabled,
            onChange: function (event) { props.onToggle(Boolean(event.target.checked)); }
          }),
          h("span", null, "每次升级 / 回退前自动创建一个回滚快照（默认关闭）")
        ),
        h("p", { className: "dshvc-hint" }, "开启后，每次切换前会把 ~/.dsh/storages 与 profile 配置文件复制到 ~/.dsh/dsh-version-control/snapshots/<快照 ID>/。不包含会话日志、已装插件和 DSH 应用本体。可随时在下面点「恢复」；恢复前会自动备份当前状态，恢复后需完整退出并重新打开 DSH。"),
        snapshots.length === 0
          ? h("p", { className: "dshvc-muted", style: { marginBottom: 0 } }, "还没有回滚快照。")
          : h("div", { className: "dshvc-snapshots" },
              snapshots.map(function (snapshot) {
                return h("div", { className: "dshvc-snapshot", key: snapshot.id },
                  h("div", { className: "dshvc-snapshot-main" },
                    h("div", { className: "dshvc-snapshot-id" }, snapshot.id),
                    h("div", { className: "dshvc-snapshot-meta" }, (snapshot.fromVersion || "?") + " → " + (snapshot.targetVersion || "?") + " · " + fmtTime(snapshot.createdAt) + (snapshot.direction === "upgrade" ? " · 升级前" : snapshot.direction === "downgrade" ? " · 回退前" : ""))
                  ),
                  h("button", { type: "button", className: "dshvc-btn dshvc-btn-secondary", disabled: disabled, onClick: function () { props.onRestore(snapshot); } }, "恢复")
                );
              })
            )
      );
    }

    function RestoreSnapshotDialog(props) {
      var snapshot = props.snapshot;
      return h("div", { className: "dshvc-overlay", role: "presentation" },
        h("div", { className: "dshvc-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "dshvc-restore-title" },
          h("h2", { id: "dshvc-restore-title" }, "确认恢复这个回滚快照？"),
          h("p", null, "快照：" + snapshot.id + "（" + (snapshot.fromVersion || "?") + " → " + (snapshot.targetVersion || "?") + "）"),
          h("ul", null,
            h("li", null, "先把当前 storages 与 profile 配置文件备份到 backups/ 目录"),
            h("li", null, "用快照覆盖 ~/.dsh/storages 与 profile 配置文件"),
            h("li", null, "会话日志、已装插件和 DSH 应用本体不会被修改"),
            h("li", null, "恢复完成后需要完整退出并重新打开 DSH 才会生效")
          ),
          h("div", { className: "dshvc-dialog-actions" },
            h("button", { type: "button", className: "dshvc-btn dshvc-btn-secondary", onClick: props.onCancel, disabled: props.busy }, "取消"),
            h("button", { type: "button", className: "dshvc-btn dshvc-btn-primary", onClick: props.onConfirm, disabled: props.busy }, "确认恢复快照")
          )
        )
      );
    }

    function ConfirmDialog(props) {
      var upgrade = props.direction === "upgrade";
      var preflight = props.preflight;
      var incompatible = (preflight && preflight.incompatible) || [];
      var hasIncompatible = incompatible.length > 0;
      var items = upgrade
        ? [
            "备份 storages、会话日志与 profile 配置到 ~/.dsh/dsh-version-control/backups/",
            "下载并校验 DeepSeek 官方安装包（签名 + 版本号）",
            "静默安装 " + props.version + " 并重新打开 DSH",
            "新版本首次启动时自行升级 workspace 存储",
            "重新打开后自动扫描其他插件，并把不兼容插件升级或回退到兼容版本",
          ]
        : [
            "备份 storages、会话日志与 profile 配置到 ~/.dsh/dsh-version-control/backups/",
            "把 workspace.json 从 v3 还原为 v2，保留历史会话索引",
            "把 0.4 新增的会话事件标记为 ignorable，让 0.3 能加载历史会话",
            "下载并校验 DeepSeek 官方安装包（签名 + 版本号）",
            "静默安装 " + props.version + " 并重新打开 DSH",
            "重新打开后自动扫描其他插件，并把不兼容插件升级或回退到兼容版本",
          ];
      return h("div", { className: "dshvc-overlay", role: "presentation" },
        h("div", { className: "dshvc-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "dshvc-confirm-title" },
          h("h2", { id: "dshvc-confirm-title" }, (upgrade ? "确认升级到 " : "确认回退到 ") + props.version + "？"),
          h("p", null, "此操作会退出并重启 DSH，请先保存手头正在处理的内容。"),
          preflight
            ? (hasIncompatible
                ? h("div", { className: "dshvc-warn-box", role: "alert" },
                    h("div", { className: "title" }, (upgrade ? "升级前检查：" : "回退前检查：") + incompatible.length + " 个已安装插件不支持目标版本 " + props.version),
                    h("ul", null, incompatible.map(function (item) {
                      return h("li", { key: item.name }, h("strong", null, item.name + "@" + (item.installedVersion || "?")), "：" + item.detail);
                    })),
                    h("div", { className: "note" }, (upgrade ? "升级后" : "回退后") + "这些插件可能被 DSH 停用。重启后插件会自动尝试把它们升级或回退到兼容版本；若没有可用兼容版本，它们会保持停用并在「插件版本适配」中提示。")
                  )
                : h("div", { className: "dshvc-ok-box" }, (upgrade ? "升级前检查通过" : "回退前检查通过") + "：已检查 " + preflight.checked + " 个第三方插件，没有发现明确不支持目标版本的插件" + (preflight.unknown > 0 ? "（" + preflight.unknown + " 个未声明兼容信息，保持原样）" : "") + "。"))
            : null,
          h("ul", null, items.map(function (item) { return h("li", { key: item }, item); })),
          h("div", { className: "dshvc-dialog-actions" },
            h("button", { type: "button", className: "dshvc-btn dshvc-btn-secondary", onClick: props.onCancel, disabled: props.busy }, "取消"),
            h("button", { type: "button", className: "dshvc-btn " + (upgrade ? "dshvc-btn-upgrade" : "dshvc-btn-danger"), onClick: props.onConfirm, disabled: props.busy },
              h(MoveIcon, { direction: upgrade ? "upgrade" : "downgrade" }),
              hasIncompatible
                ? (upgrade ? "仍然升级并重启" : "仍然回退并重启")
                : (upgrade ? "确认升级并重启" : "确认回退并重启")
            )
          )
        )
      );
    }

    function VersionControlPage() {
      var stateHook = useState(null);
      var data = stateHook[0];
      var setData = stateHook[1];
      var versionsHook = useState({ upgrades: [], downgrades: [] });
      var versionLists = versionsHook[0];
      var setVersionLists = versionsHook[1];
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
      var restoreTargetHook = useState(null);
      var restoreTarget = restoreTargetHook[0];
      var setRestoreTarget = restoreTargetHook[1];
      var preflightHook = useState(null);
      var preflight = preflightHook[0];
      var setPreflight = preflightHook[1];
      var reportHook = useState(null);
      var scanReport = reportHook[0];
      var setScanReport = reportHook[1];

      var refresh = useCallback(async function () {
        try {
          var state = await api("/dsh-version/state");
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
          var result = await api("/dsh-version/versions");
          var next = { upgrades: result.upgrades || [], downgrades: result.downgrades || [] };
          setVersionLists(next);
          if (selected && next.upgrades.indexOf(selected) === -1 && next.downgrades.indexOf(selected) === -1) setSelected("");
        } catch (fetchError) {
          setVersionsError("获取版本列表失败：" + (fetchError && fetchError.message ? fetchError.message : fetchError));
        } finally {
          setLoadingVersions(false);
        }
      }, [selected]);

      useEffect(function () {
        refresh();
        loadVersions();
      }, []);

      useEffect(function () {
        function onFocus() { refresh(); }
        window.addEventListener("focus", onFocus);
        return function () { window.removeEventListener("focus", onFocus); };
      }, [refresh]);

      var supported = !data || data.supported !== false;
      var purgeApplied = Boolean(data && data.purgeApplied === true);
      var installing = busy === "installing";
      var busyAny = busy !== "";
      var pending = data && data.pending ? data.pending : null;
      var report = scanReport || (data && data.report) || null;
      var upgrades = versionLists.upgrades || [];
      var downgrades = versionLists.downgrades || [];
      var selectedDirection = upgrades.indexOf(selected) !== -1 ? "upgrade" : "downgrade";
      var directionText = selectedDirection === "upgrade" ? "升级" : "回退";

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
          var result = await api("/dsh-version/scan", { method: "POST", body: "{}" });
          setScanReport(result.report);
          var changed = (result.report.entries || []).filter(function (entry) { return entry.action === "installed"; });
          setNotice(changed.length > 0 ? "扫描完成：已切换 " + changed.length + " 个不兼容插件，请完整重启 DSH 以加载新版本。" : "扫描完成：没有发现需要切换的插件。");
          refresh();
        } catch (scanError) {
          setError("插件适配失败：" + (scanError && scanError.message ? scanError.message : scanError));
        } finally {
          setBusy("");
        }
      };

      var toggleSnapshots = async function (enabled) {
        setBusy("snapshot-option");
        setError("");
        setNotice("");
        try {
          var result = await api("/dsh-version/snapshot-option", { method: "POST", body: JSON.stringify({ enabled: enabled }) });
          setData(function (previous) { return previous ? Object.assign({}, previous, { snapshotBeforeSwitch: result.snapshotBeforeSwitch }) : previous; });
          setNotice(result.snapshotBeforeSwitch ? "已开启切换前回滚快照：下次升级 / 回退前会自动创建快照。" : "已关闭切换前回滚快照。");
        } catch (optionError) {
          setError("设置回滚快照选项失败：" + (optionError && optionError.message ? optionError.message : optionError));
        } finally {
          setBusy("");
        }
      };

      var confirmRestoreSnapshot = async function () {
        var target = restoreTarget;
        if (!target) return;
        setRestoreTarget(null);
        setBusy("restore");
        setError("");
        setNotice("");
        try {
          var result = await api("/dsh-version/snapshot-restore", { method: "POST", body: JSON.stringify({ id: target.id }) });
          setNotice("已恢复回滚快照 " + result.id + "（当前状态已先备份到 " + result.safetyBackupDir + "）。请完整退出并重新打开 DSH 使数据生效。");
          refresh();
        } catch (restoreError) {
          setError("恢复快照失败：" + (restoreError && restoreError.message ? restoreError.message : restoreError));
        } finally {
          setBusy("");
        }
      };

      var askApply = async function () {
        if (!selected || busyAny || !supported) return;
        if (purgeApplied) {
          setError("检测到 dsh-purge 已应用（app.asar 已解包为 resources/app）。请先在 Purge 面板恢复原版，或执行 /purge revert，重启 DSH 后再升级或回退。");
          return;
        }
        setBusy("preflight");
        setError("");
        setPreflight(null);
        try {
          var result = await api("/dsh-version/preflight", { method: "POST", body: JSON.stringify({ version: selected }) });
          setPreflight(result);
          setConfirming(true);
        } catch (preflightError) {
          setError("升级前插件兼容性检查失败：" + (preflightError && preflightError.message ? preflightError.message : preflightError));
        } finally {
          setBusy("");
        }
      };

      var confirmApply = async function () {
        var target = selected;
        var direction = upgrades.indexOf(target) !== -1 ? "upgrade" : "downgrade";
        setConfirming(false);
        setBusy("downgrade");
        setError("");
        setNotice("正在下载并校验官方安装包，请稍候…");
        try {
          var result = await api("/dsh-version/apply", { method: "POST", body: JSON.stringify({ version: target }) });
          var text = direction === "upgrade" ? "升级" : "回退";
          var extra = result.migratedSessions > 0 ? "，已兼容处理 " + result.migratedSessions + " 个会话日志" : "";
          if (result.snapshotId) extra += "，已创建回滚快照 " + result.snapshotId;
          setBusy("installing");
          setNotice("已开始从 " + result.fromVersion + " " + text + "到 " + result.targetVersion + extra + "。DSH 将在约 3 秒后退出并安装，完成后自动重新打开。");
        } catch (downgradeError) {
          setBusy("");
          setNotice("");
          setError(directionText + "失败：" + (downgradeError && downgradeError.message ? downgradeError.message : downgradeError));
        }
      };

      var current = data && data.currentVersion ? data.currentVersion : "…";

      return h("div", { className: "dshvc-root" },
        h("style", null, CSS),
        h("div", { className: "dshvc-window" },
          h("div", { className: "dshvc-bar" },
            h("div", { className: "dshvc-logo", "aria-hidden": true }, h(VersionControlIcon, { size: 21 })),
            h("div", { className: "dshvc-titles" },
              h("h1", { className: "dshvc-title" }, "DSH 版本控制"),
              h("p", { className: "dshvc-sub" }, "鼠标点选升级或回退 · 自动保护历史会话 · 自动适配插件版本")
            ),
            h("span", { className: "dshvc-pill" }, current === "…" ? "读取版本中…" : "当前 " + current),
            h("button", { type: "button", className: "dshvc-btn dshvc-btn-ghost", onClick: onReload, disabled: busyAny, title: "刷新状态和版本列表" }, "刷新")
          ),
          h("div", { className: "dshvc-body" },
            data === null ? h(Banner, { tone: "info" }, h(Spinner), " 正在加载…") : null,
            purgeApplied ? h(Banner, { tone: "warn" }, "检测到 dsh-purge 解包布局仍在（app.asar 已移走，DSH 正从 resources/app 运行）。当前可正常查看版本与检查插件；升级/回退前请先完整退出 DSH，用官方安装包重装当前版本，或把最新的 app.asar.purge-*.bak 改名回 app.asar，重开 DSH 后再试。注意：Purge 面板的还原/完全停用与 /purge revert 只还原宿主补丁，不会恢复 app.asar。") : null,
            !supported ? h(Banner, { tone: "warn" }, "当前环境不受支持，只能查看状态，不能执行版本切换。" + (data && data.unsupportedReason ? "（" + data.unsupportedReason + "）" : "（仅支持 Windows x64 与 macOS Apple Silicon 桌面版）")) : null,
            error ? h(Banner, { tone: "bad" }, error) : null,
            notice ? h(Banner, { tone: installing ? "info" : "ok" }, notice) : null,
            h(VersionPicker, {
              upgrades: upgrades,
              downgrades: downgrades,
              loading: loadingVersions,
              error: versionsError,
              selected: selected,
              disabled: busyAny || !supported,
              installing: installing,
              checking: busy === "preflight",
              onReload: onReload,
              onSelect: function (version) { setSelected(version); setError(""); },
              onApply: askApply
            }),
            h(ScanPanel, {
              report: report,
              scanning: busy === "scan",
              disabled: busyAny || !supported,
              onScan: runScan
            }),
            h(StatusPanel, { pending: pending, state: data && data.state ? data.state : {} }),
            h(SnapshotPanel, {
              snapshots: data && data.snapshots ? data.snapshots : [],
              enabled: Boolean(data && data.snapshotBeforeSwitch === true),
              disabled: busyAny || !supported,
              onToggle: toggleSnapshots,
              onRestore: function (snapshot) { setRestoreTarget(snapshot); }
            }),
            h("p", { className: "dshvc-muted", style: { margin: 0 } }, "也可以在对话框中输入 /downgrade（或 /upgrade）或用 Agent 调用 dsh_version_control 工具。安装包来源：download.deepseek.com；支持 Windows x64 与 macOS Apple Silicon (arm64) 桌面版。")
          )
        ),
        confirming ? h(ConfirmDialog, { version: selected, direction: selectedDirection, preflight: preflight, onCancel: function () { setConfirming(false); setPreflight(null); }, onConfirm: confirmApply, busy: installing }) : null,
        restoreTarget ? h(RestoreSnapshotDialog, { snapshot: restoreTarget, onCancel: function () { setRestoreTarget(null); }, onConfirm: confirmRestoreSnapshot, busy: busy === "restore" }) : null
      );
    }

    function apply(ctx) {
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register(
          { name: "sidebar.panellist", id: "dsh-version-control", order: 35, label: "版本控制" },
          VersionControlIcon
        );
      });
      ctx.slots.inject("main", function () {
        return ctx.slots.register(
          { name: "main", key: "dsh-version-control" },
          VersionControlPage
        );
      });
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    return module.exports;
  }
});
