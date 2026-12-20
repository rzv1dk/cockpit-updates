"use strict";

const VERSION = "0.16.8";
const VERSION_LABEL = VERSION;
function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") el.className = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "value") el.value = v;
        else if (k === "checked" || k === "disabled") el[k] = !!v;
        else if (k === "style") el.style.cssText = v;  // CSSOM, which Cockpit's security policy allows; a style attribute is blocked
        else el.setAttribute(k, v === true ? "" : v);
    }
    for (const child of children.flat(Infinity)) {
        if (child === null || child === undefined || child === false) continue;
        el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
}
const ICONS = {
    logo: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M8 10l3 3 5-6"/>',
    overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    updates: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    apps: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 14v7M14 17.5h7"/>',
    release: '<path d="M12 20V8M6 14l6-6 6 6M5 4h14"/>',
    schedule: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    tasks: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 14l2 2 4-4"/>',
    firewall: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M4 10h16M4 15h16M9 6v4M15 10v5M9 15v5"/>',
    webhooks: '<path d="M9 7a3 3 0 1 1 4.5 2.6L16 14"/><path d="M6.5 11.5A3 3 0 1 0 9 16h6"/><path d="M16 14a3 3 0 1 1-1 4"/>',
    logs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    plugins: '<path d="M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
};
function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", "ic");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name]; // constant strings only
    return s;
}
const iconBtn = (name, label, action) =>
    h("button", { class: "btn iconbtn", type: "button", title: label, "aria-label": label, onclick: action }, icon(name));
/* An invisible stand-in the size of a button, keeping a column of buttons lined up. */
const slot = label => h("span", { class: "btn slot", "aria-hidden": "true" }, label);
const button = (label, action, opts = {}) => h("button", {
    class: `btn ${opts.kind || ""}`, type: "button", onclick: action, disabled: opts.disabled,
}, label);
const badge = (label, kind = "") => h("span", { class: `badge ${kind}` }, label);
const panel = (title, ...content) => h("div", { class: "panel" }, h("div", { class: "panel-title" }, title), h("div", { class: "panel-body" }, ...content));
const banner = (kind, ...content) => h("div", { class: `banner ${kind}` }, h("div", { class: "txt" }, ...content));
const state = {
    page: "overview", admin: null, data: null, error: "", busy: false,
    packages: null, packagesError: "", packagesBusy: false, packagesChecked: 0, packagesMarker: "",
    releaseAvailable: null, releaseError: "", releaseBusy: false, releaseChecked: 0,
    plugins: null, pluginsError: "", pluginsBusy: false, pluginLatest: {}, pluginsChecked: false,
    installRun: null, // { title, output, running, ok }
    cockpitPages: null, cockpitPagesError: "", pageRemoving: "",
    otherRepos: null, otherLatest: {}, otherDraft: "", otherStatus: "",
    extractBusy: false, extractDownloading: false, extractResult: null, extractError: "",
    feed: null, feedError: "", feedBusy: false, feedSource: "all", feedLevel: "warning", feedHours: 24, feedSearch: "", feedOpen: "", feedShown: 200,
    tasks: null, tasksError: "", tasksBusy: false,
};
function formatBytes(n) {
    if (!Number.isFinite(n) || n < 0) return "unknown size";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
    return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}
let poll = null;

function toast(message, bad = false) {
    let box = document.querySelector(".toasts");
    if (!box) { box = h("div", { class: "toasts" }); document.body.append(box) }
    const t = h("div", { class: `toast ${bad ? "bad" : ""}`, role: "status" }, message);
    box.append(t); setTimeout(() => t.remove(), bad ? 10000 : 4000);
}
function modal(title, content, label, action) {
    const err = h("div", { class: "err", role: "alert" });
    const submit = action ? button(label, save, { kind: "primary" }) : null;
    const overlay = h("div", { class: "overlay" },
        h("div", { class: "modal", role: "dialog", "aria-label": title },
            h("div", { class: "modal-head" }, title),
            h("div", { class: "modal-body" }, content),
            h("div", { class: "modal-foot" }, err, button(action ? "Cancel" : "Close", () => overlay.remove()), submit)));
    async function save() {
        err.textContent = ""; submit.disabled = true;
        try { await action(); overlay.remove() }
        catch (e) { err.textContent = e.message }
        finally { submit.disabled = false }
    }
    document.body.append(overlay);
}
async function refresh() {
    clearTimeout(poll);
    if (state.admin !== true) { render(); return }
    try {
        state.data = await SYS.status(); state.error = "";
        if (state.data.running && !state.installRun && state.data.version === VERSION) void followJob(jobTitle(state.data.running), null, state.data.running);
        if (state.page === "settings" && !state.notify && !state.notifyBusy) void loadNotify();
        const marker = (state.data.history || []).find(r => ["update", "upgrade", "scheduled", "preflight", "release"].includes(r.action));
        const signature = marker ? `${marker.id}:${marker.status}` : "";
        if (!state.data.running && state.data.version === VERSION) {
            if (!state.packagesBusy && (!state.packagesChecked || signature !== state.packagesMarker || Date.now() - state.packagesChecked > 300000)) {
                state.packagesMarker = signature;
                checkPackages();
            }
            if (!state.releaseBusy && (!state.releaseChecked || Date.now() - state.releaseChecked > 6 * 60 * 60 * 1000)) checkRelease();
        }
    } catch (e) { state.error = e.message }
    render();
    poll = setTimeout(() => { if (document.hidden) { poll = setTimeout(refresh, 15000) } else refresh() }, state.data?.running ? 4000 : 20000);
}
async function checkPackages() {
    if (state.packagesBusy || state.data?.running || state.data?.version !== VERSION) return;
    state.packagesBusy = true; state.packagesError = ""; render();
    try { state.packages = await SYS.updates() }
    catch (e) { state.packages = null; state.packagesError = e.message }
    finally { state.packagesChecked = Date.now(); state.packagesBusy = false; render() }
}
async function checkRelease() {
    if (state.releaseBusy || state.data?.running || state.data?.version !== VERSION) return;
    state.releaseBusy = true; state.releaseError = ""; render();
    try { state.releaseAvailable = await SYS.releaseAvailability() }
    catch (e) { state.releaseAvailable = null; state.releaseError = e.message }
    finally { state.releaseChecked = Date.now(); state.releaseBusy = false; render() }
}
function confirmStart(kind) {
    const update = kind === "update";
    const message = update
        ? "Refresh package indexes with apt-get update? This downloads repository metadata but does not install package upgrades."
        : "Install available package updates with apt-get upgrade? New dependencies may be installed, package removals are blocked, and existing configuration files are kept where possible. Package scripts can restart services. This action does not itself request a reboot.";
    modal(update ? "Refresh package lists" : "Install package updates", h("p", {}, message), update ? "Refresh" : "Install updates",
        () => startJob(kind));
}
function preflightStart() {
    modal("Release upgrade preflight", [
        h("p", {}, "Check package and dpkg state, root free space, held packages and the next release offered by Ubuntu. This does not perform the release upgrade."),
        h("p", {}, "The check refreshes APT package indexes, contacts Ubuntu and can take several minutes. It cannot verify your backup."),
    ], "Run preflight", () => startJob("preflight"));
}
function releaseStart(data) {
    const target = data.preflight.target;
    const form = { backup: false, consequences: false, typed: "" };
    const content = [
        banner("warn", h("b", {}, `Upgrade to Ubuntu ${target}. `),
            "This one-click upgrade uses Ubuntu’s noninteractive frontend. It automatically accepts prompts, can remove packages, disable third-party repositories, interrupt services and may reboot. It cannot be rolled back automatically."),
        h("p", {}, "Take and verify a restorable backup or Proxmox snapshot first. The preflight cannot verify that backup. Keep console access available."),
        h("label", { class: "check" }, h("input", { type: "checkbox", onchange: e => { form.backup = e.target.checked } }), "I have verified a restorable backup or snapshot."),
        h("label", { class: "check" }, h("input", { type: "checkbox", onchange: e => { form.consequences = e.target.checked } }), "I understand packages may be removed and the system may reboot."),
        h("p", {}, `Type ${target} to confirm:`),
        h("input", { type: "text", autocomplete: "off", oninput: e => { form.typed = e.target.value } }),
    ];
    modal("Confirm Ubuntu release upgrade", content, "Start release upgrade", async () => {
        if (!form.backup || !form.consequences || form.typed !== target) throw new Error("Confirm both warnings and type the target release exactly.");
        const before = jobIds(await SYS.status());
        await SYS.start("release", target);
        toast("Release upgrade started. Keep console access available.");
        void followJob(`Release upgrade to Ubuntu ${target}`, before);
    });
}
function showLog(entry) {
    const output = h("pre", { class: "cmd", "aria-label": "Operation log" }, "Loading…");
    async function update() {
        try { output.textContent = await SYS.log(entry.id) }
        catch (e) { output.textContent = e.message }
    }
    modal(`Log — ${entry.action}`, [h("p", { class: "help" }, "Showing the last 128 KiB; the complete log remains on disk."), button("Refresh log", update), output], null, null);
    update();
}
async function generateExtract() {
    if (state.extractBusy || state.extractDownloading) return;
    state.extractBusy = true; state.extractError = ""; render();
    try {
        state.extractResult = await SYS.extract(true);
        await downloadExtract();
    } catch (e) {
        state.extractError = `Could not generate the archive: ${e.message}`;
    } finally {
        state.extractBusy = false; render();
    }
}
async function downloadExtract() {
    const result = state.extractResult;
    if (!result || state.extractDownloading) return;
    state.extractDownloading = true; state.extractError = ""; render();
    try {
        const url = await SYS.downloadUrl(result);
        state.extractResult = { ...result, url };
        const link = h("a", { href: url, download: result.name, hidden: true });
        document.body.append(link);
        link.click();
        link.remove();
        toast("Archive saved on the server. Browser download requested.");
    } catch (e) {
        state.extractError = `Archive saved on the server. Browser download failed: ${e.message}`;
    } finally {
        state.extractDownloading = false; render();
    }
}
function scheduleEnable() {
    const time = h("input", { type: "time", value: state.data?.schedule?.time || "02:30" });
    const duplicate = state.data?.legacyPatchTimer === "active" || state.data?.aptDailyTimer === "active";
    modal("Configure daily package updates", [
        h("label", {}, "Time (server local time) ", time),
        h("p", {}, "Runs apt-get update and apt-get upgrade daily."),
        duplicate ? banner("warn", `Another automatic patch timer is active. Schedules may overlap${state.data?.legacyPatchTimer === "active" ? `, and ${state.data.otherPatcherName || "the other patch job"} may reboot this server` : ""}. This plugin does not disable it.`) : null,
        state.data?.cron !== "active" ? banner("warn", "Cron is not running, so this schedule will not run until cron is started separately.") : null,
    ], "Save schedule", async () => { await SYS.schedule("enable", time.value); toast("Daily schedule saved."); await refresh() });
}
/* Restart when needed: a daily window in which the server restarts, only if updates need it. */
/* Ubuntu's own automatic security updates (unattended-upgrades), separate from this plugin's daily schedule. */
function securityUpdatesPanel(d) {
    const s = d.securityUpdates || { installed: false, enabled: false };
    const save = async on => {
        state.busy = true; render();
        try {
            await SYS.securityUpdates(on ? "enable" : "disable");
            toast(on ? "Automatic security updates turned on." : "Automatic security updates turned off.");
            await refresh();
        } catch (e) { toast(e.message, true) }
        finally { state.busy = false; render() }
    };
    return panel("Automatic security updates",
        h("p", {}, s.enabled ? badge("On", "ok") : badge("Off", "warn"),
            s.enabled && s.lastRun ? h("span", { class: "sub" }, " Last ran ", whenText(s.lastRun)) : null,
            !s.installed ? h("span", { class: "sub" }, " unattended-upgrades isn't installed; turning this on installs it.") : null),
        h("p", { class: "help" }, "Ubuntu's unattended-upgrades installs security updates by itself every day, separately from the schedule above, so urgent fixes don't wait for it. ",
            s.reboot ? `Its own setting restarts the server when needed${s.rebootTime ? ` at ${s.rebootTime}` : ""}.` : "It never restarts the server; the restart window below does that.",
            ` Settings are written to ${s.file || "/etc/apt/apt.conf.d/20auto-upgrades"}.`),
        h("div", { class: "row mt" },
            s.enabled ? button("Turn off", () => void save(false), { disabled: state.busy || d.version !== VERSION })
                : button("Turn on", () => void save(true), { kind: "primary", disabled: state.busy || d.version !== VERSION || !["debian", "ubuntu"].includes(d.os.id) })));
}
function restartPanel(d) {
    const w = d.restartWindow || { enabled: false, time: "" };
    const time = h("input", { type: "time", value: w.time || "04:00", "aria-label": "Restart time" });
    const save = async on => {
        state.busy = true; render();
        try {
            await SYS.restartWindow(on ? "enable" : "disable", time.value);
            toast(on ? `The server restarts at ${time.value} when updates need it.` : "Restart window turned off.");
            await refresh();
        } catch (e) { toast(e.message, true) }
        finally { state.busy = false; render() }
    };
    return panel("Restart when needed",
        h("p", {}, w.enabled ? badge(`Daily at ${w.time}`, "ok") : badge("Off"), d.rebootRequired ? [" ", badge("A restart is needed now", "warn")] : null),
        h("p", { class: "help" }, "Some updates (the kernel, the C library) only take effect after a restart. In this window, the server restarts only if updates need it and no package operation is running; otherwise nothing happens. Each restart is recorded in Logs."),
        h("div", { class: "row mt" }, h("label", {}, "Time (server local time) ", time),
            button(w.enabled ? "Change" : "Turn on", () => void save(true), { kind: "primary", disabled: state.busy || d.version !== VERSION }),
            w.enabled ? button("Turn off", () => void save(false), { disabled: state.busy }) : null));
}
function scheduleDisable() {
    modal("Disable the update schedule", h("p", {}, "Disable only this plugin's update schedule? Shared cron and other update timers are unchanged."),
        "Disable schedule", async () => { await SYS.schedule("disable"); toast("Daily schedule disabled."); await refresh() });
}
function title(name, description) {
    return h("div", { class: "page-head" }, h("div", {}, h("h1", {}, name), h("p", {}, description)));
}
function warnings(d) {
    return [
        d && d.version !== VERSION ? banner("bad", `The privileged helper (${d.version || "unknown"}) and web interface (${VERSION}) do not match. Updating operations are disabled until the versions match: update Settings in Plugins.`) : null,
        d?.legacyPatchTimer === "active" ? banner("warn", `${d.otherPatcherName || "Another patch job"} is active. It is separate from this plugin and may reboot this server. Enabling another schedule can duplicate updates.`) : null,
        d?.rebootRequired ? banner("warn", "A package has requested a restart. ", d.restartWindow?.enabled
            ? `The server restarts in the restart window, at ${d.restartWindow.time}.` : "Restart the server, or turn on Restart when needed in Automatic Updates.") : null,
        d?.running && !state.installRun ? banner("info", `Running: ${jobTitle(d.running)}.`) : null,
        d?.history?.some(r => r.status === "interrupted") ? banner("bad", "A previous operation was interrupted. Inspect its log and package state before retrying.") : null,
    ];
}
function packageSummary(detail = false) {
    const p = state.packages;
    const summary = state.packagesBusy ? "Checking installed and cached package data…"
        : state.packagesError ? `Unable to check: ${state.packagesError}`
        : !p ? "Package update status has not been checked."
        : p.upgraded || p.new ? `${p.upgraded} package update${p.upgraded === 1 ? "" : "s"} ready; ${p.new} new dependenc${p.new === 1 ? "y" : "ies"}.`
        : p.held ? "No package upgrades are currently installable." : "No package upgrades are currently due.";
    return panel("Available package updates", h("p", {}, summary),
        p?.security ? banner("bad", h("b", {}, `${p.security} security update${p.security === 1 ? "" : "s"}. `), "These fix known vulnerabilities; install them soon.") : null,
        p && p.held ? banner("warn", `${p.held} package${p.held === 1 ? "" : "s"} not upgraded; these may be held back or phased. Review the full APT preview.`) : null,
        p && !p.complete ? banner("warn", "The package list may be incomplete. Use the full preview log before upgrading.") : null,
        p?.checkedAt ? h("p", { class: "sub" }, `Checked ${new Date(p.checkedAt).toLocaleString()}.`) : null,
        h("p", { class: "help" }, "Based on a read-only APT simulation and the currently cached package indexes. Refresh package lists to check newer repository metadata."),
        detail && p?.packages?.length ? h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, h("th", {}, "Package"), h("th", {}, "Installed"), h("th", {}, "Candidate"), h("th", {}, "Action"))),
            h("tbody", {}, [...p.packages].sort((a, b) => Number(!!b.security) - Number(!!a.security)).slice(0, 500).map(pkg => h("tr", {},
                h("td", { class: "mono" }, pkg.name, pkg.security ? [" ", badge("Security", "bad")] : null), h("td", {}, pkg.installed || "—"),
                h("td", {}, pkg.candidate), h("td", {}, pkg.action))))) : null,
         detail && p?.packages?.length > 500 ? h("p", { class: "help" }, "Showing the first 500 packages; use the full APT preview for the remainder.") : null,
         button(state.packagesBusy ? "Checking…" : "Check cached package list", checkPackages,
             { kind: "primary", disabled: state.packagesBusy || !!state.data?.running || state.data?.version !== VERSION }));
}
function releaseSummary() {
    const r = state.releaseAvailable;
    const text = state.releaseBusy ? "Checking the official release source…"
        : state.releaseError ? `Release check failed: ${state.releaseError}`
        : !r ? "Release availability has not been checked."
        : r.state === "available" ? `Release ${r.version}${r.codename ? ` (${r.codename})` : ""} is available. ${r.message}`
        : r.message;
    return panel("Distribution release", h("p", {}, text),
        state.releaseChecked ? h("p", { class: "sub" }, `Checked ${new Date(state.releaseChecked).toLocaleString()}.`) : null,
        h("p", { class: "help" }, "Release availability is not an upgrade preflight. Ubuntu reports the next release offered by its current policy. Debian reports the official stable version for guidance only."),
        button(state.releaseBusy ? "Checking…" : "Check release availability", checkRelease,
             { kind: "primary", disabled: state.releaseBusy || !!state.data?.running || state.data?.version !== VERSION }));
}
function extractPanel(d) {
    const disabled = state.extractBusy || state.extractDownloading || state.busy || d.version !== VERSION;
    return panel("System build extract",
        h("p", {}, "Create one archive with the system summary and detailed configuration. It saves a copy in ~/system-extracts/ on the server and automatically starts a browser download."),
        h("p", { class: "help" }, "Includes installed packages, resources, filesystems, network settings, services, timers and a folder listing. Use Saved extracts to download earlier archives."),
        state.extractError ? banner("bad", state.extractError) : null,
        state.extractResult ? h("p", { class: "sub mono" }, state.extractResult.path,
            ` · ${formatBytes(state.extractResult.size)}`) : null,
        h("div", { class: "row" },
            button(state.extractDownloading ? "Preparing download…" : state.extractBusy ? "Generating…" : "Generate and download system extract",
                generateExtract, { kind: "primary", disabled }),
            button("Saved extracts", showSavedExtracts, { kind: "primary", disabled }),
            state.extractResult && !state.extractBusy && !state.extractDownloading
                ? state.extractResult.url
                    ? h("a", { class: "btn primary", href: state.extractResult.url, download: state.extractResult.name }, "Download again")
                    : button("Download again", downloadExtract, { kind: "primary" }) : null));
}
function showSavedExtracts() {
    const content = h("div", {}, h("p", { role: "status" }, "Loading saved extracts…"));
    modal("Saved system extracts", content);
    SYS.listExtracts().then(async files => {
        if (!files.length) {
            content.replaceChildren(h("p", {}, "No saved extracts."));
            return;
        }
        const rows = await Promise.all(files.map(async file => h("tr", {},
            h("td", { class: "mono extract-filename" }, file.name),
            h("td", { class: "extract-size" }, formatBytes(file.size)),
            h("td", { class: "act" }, h("a", { class: "btn primary", href: await SYS.downloadUrl(file),
                download: file.name, "aria-label": `Download ${file.name}` }, "Download")))));
        content.replaceChildren(h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Archive"), h("th", { scope: "col" }, "Size"),
                h("th", { scope: "col", class: "extract-action" }, "Download"))),
            h("tbody", {}, rows)));
    }).catch(e => { content.textContent = e.message });
}

function updateScheduleSummary(d) {
    const time = value => value && value !== "n/a" ? value : "—";
    return panel("Update schedules",
        h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, ["Schedule", "State", "Next run", "Last run", "Result", "Reboot policy"]
                .map(label => h("th", {}, label)))),
            h("tbody", {}, (d.updateSchedules || []).map(row => h("tr", {},
                h("td", {}, row.name), h("td", {}, row.state || "Unknown"), h("td", {}, time(row.next)),
                h("td", {}, time(row.last)), h("td", {}, time(row.result)), h("td", {}, row.reboot))))));
}
const ACTION_NAMES = { update: "Refresh package lists", upgrade: "Install updates", preview: "Preview updates", scheduled: "Scheduled updates",
    preflight: "Release preflight", release: "Release upgrade", restart: "Restart to finish updates", "restart-window": "Restart window changed",
    "app-install": "Install app", "app-update": "Update app", "app-remove": "Remove app", "package-update": "Update Cockpit plugin" };
function overview(d) {
    const p = state.packages, r = state.releaseAvailable, n = state.notify;
    if (!n && !state.notifyBusy && !state.notifyError) { state.notifyBusy = true; void loadNotify().finally(() => { state.notifyBusy = false }) }
    const go = page => () => cockpit.location.go([page]);
    const recent = (d.history || []).slice(0, 6);
    const pkgValue = state.packagesBusy ? "…" : !p ? "?" : String(p.upgraded || 0);
    return [title("Overview", "Patching and release upgrades for Debian and Ubuntu, and the plugins in this collection."), warnings(d),
        Kit.tiles([
            { icon: icon("updates"), color: p?.security ? "red" : p?.upgraded ? "amber" : "green", label: "Package updates", value: pkgValue,
              sub: !p ? "not checked yet" : p.security ? `${p.security} security` : p.upgraded ? `ready${p.held ? ` · ${p.held} held back` : ""}` : "up to date", onclick: go("updates") },
            { icon: icon("release"), color: r?.state === "available" ? "blue" : "slate", label: "Release upgrade",
              value: state.releaseBusy ? "…" : !r ? "?" : r.state === "available" ? r.version : "None",
              sub: !r ? "not checked yet" : r.state === "available" ? (r.codename || "available") : "on the latest release", onclick: go("release") },
            { icon: icon("schedule"), color: d.schedule.enabled ? "green" : "slate", label: "Automatic updates", value: d.schedule.enabled ? d.schedule.time : "Off",
              sub: d.schedule.enabled ? "daily" : "turn on in Automatic Updates", onclick: go("schedule") },
            { icon: icon("plugins"), color: "violet", label: "Plugins", value: String(SYS.PLUGINS.length), sub: "in this collection", onclick: go("plugins") },
            { icon: icon("shield"), color: n?.enabled ? "green" : "slate", label: "Notifications", value: !n ? "…" : n.enabled ? "On" : "Off",
              sub: n?.enabled ? `${Object.values(n.events).filter(Boolean).length} kinds of event` : "turn on in Settings", onclick: go("settings") }], "Status"),
        h("div", { class: "ov-cols" },
            panel("Recent activity", recent.length ? h("table", { class: "grid" }, h("tbody", {}, recent.map(x => h("tr", {},
                h("td", {}, h("div", { class: "name" }, ACTION_NAMES[x.action] || x.action), h("div", { class: "sub" }, x.user ? `by ${x.user}` : "")),
                h("td", { class: "nowrap sub" }, toSeconds(x.started) ? whenText(x.started) : ""),
                h("td", {}, badge(x.status === "ok" ? "Succeeded" : x.status === "running" ? "Running" : "Failed", x.status === "ok" ? "ok" : x.status === "running" ? "" : "bad"))))))
                : h("p", { class: "help" }, "Nothing has run yet."),
                h("p", {}, button("Open Logs", go("logs")))),
            panel("System", h("p", {}, d.os.name, ` · ${d.os.host}`),
            h("p", {}, "Cron: ", badge(d.cron === "active" ? "Running" : "Not running", d.cron === "active" ? "ok" : "bad"),
                ` · starts at boot: ${d.cronEnabled === "enabled" ? "yes" : "no"}`),
            h("p", {}, "Daily update schedule: ", badge(d.schedule.enabled ? `Daily ${d.schedule.time}` : "Disabled", d.schedule.enabled ? "ok" : "")),
            h("p", { class: "help" }, "Routine updates use apt-get upgrade without package removals. Release upgrades are separate and are never scheduled."))),
        tasksSummary(), extractPanel(d),
        typeof PluginUpdate === "undefined" ? null : panel("Updates version", PluginUpdate.panel({ name: "Updates",
            repo: "rzv1dk/cockpit-updates", installer: "updates", version: VERSION, versionFile: "VERSION" })),
        h("p", { class: "help" }, "The other plugins are checked and updated on ", h("a", { href: "#/plugins", onclick: e => { e.preventDefault(); cockpit.location.go(["plugins"]) } }, "Plugins"), ".")];
}
function tasksSummary() {
    const list = state.tasks?.tasks;
    if (!list) return null;
    const failed = list.filter(t => ["failed", "timeout"].includes(t.result));
    const running = list.filter(t => t.result === "running");
    const open = () => openScheduledTasks();
    return panel("Scheduled tasks",
        h("p", {}, failed.length ? badge(`${failed.length} failed`, "bad") : badge("No failures", "ok"),
            ` · ${list.length} tasks`, running.length ? ` · ${running.length} running` : "",
            state.tasks.alerts?.enabled ? " · failure alerts on" : ""),
        failed.length ? h("ul", { class: "failed-tasks" }, failed.slice(0, 5).map(t => h("li", {}, t.name, h("span", { class: "sub" }, " · last run "), whenText(t.last)))) : null,
        h("p", {}, button(failed.length ? "See failed tasks" : "Open Scheduled Tasks", open)));
}
function updates(d) {
    const osSupported = ["debian", "ubuntu"].includes(d.os.id);
    const supported = osSupported && d.version === VERSION;
    return [title("Package Updates", "Refresh package lists and install available updates."), warnings(d),
        osSupported ? null : banner("bad", "Package operations are available only on Debian and Ubuntu."),
        panel("APT operations", h("div", { class: "row" },
            button("Refresh package lists", () => confirmStart("update"), { disabled: !supported || state.busy || state.packagesBusy || state.releaseBusy || !!d.running }),
            button("Preview available updates", () => startJob("preview"), { disabled: !supported || state.busy || state.packagesBusy || state.releaseBusy || !!d.running }),
            button("Install available updates", () => confirmStart("upgrade"), { kind: "primary", disabled: !supported || state.busy || state.packagesBusy || state.releaseBusy || !!d.running })),
            h("p", { class: "help" }, "Refresh package lists before installing updates. Logs include command output and failures. Package upgrades may restart services; held-back packages can remain.")),
        packageSummary(true)];
}
function release(d) {
    const p = d.preflight;
    const ready = d.version === VERSION && d.os.id === "ubuntu" && p?.ready && p.fresh && p.os?.version === d.os.version && p.os?.host === d.os.host;
    return [title("Release Upgrade", "Check the next supported operating-system release before upgrading."), warnings(d),
        releaseSummary(),
        panel("Preflight",
            h("p", {}, "Checks package state, dpkg audit, held packages, root free space and the next release offered by Ubuntu. Preflight results expire after 30 minutes and are checked again before the upgrade."),
            d.os.id === "debian" ? banner("warn", "Debian release upgrades require the official interactive procedure and repository review. This version does not perform one-click Debian release upgrades.") : null,
            d.os.id !== "ubuntu" && d.os.id !== "debian" ? banner("bad", "This operating system is not supported for release upgrades.") : null,
            button("Run preflight", preflightStart, { disabled: d.version !== VERSION || !["debian", "ubuntu"].includes(d.os.id) || state.busy || state.packagesBusy || state.releaseBusy || !!d.running }),
            d.os.id === "ubuntu" && !d.releaseTool ? banner("warn", "The Ubuntu release upgrader is not installed. Install ubuntu-release-upgrader-core before running a release upgrade.") : null,
            p ? [
                p.newest && !(p.errors || []).length ? [h("p", {}, badge("Already on the newest release", "ok")), h("p", {}, p.newest)]
                    : h("p", {}, p.ready && p.fresh ? badge(`Ready for Ubuntu ${p.target}`, "ok") : badge(p.ready ? "Preflight expired" : "Preflight blocked", "bad")),
                (p.errors || []).map(x => h("p", { class: "err" }, x)),
                (p.warnings || []).map(x => h("p", { class: "help" }, x)),
            ] : h("p", { class: "help" }, "No preflight has been run."),
            h("p", {}, button("Start Ubuntu release upgrade", () => releaseStart(d), { kind: "danger solid", disabled: !ready || state.busy || state.packagesBusy || state.releaseBusy || !!d.running })),
            h("p", { class: "help" }, "Only the next release offered by the official tool is supported; reaching a later version may require multiple upgrades. Preflight does not verify backups, predict release-upgrade package removals, validate third-party repositories or guarantee upgrade success."))];
}
/* Apps: common server apps, each installed, updated and removed with one click. */
async function loadApps(check = false) {
    if (state.appsBusy) return;
    state.appsBusy = true; state.appsError = ""; render();
    try { state.apps = await SYS.apps(check) }
    catch (e) { state.appsError = e.message }
    finally { state.appsBusy = false; render() }
}
function appAction(app, action) {
    const plugin = app.kind === "cockpit-apt";
    const verbs = { install: ["Install", plugin ? `Install ${app.name} from Ubuntu's package ${app.source.replace("Ubuntu package ", "")}? It is added to Cockpit's menu; reload Cockpit afterwards.`
            : `Install ${app.name}? It is downloaded from ${app.source.startsWith("https://") ? "its publisher's GitHub releases" : "Ubuntu's packages"}, with what it needs, and set up as a service that starts with the server (port ${app.port}).`],
        update: ["Update", `Update ${app.name} from ${app.version} to ${app.latest}? It restarts; its settings and data are kept.`],
        remove: ["Remove", plugin ? `Remove ${app.name} from Cockpit? Its package is removed; your files aren't touched.`
            : `Remove ${app.name}? Its service stops and its program is removed. Its settings and data are kept, so installing it again picks them up.`] };
    const [label, message] = verbs[action];
    modal(`${label} ${app.name}`, h("p", {}, message), label, () => startJob(`app-${action}`, app.id, `${{ install: "Installing", update: "Updating", remove: "Removing" }[action]} ${app.name}`));
}
function appsPage(d) {
    if (!state.apps && !state.appsBusy && !state.appsError) void loadApps();
    const list = (state.apps?.apps || []).filter(a => a.kind !== "cockpit-apt");  // Cockpit plugins are on the Plugins page
    const busy = !!d.running || state.busy || !!state.installRun?.running;
    const openUrl = a => `http://${window.location.hostname}:${a.port}${a.path}`;
    const status = a => !a.installed ? badge("Not installed")
        : a.update ? badge(`Update: v${a.latest}`, "warn")
        : a.service && !a.service.active ? badge(a.service.state === "failed" ? "Failed" : "Stopped", "bad") : badge("Running", "ok");
    const checked = state.apps?.checked ? new Date(state.apps.checked * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    return [title("Apps", "Install, update and remove common server apps with one click: each with what it needs, as a service that starts with the server."), warnings(d),
        state.appsError ? banner("bad", state.appsError) : null,
        panel("Apps",
            h("div", { class: "toolbar" },
                button(state.appsBusy ? "Checking…" : "Check for new versions", () => void loadApps(true), { disabled: state.appsBusy }),
                h("span", { class: "sub" }, checked ? `Newest versions checked ${checked}.` : "")),
            !list.length ? h("p", {}, state.appsBusy ? "Loading…" : "") :
            h("table", { class: "grid apps-table" }, h("thead", {}, h("tr", {}, h("th", {}, "App"), h("th", {}, "Status"), h("th", {}, "Version"), h("th", {}, ""))),
                h("tbody", {}, list.map(a => h("tr", { "data-app": a.id },
                    h("td", {}, h("div", { class: "app-name" }, a.name), h("div", { class: "sub" }, a.description),
                        a.notes.map(n => h("div", { class: "sub app-note" }, n)),
                        h("div", { class: "sub" }, a.source.startsWith("https://") ? h("a", { href: a.source, target: "_blank", rel: "noopener" }, a.source.replace("https://github.com/", "GitHub: ")) : a.source)),
                    h("td", { class: "nowrap" }, status(a)),
                    h("td", { class: "nowrap" }, a.installed ? `v${a.version}` : "", h("div", { class: "sub" }, a.latest ? `newest v${a.latest}` : a.latestError ? "couldn't check" : "")),
                    h("td", { class: "act" },
                        a.installed && a.service?.active ? h("a", { class: "btn", href: openUrl(a), target: "_blank", rel: "noopener" }, "Open") : null,
                        !a.installed ? button("Install", () => appAction(a, "install"), { kind: "primary", disabled: busy }) : null,
                        a.update ? button(`Update to v${a.latest}`, () => appAction(a, "update"), { kind: "primary", disabled: busy }) : null,
                        a.installed ? button("Remove", () => appAction(a, "remove"), { kind: "danger", disabled: busy }) : null)))))),
        h("p", { class: "help" }, "Apps come from their publishers: Emby, Prowlarr, Sonarr, Radarr and OpenCode from their GitHub releases (checked against the SHA-256 GitHub publishes), qBittorrent from Ubuntu's packages, which Package Updates keeps up to date. "
            + "Each runs under its own account in the media group, so they can share download and library folders: give that group access to those folders (Storage Console can). Prowlarr, Sonarr and Radarr also update themselves from their own System pages."),
    ];
}
function schedulePage(d) {
    return [title("Automatic Updates", "Manage this plugin's update schedule without changing other schedulers."), warnings(d),
        updateScheduleSummary(d),
        panel("Daily schedule", d.schedule.error ? banner("bad", d.schedule.error) : null,
            h("p", {}, d.schedule.enabled ? `Enabled daily at ${d.schedule.time} (server time).` : "Disabled."),
            h("div", { class: "row mt" },
                button(d.schedule.enabled ? "Change schedule" : "Enable schedule", scheduleEnable, { disabled: d.version !== VERSION || !["debian", "ubuntu"].includes(d.os.id) || state.busy || !!d.schedule.error }),
                d.schedule.enabled ? button("Disable schedule", scheduleDisable, { disabled: d.version !== VERSION || state.busy }) : null),
            h("p", { class: "help" }, "Uses its own /etc/cron.d/cockpit-updates entry. Shared cron and all other update timers are left unchanged. Routine scheduled updates do not intentionally reboot.")),
        securityUpdatesPanel(d),
        restartPanel(d)];
}
/* ---------- Logs: one timeline of changes made here, the system journal, firewall, sign-ins, packages and task runs ---------- */
const FEED_SOURCES = { all: "All sources", changes: "Changes in Updates and the other plugins", system: "System", firewall: "Firewall", signins: "Sign-ins and sudo",
                       packages: "Packages", tasks: "Scheduled tasks and webhooks" };
const SOURCE_BADGES = { changes: ["Change", "info"], system: ["System", ""], firewall: ["Firewall", "warn"], signins: ["Sign-in", ""],
                        packages: ["Packages", "ok"], tasks: ["Tasks", "info"] };
const LEVEL_BADGES = { error: ["Error", "bad"], warning: ["Warning", "warn"], info: ["Info", ""] };
async function loadFeed() {
    if (state.feedBusy) return;
    state.feedBusy = true; render();
    try { state.feed = await SYS.logsFeed(state.feedHours, state.feedLevel); state.feedError = ""; state.feedShown = 200 }
    catch (e) { state.feedError = e.message }
    finally { state.feedBusy = false; render() }
}
function feedMatches(e) {
    if (state.feedSource !== "all" && e.source !== state.feedSource) return false;
    const q = state.feedSearch.trim().toLowerCase();
    return !q || `${e.title} ${e.message} ${e.unit || ""}`.toLowerCase().includes(q);
}
function logsPage(d) {
    const feed = state.feed;
    const select = (label, value, options, set) => h("select", { "aria-label": label, onchange: ev => set(ev.target.value) },
        options.map(([v, t]) => h("option", { value: v, selected: String(v) === String(value) }, t)));
    const counts = feed?.counts || {};
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const list = feed ? feed.entries.filter(feedMatches) : [];
    const shown = list.slice(0, state.feedShown);
    const row = (e, i) => {
        const key = `${e.at}:${i}`;
        const open = state.feedOpen === key;
        return [h("tr", { class: `feed-row ${open ? "open" : ""}`, onclick: () => { state.feedOpen = open ? "" : key; render() } },
            h("td", {}, whenText(e.at)),
            h("td", {}, badge(...SOURCE_BADGES[e.source])),
            h("td", {}, badge(...LEVEL_BADGES[e.level])),
            h("td", {}, h("div", { class: "name" }, e.title), e.message ? h("div", { class: "sub feed-msg" }, e.message.split("\n")[0]) : null)),
            open ? h("tr", { class: "feed-detail" }, h("td", { colspan: 4 },
                h("pre", { class: "install-log" }, [e.title, e.message, e.unit ? `Unit: ${e.unit}` : ""].filter(Boolean).join("\n")),
                h("div", { class: "toolbar" },
                    e.ref && e.ref.status !== "skipped" ? button("View the full log", () => showLog(e.ref)) : null,
                    e.source === "firewall" && e.port ? button("Open Firewall", () => openSecurityFirewall()) : null,
                    e.source === "tasks" && e.title.startsWith("Webhook") ? button("Open Webhooks", () => openScheduledTasks("webhooks")) : null,
                    e.source === "tasks" && e.title.startsWith("Task") ? button("Open Scheduled Tasks", () => openScheduledTasks()) : null))) : null];
    };
    return [title("Logs", "One timeline of this server: changes made in Updates and the other plugins, the system journal, the firewall, sign-ins and sudo, package installs, and scheduled task and webhook runs."),
        warnings(d),
        state.feedError ? banner("bad", state.feedError) : null,
        panel("Logs",
            h("div", { class: "toolbar fw-toolbar feed-toolbar" },
                select("Source", state.feedSource, Object.entries(FEED_SOURCES).map(([k, l]) => [k, `${l} (${k === "all" ? total : counts[k] ?? 0})`]),
                    v => { state.feedSource = v; state.feedShown = 200; render() }),
                select("Level", state.feedLevel, [["error", "Errors"], ["warning", "Warnings and errors"], ["info", "Everything"]],
                    v => { state.feedLevel = v; void loadFeed() }),
                select("Time", state.feedHours, [[1, "Last hour"], [6, "Last 6 hours"], [24, "Last 24 hours"], [168, "Last 7 days"], [720, "Last 30 days"]],
                    v => { state.feedHours = Number(v); void loadFeed() }),
                h("input", { type: "search", placeholder: "Search", value: state.feedSearch, "aria-label": "Search logs",
                    oninput: ev => { state.feedSearch = ev.target.value; state.feedShown = 200; render(); const i = document.querySelector("input[aria-label='Search logs']"); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length) } }),
                h("span", { class: "spacer" }),
                button(state.feedBusy ? "Loading…" : "Refresh", () => void loadFeed(), { disabled: state.feedBusy })),
            !feed ? h("p", {}, state.feedBusy ? "Loading logs…" : "")
                : list.length ? h("table", { class: "grid feed-table" },
                    h("colgroup", {}, h("col", { class: "c-time" }), h("col", { class: "c-src" }), h("col", { class: "c-lvl" }), h("col")),
                    h("thead", {}, h("tr", {}, ["Time", "Source", "Level", "Event"].map(t => h("th", {}, t)))),
                    h("tbody", {}, shown.map(row)))
                : h("p", { class: "empty" }, "Nothing matches. Try a longer time range, Everything, or another source."),
            list.length > shown.length ? h("div", { class: "toolbar" }, button(`Show more (${list.length - shown.length} left)`, () => { state.feedShown += 200; render() })) : null,
            feed?.truncated || feed?.capped?.length ? h("p", { class: "help" }, `Only the newest entries are loaded${feed.capped?.length ? ` (for ${feed.capped.map(c => FEED_SOURCES[c]).join(", ")})` : ""}; choose a shorter time range or the Errors level to see older ones.`) : null,
            h("p", { class: "help" }, `Times are in the server's time zone${feed?.timezone ? `, ${feed.timezone}` : ""}. Click an entry for the full text. Changes made in Updates and the other plugins are always listed; the level applies to the other sources. The firewall's entries need logging on (Network → Firewall → Settings).`)),
        panel("Keep logs",
            h("p", { class: "help" }, "Updates keeps a record for each change it makes (shown under Changes). Older records are deleted automatically after the time you choose; Clear logs deletes them all now (refused while an operation runs). Neither touches the system's logs or the other plugins' records, which each plugin keeps under its own Logs. Records are restricted to administrators and may contain repository URLs or other sensitive system details."),
            Kit.logControls({ name: "Updates", helper: ["/usr/local/sbin/cockpit-updates-runner"], onChange: () => { void refresh(); if (state.page === "logs") void loadFeed() } }))];
}
function webAccessPanel() {
    return panel("Cockpit web access",
        h("p", {}, "Using Cockpit on the standard web ports (80 and 443, without :9090) is now two Port forwarding rules in Network. Installing Network moves an existing redirect over."),
        h("div", { class: "toolbar" }, button("Open Port forwarding", () => openNetwork("forwarding"))));
}

/* ---------- Notifications: one alert address for every plugin ---------- */
async function loadNotify() {
    try { state.notify = await SYS.notifyStatus(); state.notifyError = "" }
    catch (e) { state.notify = null; state.notifyError = /No such file|not-found/.test(e.message) ? "missing" : e.message }
    render();
}
function notifyPanel() {
    const n = state.notify;
    if (state.notifyError === "missing") return panel("Notifications", h("p", {}, "The notification helper isn't installed yet. Update Updates in ",
        h("a", { href: "#/plugins", onclick: e => { e.preventDefault(); cockpit.location.go(["plugins"]) } }, "Plugins"), " to add it."));
    if (!n) return panel("Notifications", state.notifyError ? banner("bad", state.notifyError) : h("p", {}, "Loading…"));
    const enabled = h("input", { type: "checkbox", checked: n.enabled });
    const url = h("input", { type: "url", class: "wide", value: n.url, placeholder: "https://ntfy.sh/your-private-topic", "aria-label": "Send to" });
    const token = h("input", { type: "password", class: "wide", placeholder: n.hasToken ? "Saved; type to replace" : "Optional", autocomplete: "off", "aria-label": "Access token" });
    const limits = n.limits || { backupDays: 3, diskPercent: 90, certDays: 14 };
    const limitInput = (key, min, max, unit) => h("span", { class: "notify-limit" }, h("input", { type: "number", class: "short", min, max, value: limits[key],
        "aria-label": key, "data-limit": key }), ` ${unit}`);
    const WHEN = { tasks: "a scheduled task fails", webhooks: "a webhook's command fails", backups: "a backup or sync job fails",
        media: "an encode, audio or TV Shows job fails", updates: "a package update or release upgrade fails",
        storage: "a pool, disk or SMART check reports a problem", firewall: "the firewall is turned off",
        "stale-backups": ["a scheduled backup hasn't succeeded for", limitInput("backupDays", 1, 60, "days")],
        disk: ["a filesystem is fuller than", limitInput("diskPercent", 50, 99, "%")],
        restart: "updates need a restart",
        certificates: ["a certificate (Cockpit, Let's Encrypt, Caddy) expires within", limitInput("certDays", 1, 90, "days")],
        "plugin-updates": "a newer version of an installed plugin is on GitHub (checked once a day)" };
    const events = Object.entries(n.labels).map(([key, label]) => h("div", { class: "notify-event" }, h("label", { class: "check" },
        h("input", { type: "checkbox", value: key, checked: n.events[key] }), " ", label), h("span", { class: "sub" }, " · ", WHEN[key] || "")));
    const settings = () => ({ enabled: enabled.checked, url: url.value.trim(), ...(token.value ? { token: token.value.trim() } : {}),
        events: Object.fromEntries(events.map(l => { const box = l.querySelector("input[type=checkbox]"); return [box.value, box.checked] })),
        limits: Object.fromEntries(events.flatMap(l => [...l.querySelectorAll("input[data-limit]")].map(i => [i.dataset.limit, Number(i.value)]))) });
    const save = async test => {
        state.notifyBusy = true; render();
        try {
            state.notify = await SYS.notifySave({ settings: settings(), user: (await cockpit.user()).name });
            if (test) { await SYS.notifyTest(); toast("Saved, and a test message was sent.") }
            else toast(state.notify.enabled ? "Notifications are on." : "Notifications are off.");
        } catch (e) { toast(e.message, true); await loadNotify() }
        finally { state.notifyBusy = false; render() }
    };
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    return panel("Notifications",
        h("p", { class: "help" }, "One place to be told when something goes wrong in any of these plugins. Messages are sent by HTTPS POST, for example to an ",
            h("a", { href: "https://ntfy.sh", target: "_blank", rel: "noopener" }, "ntfy"), " topic, which the ntfy phone app shows as a notification. Checked every 10 minutes."),
        h("div", { class: "form" },
            row("", h("label", { class: "check" }, enabled, " Send notifications")),
            row("Send to", url),
            row("Access token", token, h("span", { class: "help" }, "Sent as a Bearer token if given. Kept readable only by root.")),
            row("When", h("div", { class: "notify-events" }, events))),
        n.lastError ? banner("bad", `The last message couldn't be sent: ${n.lastError.message}`) : null,
        n.lastSent ? h("p", { class: "help" }, `Last sent: ${new Date(n.lastSent.at * 1000).toLocaleString()} · ${n.lastSent.title}`) : null,
        h("div", { class: "toolbar" },
            button(state.notifyBusy ? "Saving…" : "Save", () => void save(false), { kind: "primary", disabled: state.notifyBusy }),
            button("Save and send a test", () => void save(true), { disabled: state.notifyBusy })));
}
/* Export and import: the three settings Updates keeps. "Already here" means set up here (on, or an address entered). */
async function exportUpdates() {
    const d = await SYS.status();
    let notifications = null;
    try { const n = await SYS.notifyStatus(); notifications = { enabled: n.enabled, url: n.url, events: n.events, limits: n.limits } } catch (_) { /* not installed */ }
    return { plugin: "updates", version: VERSION, exported: new Date().toISOString(),
        schedule: d.schedule?.error ? null : { enabled: !!d.schedule?.enabled, time: d.schedule?.time || "" },
        restartWindow: d.restartWindow ? { enabled: !!d.restartWindow.enabled, time: d.restartWindow.time || "" } : null, notifications };
}
async function importUpdates(data, replace) {
    const d = await SYS.status();
    const result = { created: [], updated: [], skipped: [], failed: [] };
    const apply = async (label, incoming, isSet, change) => {
        if (!incoming) return;
        if (isSet && !replace) { result.skipped.push(label); return }
        try { await change(incoming); result[isSet ? "updated" : "created"].push(label) }
        catch (e) { result.failed.push({ name: label, error: e.message || String(e) }) }
    };
    await apply("daily update schedule", data.schedule, !!d.schedule?.enabled,
        s => SYS.schedule(s.enabled ? "enable" : "disable", s.time));
    await apply("restart window", data.restartWindow, !!d.restartWindow?.enabled,
        r => SYS.restartWindow(r.enabled ? "enable" : "disable", r.time));
    let current = null;
    try { current = await SYS.notifyStatus() } catch (_) { /* not installed */ }
    if (data.notifications && !current) result.failed.push({ name: "notifications", error: "the notification helper isn't installed" });
    else await apply("notifications", data.notifications, !!(current?.enabled || current?.url),
        async n => SYS.notifySave({ settings: { enabled: !!n.enabled, url: n.url || "", events: n.events || {}, limits: n.limits || {} }, user: (await cockpit.user()).name }));
    return result;
}
function settingsPage(d) {
    const stale = d.version && d.version !== VERSION;
    return [title("Settings", "Notifications, Cockpit web access, and where Updates keeps things."), warnings(d), notifyPanel(), webAccessPanel(),
        panel("Export and import", h("p", { class: "help" }, "Save Updates' settings (the daily update schedule, the restart window and the notification settings) to a file, to keep or to load on another server. The notification access token isn't included."),
            Kit.settingsTransfer({ name: "Updates", plugin: "updates", filename: "updates-settings.json", exportData: exportUpdates, importData: importUpdates,
                onDone: () => void refresh(), describe: d => ["schedule", "restartWindow", "notifications"].filter(k => d[k]).length + " settings" })),
        panel("About",
            h("p", {}, `Interface version: ${VERSION_LABEL} · Helper version: ${d.version || "unknown"}`),
            stale ? banner("warn", "The interface and helper versions differ. Update it in Plugins to bring them back in step.") : null,
            h("p", { class: "help" }, "Updates is installed, updated and removed in ",
                h("a", { href: "#/plugins", onclick: e => { e.preventDefault(); cockpit.location.go(["plugins"]) } }, "Plugins"),
                ", with the other plugins."))];
}
/* ---------- Scheduled tasks and webhooks are in their own plugin, Scheduled Tasks ---------- */
const SCHEDULED_TASKS = "/cockpit-scheduled-tasks";
const openScheduledTasks = (page = "") => cockpit.jump(page === "webhooks" ? "/cockpit-webhooks" : SCHEDULED_TASKS);
async function loadTasks() {
    if (state.tasksBusy) return;
    state.tasksBusy = true;
    try { state.tasks = await SYS.scheduledTasks(); state.tasksError = "" }
    catch (_) { state.tasks = null }  // Scheduled Tasks isn't installed: the Overview leaves its summary out
    finally { state.tasksBusy = false; render() }
}
/* Times are shown in the server's time zone. */
function serverZone() {
    const zone = state.feed?.timezone || state.tasks?.timezone;
    try { if (zone) { new Intl.DateTimeFormat([], { timeZone: zone }); return zone } } catch (_) { /* unknown to this browser */ }
    return undefined;
}
function zoneDay(date, timeZone) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(date).map(x => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
}
/* Times arrive as Unix seconds or as ISO 8601 text (the activity history saves its start and finish
   times as text); both become seconds here, and anything unreadable becomes null. */
const toSeconds = value => {
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
    if (typeof value === "string" && value) {
        const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value);
        return Number.isFinite(ms) && ms > 0 ? ms / 1000 : null;
    }
    return null;
};
const whenText = value => {
    const seconds = toSeconds(value);
    if (!seconds) return "—";
    const timeZone = serverZone(), date = new Date(seconds * 1000), today = new Date();
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone });
    const days = Math.round((zoneDay(date, timeZone) - zoneDay(today, timeZone)) / 864e5);
    const sameYear = zoneDay(date, timeZone) && new Date(zoneDay(date, timeZone)).getUTCFullYear() === new Date(zoneDay(today, timeZone)).getUTCFullYear();
    const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
        : date.toLocaleDateString([], { day: "numeric", month: "short", timeZone, ...(sameYear ? {} : { year: "numeric" }) });
    return h("span", { title: date.toLocaleString([], { timeZone, dateStyle: "full", timeStyle: "long" }) }, `${day} ${time}`);
};
function movedPage(which) {
    const tasks = which === "tasks";
    return [title(tasks ? "Scheduled tasks" : "Webhooks", "This has moved."),
        panel(tasks ? "Scheduled tasks are in Scheduled Tasks" : "Webhooks are in Webhooks",
            h("p", {}, tasks ? "Scheduled tasks and failure alerts have their own page now, Scheduled Tasks, under System in Cockpit's menu."
                : "Webhooks and their listener have their own plugin now, Webhooks, under System in Cockpit's menu."),
            h("p", { class: "help" }, "Installing it moves your tasks, webhooks, alerts and listener over unchanged; tasks keep running throughout."),
            h("div", { class: "toolbar" }, button(tasks ? "Open Scheduled Tasks" : "Open Webhooks", () => openScheduledTasks(which), { kind: "primary" }),
                button("Install from Plugins", () => cockpit.location.go(["plugins"]))))];
}

/* Port forwarding and proxies are in Network. */
const openNetwork = page => cockpit.jump(`/cockpit-network/${page}`);
/* ---------- The firewall is in Security (it was here, then in Network up to 1.7) ---------- */
const openSecurityFirewall = () => cockpit.jump("/cockpit-security/firewall");
function firewallMovedPage() {
    return [title("Firewall", "The firewall has moved."),
        panel("The firewall is in Security",
            h("p", {}, "Firewall rules are managed in Security, with the server's other lockdown checks and controls. Installing it moves the rules over unchanged; Network shows them read only."),
            h("div", { class: "toolbar" }, button("Open Security", openSecurityFirewall, { kind: "primary" }),
                button("Install from Plugins", () => cockpit.location.go(["plugins"]))))];
}

/* ---------- Plugins: every Cockpit plugin from this collection in one place ---------- */
async function loadPlugins() {
    state.pluginsError = "";
    try { state.plugins = await SYS.plugins() }
    catch (e) { state.plugins = null; state.pluginsError = e.message }
    render();
}
/* The newest version of each plugin: its latest release, or its main branch when that is newer
   (a version not released yet). install-all.sh makes the same choice. */
async function checkPluginReleases() {
    if (state.pluginsBusy) return;
    state.pluginsBusy = true; render();
    const results = await Promise.all(SYS.PLUGINS.map(p => Promise.allSettled([SYS.githubLatest(p.repo), SYS.githubMain(p)])));
    state.pluginLatest = Object.fromEntries(SYS.PLUGINS.map((p, i) => {
        const [release, main] = results[i].map(r => r.status === "fulfilled" ? r.value.tag : null);
        if (!release && !main) return [p.id, { error: results[i][0].reason?.message || "GitHub could not be reached." }];
        const fromMain = main && (!release || SYS.compareVersions(main, release) > 0);
        return [p.id, { tag: fromMain ? main : release, source: fromMain ? "main" : "release", release, main }];
    }));
    state.pluginsChecked = true;
    state.pluginsBusy = false;
    render();
}

const REMOVE_NOTES = {
    "media-manager": "Its pages, helpers, background services and downloaded releases are deleted. Its settings, saved connections, queues and your media are kept, so installing it again picks up where you left off.",
    "storage-console": "Its pages are deleted (with its package, where it was installed with apt). Users, groups, shares, NFS exports and services are not changed.",
    "cloud-sync": "Its pages and their update backups are deleted. Its jobs, schedules, credentials and job runner are kept, so scheduled jobs keep running.",
    "scheduled-tasks": "Its page and helper are deleted. Tasks keep running; failure alerts, which need its helper, are turned off. Its settings and logs are kept in /etc/cockpit-scheduled-tasks and /var/log/cockpit-scheduled-tasks.",
    "webhooks": "Its page and helper are deleted, and the listener is turned off, so webhook links stop answering. Webhooks' settings and logs are kept in /etc/cockpit-webhooks and /var/log/cockpit-webhooks.",
    "network": "Its pages and helper are deleted. Port forwarding, proxies and Tailscale keep running as they are, and their settings are kept in /etc/cockpit-network.",
    "security": "Its pages and helper are deleted. Nothing on the server is changed: controls you applied and the firewall stay as they are, the firewall rules are kept in /etc/cockpit-security, and its logs in /var/log/cockpit-security.",
    "settings": "Its pages, helper and daily update schedule are deleted, and this page closes. Its logs and settings are kept. To get it back, run the installer from the command line.",
};

/* Install, update or remove with install-all.sh, showing its output. only: one plugin, or all. */
function runInstallAll(only, label, remove = false) {
    const plugin = only && SYS.PLUGINS.find(p => p.installer === only);
    const verb = remove ? "Remove" : label === "Install" ? "Install" : "Update";
    modal(only ? `${verb} ${plugin.name}` : "Update all plugins", remove ? [
        h("p", {}, `Remove ${plugin.name} from Cockpit?`),
        h("p", {}, REMOVE_NOTES[only]),
    ] : [
        h("p", {}, only ? `Install the newest ${plugin.name} from GitHub?` : "Install or update every plugin from GitHub?"),
        h("p", {}, "Each plugin's latest release is used, or its main branch when that is newer. Release files are checked against their published checksums; a plugin built from the main branch has none. Settings, jobs, media and logs are kept, and Cockpit's own packages may be installed with apt."),
    ], label, async () => {
        const user = (await cockpit.user()).name;
        const doing = { Remove: "Removing", Install: "Installing", Update: "Updating" }[verb];
        state.installRun = { title: only ? `${doing} ${plugin.name}` : "Updating all plugins", output: "", running: true, ok: null };
        render();
        try {
            await SYS.installAll(user, only, chunk => {
                state.installRun.output += chunk;
                render();
                const log = document.getElementById?.("install-log");
                if (log) log.scrollTop = log.scrollHeight;
            }, remove);
            state.installRun.ok = true;
        } catch (e) {
            state.installRun.ok = false;
            if (e?.message && !state.installRun.output.includes(e.message)) state.installRun.output += `\n${e.message}\n`;
        } finally {
            state.installRun.running = false;
            await loadPlugins();
            state.pluginsChecked = false;
            void checkPluginReleases();
        }
    });
}

/* ---------- Every page in Cockpit's menu, and removing one ---------- */
async function loadCockpitPages() {
    if (state.admin !== true) return;
    state.cockpitPagesError = "";
    try {
        state.cockpitPages = await SYS.pages((await cockpit.user()).name);
    } catch (e) {
        state.cockpitPages = null;
        state.cockpitPagesError = e.message;
    }
    render();
}

const PAGE_SOURCES = {
    collection: () => "This collection",
    core: page => `Cockpit's core package ${page.owner}`,
    package: page => `Ubuntu package ${page.owner}`,
    account: () => "Your Cockpit folder",
    files: () => "Added by hand",
};

async function removeCockpitPage(page) {
    const label = page.labels.join(", ");
    if (page.kind === "collection") return runInstallAll(page.installer, "Remove", true);
    const user = (await cockpit.user()).name;
    let plan;
    try {
        plan = await SYS.removePage(user, page.name, true);
    } catch (e) {
        return toast(e.message, true);
    }
    const body = page.kind === "package" ? [
        h("p", {}, `Remove ${label} by removing the Ubuntu package ${page.owner} with apt? Its files are deleted.`),
        plan.packages.length > 1 ? h("p", {}, "apt will also remove these packages, which depend on it:") : null,
        plan.packages.length > 1 ? h("ul", {}, plan.packages.filter(name => name !== page.owner).map(name => h("li", {}, name))) : null,
        h("p", { class: "help" }, "Their settings files are kept, and you can install the package again with apt."),
    ] : [
        h("p", {}, `Remove ${label} from Cockpit?`),
        h("p", {}, `Its folder ${page.path} is deleted permanently. To keep it but hide it from Cockpit, use Disable instead.`),
    ];
    modal(`Remove ${label}`, body, "Remove", async () => {
        state.pageRemoving = page.name; render();
        try {
            await SYS.removePage(user, page.name, false);
            toast(`Removed ${label}. Reload Cockpit to update its menu.`);
        } finally {
            state.pageRemoving = "";
            await Promise.all([loadCockpitPages(), loadPlugins()]);
        }
    });
}

async function toggleCockpitPage(page) {
    const label = page.labels.join(", ");
    const enable = page.disabled;
    const go = async () => {
        state.pageRemoving = page.name; render();
        try {
            await SYS.setPageEnabled((await cockpit.user()).name, page.name, enable);
            toast(`${enable ? "Enabled" : "Disabled"} ${label}. Reload Cockpit to update its menu.`);
        } catch (e) {
            toast(e.message, true);
        } finally {
            state.pageRemoving = "";
            await loadCockpitPages();
        }
    };
    if (enable) return go();
    modal(`Disable ${label}`, [
        h("p", {}, `Hide ${label} from Cockpit for every account? Nothing is deleted, and Enable brings it back.`),
        page.kind === "collection" ? h("p", { class: "help" }, "Its background services, schedules and jobs keep running while the page is disabled.") : null,
    ], "Disable", go);
}

function cockpitPagesPanel() {
    const head = h("div", { class: "panel-title" }, "Cockpit pages", h("span", { class: "spacer" }),
        state.admin === true ? button("Refresh", loadCockpitPages, { disabled: !!state.pageRemoving }) : null);
    if (state.admin !== true)
        return h("div", { class: "panel" }, head, h("div", { class: "panel-body" },
            "Turn on administrative access in Cockpit's top bar to list and remove the pages in Cockpit's menu."));
    if (state.cockpitPagesError) return h("div", { class: "panel" }, head, h("div", { class: "panel-body" }, banner("bad", state.cockpitPagesError)));
    if (!state.cockpitPages) return h("div", { class: "panel" }, head, h("div", { class: "panel-body" }, "Loading…"));
    const busy = Boolean(state.pageRemoving || state.installRun?.running);
    return h("div", { class: "panel" }, head,
        h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, h("th", {}, "Page"), h("th", {}, "Folder"), h("th", {}, "Comes from"), h("th", {}, ""))),
            h("tbody", {}, state.cockpitPages.map(page => h("tr", {},
                h("td", {}, h("div", { class: "name" }, page.labels.join(", ")),
                    page.disabled ? badge("Disabled", "warn") : null),
                h("td", {}, h("div", {}, page.name), h("div", { class: "sub" }, page.path)),
                h("td", {}, PAGE_SOURCES[page.kind](page),
                    page.kind === "core" ? h("div", { class: "core-page", title: `Removing it would mean removing ${page.owner}, which Cockpit needs to run.` },
                        badge("Built-in", "info"), h("span", { class: "sub" }, "Can't be removed separately")) : null),
                // Two fixed slots, so Disable/Enable and Remove line up from row to row.
                h("td", { class: "act" }, h("div", { class: "row-actions" },
                    page.canDisable === false ? slot("Disable")
                        : button(state.pageRemoving === page.name ? "Working…" : page.disabled ? "Enable" : "Disable",
                            () => void toggleCockpitPage(page), { kind: page.disabled ? "primary" : "", disabled: busy }),
                    page.kind === "core" ? slot("Remove")
                        : button("Remove", () => void removeCockpitPage(page), { kind: "danger", disabled: busy }))))))),
        h("div", { class: "panel-body" }, h("p", { class: "help" },
            "Disable hides a page from Cockpit for every account without deleting anything; Enable brings it back. Remove deletes it: pages from an Ubuntu package are removed with apt after showing what it will remove. Built-in pages can be disabled but not removed, and Overview and Updates always stay enabled.")));
}

/* One live-output panel for every job, on every page: plugin installs stream straight in;
   helper jobs (package updates, preflight, release upgrade, apps, scheduled runs) are followed
   through their log while they run. */
/* Rows of the Installed plugins table beyond this collection: Cockpit's Files (from Ubuntu, with Install), and
   any other Cockpit plugin installed from a package, with Update when apt has a newer version. */
async function loadCockpitPackages() {
    if (state.cockpitPkgsBusy) return;
    state.cockpitPkgsBusy = true;
    try { state.cockpitPkgs = (await SYS.cockpitPackages()).packages; state.cockpitPkgsError = "" }
    catch (e) { state.cockpitPkgsError = e.message }
    finally { state.cockpitPkgsBusy = false; render() }
}
function extraPluginRows(busy) {
    if (state.admin !== true) return [];
    if (!state.apps && !state.appsBusy && !state.appsError) void loadApps();
    if (!state.cockpitPkgs && !state.cockpitPkgsBusy && !state.cockpitPkgsError) void loadCockpitPackages();
    const locked = busy || !!state.data?.running;
    const ubuntu = () => h("div", { class: "sub" }, "Ubuntu package");
    const files = (state.apps?.apps || []).filter(a => a.kind === "cockpit-apt").map(a => h("tr", { "data-app": a.id },
        h("td", {}, h("div", { class: "name" }, a.name), h("div", { class: "sub mono" }, a.source.replace("Ubuntu package ", ""))),
        h("td", {}, a.installed ? badge(a.version) : h("span", { class: "sub" }, "Not installed")),
        h("td", {}, !a.latest ? h("span", { class: "sub" }, a.latestError ? "Check failed" : "—")
            : !a.installed ? h("span", {}, a.latest) : a.update ? badge(`Update available: ${a.latest}`, "warn") : badge(`Up to date (${a.latest})`, "ok"), ubuntu()),
        h("td", { class: "act" }, h("div", { class: "row-actions" },
            a.installed && a.page ? h("a", { class: "btn", href: a.page, onclick: e => { e.preventDefault(); cockpit.jump(a.page) } }, "Open") : null,
            !a.installed ? button("Install", () => appAction(a, "install"), { kind: "primary", disabled: locked }) : null,
            a.update ? button("Update", () => appAction(a, "update"), { kind: "primary", disabled: locked }) : null,
            a.installed ? button("Remove", () => appAction(a, "remove"), { kind: "danger", disabled: locked }) : null))));
    const others = (state.cockpitPkgs || []).map(p => h("tr", { "data-package": p.package },
        h("td", {}, h("div", { class: "name" }, p.summary || p.package), h("div", { class: "sub mono" }, p.package)),
        h("td", {}, badge(p.version)),
        h("td", {}, !p.latest ? h("span", { class: "sub" }, "—") : p.update ? badge(`Update available: ${p.latest}`, "warn") : badge(`Up to date (${p.latest})`, "ok"), ubuntu()),
        h("td", { class: "act" }, h("div", { class: "row-actions" },
            p.pages[0] ? h("a", { class: "btn", href: `/${p.pages[0]}`, onclick: e => { e.preventDefault(); cockpit.jump(`/${p.pages[0]}`) } }, "Open") : null,
            p.update ? button("Update", () => modal(`Update ${p.package}`, h("p", {}, `Update ${p.package} from ${p.version} to ${p.latest} with apt? Reload Cockpit afterwards.`), "Update",
                () => startJob("package-update", p.package, `Updating ${p.package}`)), { kind: "primary", disabled: locked }) : null))));
    return [...files, ...others];
}
function installRunPanel() {
    const run = state.installRun;
    if (!run) return null;
    const result = run.running ? badge("Running…") : run.ok ? badge(run.doneText || "Finished: reload Cockpit to load the new versions", "ok")
        : badge("Finished with errors: see the output", "bad");
    return h("div", { class: "panel job-panel" },
        h("div", { class: "panel-title" }, run.title, h("span", { class: "spacer" }), result,
            run.running ? null : h("a", { href: "#/logs", title: "Every run is kept in Logs",
                onclick: e => { e.preventDefault(); state.installRun = null; cockpit.location.go(["logs"]) } }, "Logs"),
            run.running ? null : button("Close", () => { state.installRun = null; render() })),
        h("pre", { class: "install-log", id: "install-log" }, run.output || "Starting…"));
}
function scrollJobLog() {
    const log = document.getElementById?.("install-log");
    if (log && log.scrollHeight - log.scrollTop - log.clientHeight < 80) log.scrollTop = log.scrollHeight;
}
const jobTitle = r => `${ACTION_NAMES[r.action] || r.action}${r.target ? `: ${r.target}` : ""}`;
/* Follow a helper job: wait for it to appear (it starts a moment after systemd-run returns),
   then show its log until it finishes, and its result. */
const jobIds = d => new Set([...(d?.history || []).map(r => r.id), ...(d?.running ? [d.running.id] : [])]);
async function followJob(title, before = null, known = null) {
    if (state.installRun?.running) return;
    const run = state.installRun = { title, output: "", running: true, ok: null, doneText: "Finished", job: known?.id || null };
    render();
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const started = Date.now();
    try {
        while (state.installRun === run) {
            const d = await SYS.status();
            state.data = d;
            if (!run.job) {
                /* The new job is the record that wasn't there before it was started: no clocks compared. */
                const fresh = [...(d.running ? [d.running] : []), ...(d.history || [])].find(r => !before || !before.has(r.id));
                if (fresh) run.job = fresh.id;
                else if (Date.now() - started > 30000) throw new Error("The job didn't start. Its record, if any, is under Logs.");
            }
            if (run.job) {
                try { run.output = await SYS.log(run.job) } catch { /* not written yet */ }
                if (d.running?.id !== run.job) {
                    const done = (d.history || []).find(r => r.id === run.job);
                    run.ok = !done || done.status === "ok";
                    break;
                }
            }
            render(); scrollJobLog();
            await sleep(1500);
        }
    } catch (e) {
        run.ok = false;
        run.output += `\n${e.message}\n`;
    } finally {
        run.running = false;
        if (state.installRun === run) { await refresh(); if (["apps", "plugins"].includes(state.page)) { void loadApps(); if (state.page === "plugins") void loadCockpitPackages() } scrollJobLog() }
    }
}
/* Start a helper job and show its output here. */
async function startJob(action, target, title) {
    let before;
    state.busy = true; render();
    try { before = jobIds(await SYS.status()); await SYS.start(action, target) }
    catch (e) { toast(e.message, true); return }
    finally { state.busy = false }
    void followJob(title || jobTitle({ action, target }), before);
}
/* Other GitHub plugins: repositories the viewer chooses to watch. Saved in this browser
   under the same key as the Media Manager Plugins page, so both show the same list. */
const OTHER_REPOS_KEY = "cockpit-plugins.github-repositories";
const validRepo = value => /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(value) && ![".", ".."].includes(value.split("/")[1]);
function otherRepos() {
    if (state.otherRepos === null) {
        try {
            const saved = JSON.parse(localStorage.getItem(OTHER_REPOS_KEY) || "[]");
            state.otherRepos = Array.isArray(saved) ? saved.filter(v => typeof v === "string" && validRepo(v)) : [];
        } catch { state.otherRepos = [] }
    }
    return state.otherRepos;
}
function saveOtherRepos(list) {
    state.otherRepos = list;
    try { localStorage.setItem(OTHER_REPOS_KEY, JSON.stringify(list)) }
    catch { state.otherStatus = "This browser could not save the list; it is kept until the page is closed." }
    render();
}
function addOtherRepo() {
    const hint = "Enter a URL like https://github.com/owner/repository.";
    try {
        let url;
        try { url = new URL(state.otherDraft.trim()) } catch { throw new Error(hint) }
        const repo = url.pathname.replace(/^\/|\/$/g, "").replace(/\/releases$/i, "").replace(/\.git$/i, "");
        if (url.origin !== "https://github.com" || url.username || url.password || !validRepo(repo))
            throw new Error(hint);
        const known = [...SYS.PLUGINS.map(p => p.repo), ...otherRepos()].map(r => r.toLowerCase());
        if (known.includes(repo.toLowerCase())) throw new Error("That repository is already listed.");
        state.otherDraft = "";
        state.otherStatus = `Added ${repo}.`;
        saveOtherRepos([...otherRepos(), repo]);
    } catch (e) {
        state.otherStatus = e.message;
        render();
    }
}
async function checkOtherRepo(repo) {
    state.otherLatest[repo] = { busy: true }; render();
    try { state.otherLatest[repo] = { tag: (await SYS.githubLatest(repo)).tag } }
    catch (e) { state.otherLatest[repo] = { error: e.message } }
    render();
}
function otherPluginsPanel() {
    const repos = otherRepos();
    const input = h("input", { type: "text", value: state.otherDraft, placeholder: "https://github.com/owner/repository",
        "aria-label": "GitHub repository URL", oninput: e => { state.otherDraft = e.target.value },
        onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); addOtherRepo() } } });
    return h("div", { class: "panel" },
        h("div", { class: "panel-title" }, "Other GitHub plugins"),
        h("div", { class: "panel-body" },
            h("div", { class: "row" }, input, button("Add repository", addOtherRepo)),
            h("p", { class: "help" }, "Saved in this browser. Check a repository's latest stable release here, and follow its Releases page for installation instructions. Nothing is installed from these repositories."),
            state.otherStatus ? h("p", { class: "help" }, state.otherStatus) : null),
        repos.length ? h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, h("th", {}, "Repository"), h("th", {}, "Latest release"), h("th", {}, ""))),
            h("tbody", {}, repos.map(repo => {
                const latest = state.otherLatest[repo];
                return h("tr", {},
                    h("td", {}, h("a", { href: `https://github.com/${repo}/releases`, target: "_blank", rel: "noopener noreferrer" }, repo)),
                    h("td", {}, !latest ? h("span", { class: "sub" }, "Not checked") : latest.busy ? "Checking…"
                        : latest.error ? h("span", { class: "sub" }, `Check failed: ${latest.error}`) : latest.tag),
                    h("td", { class: "act" }, h("div", { class: "row tight" },
                        button("Check release", () => checkOtherRepo(repo), { disabled: !!latest?.busy }),
                        button("Remove", () => { state.otherStatus = `Removed ${repo}.`; saveOtherRepos(repos.filter(r => r !== repo)) }, { kind: "danger" }))));
            }))) : null);
}

function pluginsPage() {
    const list = state.plugins?.plugins || [];
    const jump = path => e => { e.preventDefault(); cockpit.jump(path) };
    const canInstall = state.plugins?.installAll;
    const busy = Boolean(state.installRun?.running);
    const row = p => {
        const latest = state.pluginLatest[p.id];
        const cmp = p.version && latest?.tag ? SYS.compareVersions(p.version.replace(/-local$/, ""), latest.tag) : null;
        const where = latest?.source === "main" ? " (main branch)" : "";
        const latestText = !state.pluginsChecked ? h("span", { class: "sub" }, "Not checked")
            : latest?.error ? h("span", { class: "sub" }, `Check failed: ${latest.error}`)
            : !latest ? h("span", { class: "sub" }, "Not checked")
            : !p.installed ? h("span", {}, `${latest.tag}${where}`)
            : cmp === null ? h("span", {}, `${latest.tag}${where}`)
            : cmp < 0 ? badge(`Update available: ${latest.tag}${where}`, "warn")
            : cmp === 0 ? badge(`Up to date (${latest.tag})`, "ok") : h("span", {}, `${latest.tag} (installed is newer)`);
        const detail = state.pluginsChecked && latest && !latest.error
            ? h("div", { class: "sub" }, `Release ${latest.release || "none"} · main branch ${latest.main || "unknown"}`) : null;
        let action = null;
        if (canInstall) {
            const controls = [];
            if (p.installed && p.open) controls.push(h("a", { class: "btn", href: p.open, onclick: jump(p.open) }, "Open"));
            if (!p.installed || cmp === -1)
                controls.push(button(p.installed ? "Update" : "Install", () => runInstallAll(p.installer, p.installed ? "Update" : "Install"),
                    { kind: "primary", disabled: state.admin !== true || busy }));
            if (p.installed)
                controls.push(button("Remove", () => runInstallAll(p.installer, "Remove", true),
                    { kind: "danger", disabled: state.admin !== true || busy }));
            action = h("div", { class: "row-actions" }, ...controls);
        } else if (!p.installed) action = h("a", { href: `https://github.com/${p.repo}/releases`, target: "_blank", rel: "noopener noreferrer" }, "Get it on GitHub");
        else action = h("a", { href: p.open, onclick: jump(p.open) }, `Open ${p.name}`);
        return h("tr", {},
            h("td", {}, h("div", { class: "name" }, p.name),
                h("div", { class: "sub" }, h("a", { href: `https://github.com/${p.repo}`, target: "_blank", rel: "noopener noreferrer" }, p.repo))),
            h("td", {}, p.installed ? badge(p.version || "Version unknown", p.version ? "" : "warn") : h("span", { class: "sub" }, "Not installed")),
            h("td", {}, latestText, detail),
            h("td", { class: "act" }, action));
    };
    // Installed plugins with a newer version on GitHub (missing ones have their own Install).
    const outdated = list.filter(p => {
        const latest = state.pluginLatest[p.id];
        return p.installed && p.version && latest?.tag && SYS.compareVersions(p.version.replace(/-local$/, ""), latest.tag) < 0;
    }).length;
    return [title("Plugins", "Cockpit plugins: this collection's from GitHub, Cockpit's Files, and any other plugin installed from a package, with their newest versions."),
        state.pluginsError ? banner("bad", `Could not list installed plugins: ${state.pluginsError}`) : null,
        installRunPanel(),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, "Installed plugins", h("span", { class: "spacer" }),
                button(state.pluginsBusy ? "Checking…" : "Check for updates", checkPluginReleases, { disabled: state.pluginsBusy || busy }),
                canInstall && outdated > 0 ? button(`Update all (${outdated})`, () => runInstallAll(null, "Update all"),
                    { kind: "primary", disabled: state.admin !== true || busy }) : null),
            !state.plugins && !state.pluginsError ? h("div", { class: "panel-body" }, "Loading…")
                : h("table", { class: "grid" },
                    h("thead", {}, h("tr", {}, h("th", {}, "Plugin"), h("th", {}, "Installed"), h("th", {}, "Latest"), h("th", {}, ""))),
                    h("tbody", {}, list.map(row), extraPluginRows(busy))),
            h("div", { class: "panel-body" }, h("p", { class: "help" }, "Plugins from Ubuntu packages (Files, and any other Cockpit plugin found installed) are installed and updated with apt, and Package Updates keeps them up to date too; reload Cockpit afterwards. "
                + "Install, Update, Update all and Remove run the installer as an administrator, and every run's output is kept in Logs: it installs each plugin's latest release, or its main branch when that is newer, keeps settings and data, and moves aside older per-account copies that would hide a system-wide install. Remove keeps settings and data too. Release checksums come from the same repository as the release, so they are not independent signatures: only update from repositories you trust."))),
        cockpitPagesPanel(),
        otherPluginsPanel(),
        state.plugins && !canInstall
            ? banner("info", "To update plugins from this page, run the installer once on the server: curl -fsSL https://raw.githubusercontent.com/rzv1dk/cockpit-updates/main/install-all.sh | sudo sh -s -- --user YOUR-NAME. It installs the Update all helper at ", SYS.INSTALL_ALL, ".") : null,
        state.admin !== true && canInstall ? banner("warn", "Turn on administrative access in Cockpit's top bar to install updates.") : null];
}

const pages = { overview, updates, apps: appsPage, release, schedule: schedulePage, logs: logsPage, tasks: () => movedPage("tasks"), webhooks: () => movedPage("webhooks"), firewall: firewallMovedPage, plugins: pluginsPage, settings: settingsPage };
/* Overview stands alone at the top, as in Storage Console and Cloud Sync. */
const NAV = [[null, ["overview"]], ["Updates", ["updates", "apps", "release", "schedule"]], ["System", ["logs", "plugins", "settings"]]];
const labels = { overview: "Overview", updates: "Package Updates", apps: "Apps", release: "Release Upgrade", schedule: "Automatic Updates", logs: "Logs", tasks: "Scheduled tasks", webhooks: "Webhooks", firewall: "Firewall", plugins: "Plugins", settings: "Settings" };
function render() {
    const root = document.getElementById("app");
    if (!root) return;
    let body;
    if (state.page === "plugins") body = pluginsPage();
    else if (state.admin === false) body = Kit.lockScreen("Updates", "installs packages and changes system settings");
    else if (state.admin !== true) body = h("p", {}, "Loading…");
    else if (!state.data) body = [title("Updates", "Loading system information."), state.error ? banner("bad", state.error) : h("p", {}, "Loading…")];
    else {
        const page = [(pages[state.page] || overview)(state.data)].flat();
        body = [state.error ? banner("bad", state.error) : null, page[0], installRunPanel(), ...page.slice(1)];
    }
    root.replaceChildren(
        h("header", { class: "topbar" }, h("div", { class: "brand", title: `Updates ${VERSION_LABEL}` },
            h("span", { class: "logo" }, icon("logo")), "Updates", h("span", { class: "sub" }, `v${VERSION_LABEL}`), typeof PluginUpdate === "undefined" || state.admin !== true ? null : PluginUpdate.badge({ name: "Updates", repo: "rzv1dk/cockpit-updates", installer: "updates", version: VERSION, versionFile: "VERSION" })),
            h("span", { class: "spacer" }),
            state.admin === false
                ? h("span", { class: "chip warn", title: "Turn on administrative access in Cockpit's top bar" }, icon("lock"), "Limited access")
                : state.admin ? h("span", { class: "chip" }, icon("shield"), "Administrator") : null,
            iconBtn("refresh", "Reload", refresh)),
        h("div", { class: "main" },
            h("nav", { class: "sidebar" }, NAV.map(([section, ids]) => [
                section ? h("div", { class: "sec" }, section) : null,
                ids.map(id => h("a", { class: state.page === id ? "active" : "", href: `#/${id}`,
                    onclick: e => { e.preventDefault(); cockpit.location.go([id]) } }, icon(id), h("span", {}, labels[id])))])),
            h("main", { class: "content" }, body)));
}
function route() {
    const p = cockpit.location.path[0];
    state.page = pages[p] ? p : "overview";
    render();
    if (state.page === "plugins" && !state.plugins) void loadPlugins();
    // Check GitHub for newer versions whenever the Plugins page is opened.
    if (state.page === "plugins" && !state.pluginsBusy) void checkPluginReleases();
    if (state.page === "plugins" && state.admin === true) void loadCockpitPages();
    if (state.page === "overview" && state.admin === true) void loadTasks();
    if (state.page === "logs" && state.admin === true) void loadFeed();
}
function watchSuperuser() {
    try {
        const proxy = cockpit.dbus(null, { bus: "internal" }).proxy("cockpit.Superuser", "/superuser");
        const update = () => {
            const before = state.admin;
            state.admin = proxy.Current === "init" ? null : proxy.Current !== "none";
            if (before !== state.admin) {
                if (state.admin !== true) Object.assign(state, { data: null, feed: null, tasks: null, notify: null, cockpitPages: null });
                refresh();
                if (state.page === "plugins") state.admin === true ? void loadCockpitPages() : (state.cockpitPages = null);
                if (state.page === "overview") state.admin === true ? void loadTasks() : (state.tasks = null);
                if (state.page === "logs") state.admin === true ? void loadFeed() : (state.feed = null);
            }
        };
        proxy.wait(update); proxy.addEventListener("changed", update);
    } catch (_) { state.admin = false; render() }
}
document.addEventListener("DOMContentLoaded", () => {
    let style = "auto";
    try { style = localStorage.getItem("shell:style") || "auto" } catch (_) {}
    document.documentElement.classList.toggle("dark", style === "dark" || (style === "auto" && matchMedia("(prefers-color-scheme: dark)").matches));
    cockpit.addEventListener("locationchanged", route);
    route(); watchSuperuser();
});
