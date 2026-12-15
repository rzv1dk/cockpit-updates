"use strict";

const VERSION = "0.5.0";
const VERSION_LABEL = VERSION;
function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") el.className = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "value") el.value = v;
        else if (k === "checked" || k === "disabled") el[k] = !!v;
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
    webRedirect: null, webRedirectError: "", webRedirectBusy: false,
    feed: null, feedError: "", feedBusy: false, feedSource: "all", feedLevel: "warning", feedHours: 24, feedSearch: "", feedOpen: "", feedShown: 200,
    fw: null, fwError: "", fwBusy: false, fwDirection: "inbound", fwSearch: "", fwWorking: false,
    hooks: null, hooksError: "", hooksBusy: false, hookOutput: null, hookWorking: "",
    tasks: null, tasksError: "", tasksBusy: false, taskFilter: "all", taskSearch: "", taskOutput: null, taskWorking: "",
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
        if (state.page === "settings" && state.data.version === VERSION) loadWebRedirect();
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
async function action(fn, message) {
    state.busy = true; render();
    try { await fn(); if (message) toast(message) }
    catch (e) { toast(e.message, true) }
    finally {
        state.busy = false;
        await refresh();
        setTimeout(refresh, 1500);
    }
}
function confirmStart(kind) {
    const update = kind === "update";
    const message = update
        ? "Refresh package indexes with apt-get update? This downloads repository metadata but does not install package upgrades."
        : "Install available package updates with apt-get upgrade? New dependencies may be installed, package removals are blocked, and existing configuration files are kept where possible. Package scripts can restart services. This action does not itself request a reboot.";
    modal(update ? "Refresh package lists" : "Install package updates", h("p", {}, message), update ? "Refresh" : "Install updates",
        () => action(() => SYS.start(kind), update ? "Package list refresh started." : "Package upgrade started."));
}
function preflightStart() {
    modal("Release upgrade preflight", [
        h("p", {}, "Check package and dpkg state, root free space, held packages and the next release offered by Ubuntu. This does not perform the release upgrade."),
        h("p", {}, "The check refreshes APT package indexes, contacts Ubuntu and can take several minutes. It cannot verify your backup."),
    ], "Run preflight", () => action(() => SYS.start("preflight"), "Preflight started; see Logs for details."));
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
        await SYS.start("release", target);
        toast("Release upgrade started. Monitor the log and keep console access available.");
        await refresh(); setTimeout(refresh, 1500);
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
function clearLogs() {
    modal("Clear logs and history", h("p", {}, "Permanently delete all Settings plugin log files and their history records? Package settings, schedules and the release preflight are kept. Clearing is refused while an operation is running."),
        "Clear logs", async () => {
            const r = await SYS.clear();
            toast(`Removed ${r.removed} log and history files.`);
            await refresh();
            if (state.page === "logs") await loadFeed();
        });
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
        duplicate ? banner("warn", `Another automatic patch timer is active. Schedules may overlap${state.data?.legacyPatchTimer === "active" ? `, and ${state.data.otherPatcherName || "the other patch job"} may reboot this server` : ""}. The Settings plugin does not disable it.`) : null,
        state.data?.cron !== "active" ? banner("warn", "Cron is not running, so this schedule will not run until cron is started separately.") : null,
    ], "Save schedule", async () => { await SYS.schedule("enable", time.value); toast("Daily schedule saved."); await refresh() });
}
function scheduleDisable() {
    modal("Disable Settings schedule", h("p", {}, "Disable only the Settings plugin schedule? Shared cron and other update timers are unchanged."),
        "Disable schedule", async () => { await SYS.schedule("disable"); toast("Daily schedule disabled."); await refresh() });
}
function title(name, description) {
    return h("div", { class: "page-head" }, h("div", {}, h("h1", {}, name), h("p", {}, description)));
}
function warnings(d) {
    return [
        d && d.version !== VERSION ? banner("bad", `The privileged helper (${d.version || "unknown"}) and web interface (${VERSION}) do not match. Updating operations are disabled until the versions match: update Settings in Plugins.`) : null,
        d?.legacyPatchTimer === "active" ? banner("warn", `${d.otherPatcherName || "Another patch job"} is active. It is separate from the Settings plugin and may reboot this server. Enabling another schedule can duplicate updates.`) : null,
        d?.rebootRequired ? banner("warn", "A package has requested a reboot. The Settings plugin does not reboot automatically for routine package updates.") : null,
        d?.running ? banner("info", `Operation running: ${d.running.action}. Open Logs to review its output.`) : null,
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
        p && p.held ? banner("warn", `${p.held} package${p.held === 1 ? "" : "s"} not upgraded; these may be held back or phased. Review the full APT preview.`) : null,
        p && !p.complete ? banner("warn", "The package list may be incomplete. Use the full preview log before upgrading.") : null,
        p?.checkedAt ? h("p", { class: "sub" }, `Checked ${new Date(p.checkedAt).toLocaleString()}.`) : null,
        h("p", { class: "help" }, "Based on a read-only APT simulation and the currently cached package indexes. Refresh package lists to check newer repository metadata."),
        detail && p?.packages?.length ? h("table", { class: "grid" },
            h("thead", {}, h("tr", {}, h("th", {}, "Package"), h("th", {}, "Installed"), h("th", {}, "Candidate"), h("th", {}, "Action"))),
            h("tbody", {}, p.packages.slice(0, 500).map(pkg => h("tr", {},
                h("td", { class: "mono" }, pkg.name), h("td", {}, pkg.installed || "—"),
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
function overview(d) {
    return [title("Overview", "Patching and release upgrades for Debian and Ubuntu."), warnings(d),
        panel("System", h("p", {}, d.os.name, ` · ${d.os.host}`),
            h("p", {}, "Cron: ", badge(d.cron === "active" ? "Running" : "Not running", d.cron === "active" ? "ok" : "bad"),
                ` · starts at boot: ${d.cronEnabled === "enabled" ? "yes" : "no"}`),
            h("p", {}, "Settings plugin schedule: ", badge(d.schedule.enabled ? `Daily ${d.schedule.time}` : "Disabled", d.schedule.enabled ? "ok" : "")),
            h("p", { class: "help" }, "Routine updates use apt-get upgrade without package removals. Release upgrades are separate and are never scheduled.")),
        tasksSummary(), extractPanel(d), packageSummary(), releaseSummary()];
}
function tasksSummary() {
    const list = state.tasks?.tasks;
    if (!list) return null;
    const failed = list.filter(t => ["failed", "timeout"].includes(t.result));
    const running = list.filter(t => t.result === "running");
    const open = filter => { state.taskFilter = filter; cockpit.location.go(["tasks"]) };
    return panel("Scheduled tasks",
        h("p", {}, failed.length ? badge(`${failed.length} failed`, "bad") : badge("No failures", "ok"),
            ` · ${list.length} tasks`, running.length ? ` · ${running.length} running` : "",
            state.tasks.alerts?.enabled ? " · failure alerts on" : ""),
        failed.length ? h("ul", { class: "failed-tasks" }, failed.slice(0, 5).map(t => h("li", {}, t.name, h("span", { class: "sub" }, " · last run "), whenText(t.last)))) : null,
        h("p", {}, button(failed.length ? "See failed tasks" : "Open Scheduled tasks", () => open(failed.length ? "failed" : "all"))));
}
function updates(d) {
    const osSupported = ["debian", "ubuntu"].includes(d.os.id);
    const supported = osSupported && d.version === VERSION;
    return [title("Package Updates", "Refresh package lists and install available updates."), warnings(d),
        osSupported ? null : banner("bad", "Package operations are available only on Debian and Ubuntu."),
        panel("APT operations", h("div", { class: "row" },
            button("Refresh package lists", () => confirmStart("update"), { disabled: !supported || state.busy || state.packagesBusy || state.releaseBusy || !!d.running }),
            button("Preview available updates", () => action(() => SYS.start("preview"), "Update preview started; see Logs."), { disabled: !supported || state.busy || state.packagesBusy || state.releaseBusy || !!d.running }),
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
                h("p", {}, p.ready && p.fresh ? badge(`Ready for Ubuntu ${p.target}`, "ok") : badge(p.ready ? "Preflight expired" : "Preflight blocked", "bad")),
                (p.errors || []).map(x => h("p", { class: "err" }, x)),
                (p.warnings || []).map(x => h("p", { class: "help" }, x)),
            ] : h("p", { class: "help" }, "No preflight has been run."),
            h("p", {}, button("Start Ubuntu release upgrade", () => releaseStart(d), { kind: "danger solid", disabled: !ready || state.busy || state.packagesBusy || state.releaseBusy || !!d.running })),
            h("p", { class: "help" }, "Only the next release offered by the official tool is supported; reaching a later version may require multiple upgrades. Preflight does not verify backups, predict release-upgrade package removals, validate third-party repositories or guarantee upgrade success."))];
}
function schedulePage(d) {
    return [title("Automatic Updates", "Manage the Settings plugin schedule without changing other schedulers."), warnings(d),
        updateScheduleSummary(d),
        panel("Daily schedule", d.schedule.error ? banner("bad", d.schedule.error) : null,
            h("p", {}, d.schedule.enabled ? `Enabled daily at ${d.schedule.time} (server time).` : "Disabled."),
            h("div", { class: "row mt" },
                button(d.schedule.enabled ? "Change schedule" : "Enable schedule", scheduleEnable, { disabled: d.version !== VERSION || !["debian", "ubuntu"].includes(d.os.id) || state.busy || !!d.schedule.error }),
                d.schedule.enabled ? button("Disable schedule", scheduleDisable, { disabled: d.version !== VERSION || state.busy }) : null),
            h("p", { class: "help" }, "Uses its own /etc/cron.d/cockpit-settings entry. Shared cron and all other update timers are left unchanged. Routine scheduled updates do not intentionally reboot."))];
}
/* ---------- Logs: one timeline of changes made here, the system journal, firewall, sign-ins, packages and task runs ---------- */
const FEED_SOURCES = { all: "All sources", changes: "Changes in Settings", system: "System", firewall: "Firewall", signins: "Sign-ins and sudo",
                       packages: "Packages", tasks: "Scheduled tasks and webhooks" };
const SOURCE_BADGES = { changes: ["Settings", "info"], system: ["System", ""], firewall: ["Firewall", "warn"], signins: ["Sign-in", ""],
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
                    e.source === "firewall" && e.port ? button("Open Firewall", () => cockpit.location.go(["firewall"])) : null,
                    e.source === "tasks" && e.title.startsWith("Webhook") ? button("Open Webhooks", () => cockpit.location.go(["webhooks"])) : null,
                    e.source === "tasks" && e.title.startsWith("Task") ? button("Open Scheduled tasks", () => cockpit.location.go(["tasks"])) : null))) : null];
    };
    return [title("Logs", "One timeline of this server: changes made in Settings, the system journal, the firewall, sign-ins and sudo, package installs, and scheduled task and webhook runs."),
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
            h("p", { class: "help" }, `Times are in the server's time zone${feed?.timezone ? `, ${feed.timezone}` : ""}. Click an entry for the full text. Changes made in Settings are always listed; the level applies to the other sources. The firewall's entries need logging on (Firewall → Settings).`)),
        panel("Settings' own logs",
            h("p", { class: "help" }, "Settings keeps a log file for each change it makes (shown under Changes in Settings). Clearing deletes those files and the history, not the system's logs. It is refused during a running operation. Logs are restricted to administrators and may contain repository URLs or other sensitive system details."),
            h("div", { class: "toolbar" }, button("Clear Settings' logs", clearLogs, { disabled: d.version !== VERSION || !!d.running || state.busy })))];
}
async function loadWebRedirect(action = "status") {
    if (state.webRedirectBusy) {
        if (action !== "status") throw new Error("The redirect status is being refreshed. Try again.");
        return;
    }
    state.webRedirectBusy = true; render();
    try {
        state.webRedirect = await SYS.webRedirect(action);
        state.webRedirectError = "";
    } catch (e) {
        if (action !== "status") throw e;
        state.webRedirectError = e.message;
    } finally {
        state.webRedirectBusy = false; render();
    }
}

function confirmWebRedirect(action) {
    const enable = action === "enable";
    modal(enable ? "Enable standard web ports" : "Disable standard web ports",
        h("p", {}, enable
            ? "Route traffic addressed to this server on ports 80 and 443 to Cockpit. This applies to all local interfaces. Port 9090 will still work."
            : "Remove the redirect on ports 80 and 443. Reconnect using port 9090 if you are on a redirected connection."),
        enable ? "Enable redirect" : "Disable redirect", () => loadWebRedirect(action));
}

function webRedirectPanel(d) {
    const redirect = state.webRedirect;
    const error = state.webRedirectError || redirect?.error;
    const disabled = state.webRedirectBusy || state.busy || d.version !== VERSION;
    return panel("Cockpit web access",
        h("p", {}, "Use Cockpit without adding :9090 to the URL. Traffic on TCP 80 and 443 is redirected to Cockpit; Cockpit handles HTTP-to-HTTPS and keeps using its existing certificate."),
        h("p", {}, redirect ? (redirect.active ? "Redirect active." : redirect.enabled ? "Enabled at boot; redirect is not active." : "Redirect disabled.")
            : d.version === VERSION ? "Checking redirect status…" : "The matching Settings helper is required."),
        error ? banner("bad", error) : null,
        h("div", { class: "row" },
            redirect && !redirect.active && !error ? button(redirect.enabled ? "Restore redirect" : "Enable redirect",
                () => confirmWebRedirect("enable"), { kind: "primary", disabled }) : null,
            redirect?.configured ? button("Disable redirect", () => confirmWebRedirect("disable"), { disabled }) : null));
}

function settingsPage(d) {
    const stale = d.version && d.version !== VERSION;
    return [title("Settings", "Cockpit web access and version information."), warnings(d), webRedirectPanel(d),
        panel("Settings web interface and helper",
            h("p", {}, `Interface version: ${VERSION_LABEL} · Helper version: ${d.version || "unknown"}`),
            stale ? banner("warn", "The interface and helper versions differ. Update Settings in Plugins to bring them back in step.") : null,
            h("p", { class: "help" }, "Settings is installed, updated and removed in ",
                h("a", { href: "#/plugins", onclick: e => { e.preventDefault(); cockpit.location.go(["plugins"]) } }, "Plugins"),
                ", with the other plugins."))];
}
/* ---------- Scheduled tasks ---------- */
const TASK_FILTERS = { all: "All", here: "Created here", plugins: "Plugins", accounts: "Accounts", system: "System", failed: "Failed", paused: "Disabled" };
const accountTask = t => t.kind === "usertimer" || String(t.source || "").startsWith("crontab of ");
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
async function loadTasks() {
    if (state.tasksBusy) return;
    state.tasksBusy = true; render();
    try { state.tasks = await SYS.tasks(); state.tasksError = "" }
    catch (e) { state.tasksError = e.message }
    finally { state.tasksBusy = false; render() }
}
/* Times are shown in the server's time zone, the one its schedules use. */
function serverZone() {
    const zone = state.tasks?.timezone || state.hooks?.timezone;
    try { if (zone) { new Intl.DateTimeFormat([], { timeZone: zone }); return zone } } catch (_) { /* unknown to this browser */ }
    return undefined;
}
function zoneDay(date, timeZone) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(date).map(x => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
}
const whenText = seconds => {
    if (!seconds) return "—";
    const timeZone = serverZone(), date = new Date(seconds * 1000), today = new Date();
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone });
    const days = Math.round((zoneDay(date, timeZone) - zoneDay(today, timeZone)) / 864e5);
    const sameYear = zoneDay(date, timeZone) && new Date(zoneDay(date, timeZone)).getUTCFullYear() === new Date(zoneDay(today, timeZone)).getUTCFullYear();
    const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
        : date.toLocaleDateString([], { day: "numeric", month: "short", timeZone, ...(sameYear ? {} : { year: "numeric" }) });
    return h("span", { title: date.toLocaleString([], { timeZone, dateStyle: "full", timeStyle: "long" }) }, `${day} ${time}`);
};
const duration = s => s < 1 ? "under 1 s" : s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
const RESULTS = { success: ["Succeeded", "ok"], failed: ["Failed", "bad"], timeout: ["Timed out", "bad"], running: ["Running", "info"],
                  stopped: ["Stopped", "warn"], unknown: ["Unknown", ""] };
const resultBadge = r => RESULTS[r] ? badge(...RESULTS[r]) : null;
function taskMatches(t, f = state.taskFilter, query = state.taskSearch) {
    if (f === "here" && !t.createdHere) return false;
    if (f === "plugins" && !(t.owner && !t.createdHere)) return false;
    if (f === "system" && (t.owner || t.createdHere || accountTask(t))) return false;
    if (f === "accounts" && !accountTask(t)) return false;
    if (f === "failed" && !["failed", "timeout"].includes(t.result)) return false;
    if (f === "paused" && t.enabled) return false;  // disabled here or shipped disabled
    const q = query.trim().toLowerCase();
    return !q || [t.name, t.command, t.user, t.when, t.source, t.owner].some(v => String(v || "").toLowerCase().includes(q));
}
async function taskDo(t, action, run = null) {
    if (action === "delete" && !window.confirm(`Delete "${t.name}"? ${t.kind === "cron" ? "The line is removed from the account's crontab." : "Its timer, service and script are removed."}`)) return;
    if (action === "stop" && !window.confirm(`Stop "${t.name}" now? The run is ended and counted as stopped.`)) return;
    state.taskWorking = `${t.id}:${action}`; render();
    try {
        const result = await SYS.taskAction(action, t.id, run);
        if (action === "output") {
            state.taskOutput = { task: t, ...result };
            requestAnimationFrame(() => document.querySelector(".task-history")?.scrollIntoView({ behavior: "smooth", block: "start" }));
            return;
        }
        toast({ run: `Started ${t.name}. See History for its output.`, pause: `Disabled ${t.name}.`, resume: `Enabled ${t.name}.`,
                delete: `Deleted ${t.name}.`, stop: `Stopped ${t.name}.` }[action]);
        await loadTasks();
    } catch (e) { toast(e.message, true) }
    finally { state.taskWorking = ""; render() }
}
function taskRow(t) {
    const busy = Boolean(state.taskWorking);
    const working = action => state.taskWorking === `${t.id}:${action}`;
    const act = (action, label, opts = {}) => button(working(action) ? "Working…" : label, () => void taskDo(t, action), { disabled: busy, ...opts });
    const result = resultBadge(t.result);
    const running = t.result === "running";
    const kindText = { timer: "systemd timer", usertimer: "own systemd timer" }[t.kind];
    return h("tr", { class: t.enabled ? "" : "paused" },
        h("td", {}, h("div", { class: "name" }, t.name),
            h("div", { class: "sub mono", title: t.command }, t.command ? t.command.split("\n")[0].slice(0, 120) : ""),
            t.scripts?.length ? h("div", { class: "sub", title: t.scripts.join("\n") },
                `${t.anacron ? "Run by anacron: " : "Runs "}${t.scripts.length} script${t.scripts.length === 1 ? "" : "s"}: ${t.scripts.join(", ")}`) : null,
            h("div", { class: "sub" }, t.owner ? (t.link ? h("a", { href: t.link, onclick: e => { e.preventDefault(); t.link.startsWith("#")
                ? cockpit.location.go([t.link.slice(2)]) : cockpit.jump(t.link) } }, `Managed by ${t.owner}`) : `Managed by ${t.owner}`) : t.source)),
        h("td", {}, t.when, h("div", { class: "sub" }, kindText || h("span", {}, "cron ", h("span", { class: "mono" }, t.schedule)), ` · as ${t.user}`)),
        h("td", {}, h("div", {}, h("span", { class: "sub" }, "Next "), t.enabled ? whenText(t.next) : badge("Disabled", t.paused ? "warn" : "")),
            h("div", {}, h("span", { class: "sub" }, "Last "), whenText(t.last))),
        h("td", {}, result || h("span", { class: "sub" }, "—")),
        h("td", { class: "act" }, h("div", { class: "row-actions task-actions" },
            running && t.can.stop ? act("stop", "Stop", { kind: "danger" }) : t.can.run ? act("run", "Run now", { disabled: busy || running }) : slot("Run now"),
            t.can.pause ? act(t.enabled ? "pause" : "resume", t.enabled ? "Disable" : "Enable") : slot("Disable"),
            t.can.output ? act("output", "History") : slot("History"),
            t.can.edit ? button(t.scheduleOnly ? "Schedule" : "Edit", () => taskEditor(t), { disabled: busy, title: t.scheduleOnly ? "Change when this package's timer runs" : "" }) : slot("Schedule"),
            t.can.delete ? act("delete", "Delete", { kind: "danger" }) : slot("Delete"))));
}
function tasksPage() {
    const data = state.tasks;
    const list = (data?.tasks || []).filter(t => taskMatches(t))
        .sort((a, b) => (b.createdHere - a.createdHere) || ((a.next || 9e12) - (b.next || 9e12)) || a.name.localeCompare(b.name));
    const counts = Object.fromEntries(Object.keys(TASK_FILTERS).map(f => [f, (data?.tasks || []).filter(t => taskMatches(t, f, "")).length]));
    const out = state.taskOutput;
    return [
        title("Scheduled tasks", "Every systemd timer and cron job on this server, the plugins' schedules among them. Run, pause, see output, and create your own."),
        data?.timezone ? h("p", { class: "help zone-note" }, `Schedules and times are in the server's time zone, ${data.timezone}.`) : null,
        state.tasksError ? banner("bad", state.tasksError) : null,
        data && !data.systemd ? banner("warn", "systemd isn't running here, so only cron jobs are listed and new tasks can't be created.") : null,
        panel("Tasks",
            h("div", { class: "toolbar task-toolbar" },
                h("div", { class: "seg", role: "group", "aria-label": "Show" }, Object.entries(TASK_FILTERS).map(([key, label]) =>
                    h("button", { type: "button", class: `btn ${state.taskFilter === key ? "on" : ""}`, "aria-pressed": String(state.taskFilter === key),
                        onclick: () => { state.taskFilter = key; render() } }, `${label} (${counts[key] ?? 0})`))),
                h("input", { type: "search", placeholder: "Search tasks", value: state.taskSearch, "aria-label": "Search tasks",
                    oninput: e => { state.taskSearch = e.target.value; const at = e.target.selectionStart; render();
                        const box = document.querySelector(".task-toolbar input"); box?.focus(); box?.setSelectionRange(at, at) } }),
                h("span", { class: "spacer" }),
                button(state.tasksBusy ? "Loading…" : "Refresh", () => void loadTasks(), { disabled: state.tasksBusy }),
                button("New task", () => taskEditor(null), { kind: "primary", disabled: !data?.systemd })),
            !data ? h("p", {}, state.tasksBusy ? "Loading scheduled tasks…" : "")
                : list.length ? h("table", { class: "grid task-table" },
                    h("colgroup", {}, h("col"), h("col", { class: "c-when" }), h("col", { class: "c-runs" }), h("col", { class: "c-status" }), h("col", { class: "c-act" })),
                    h("thead", {}, h("tr", {}, h("th", {}, "Task"), h("th", {}, "Schedule"), h("th", {}, "Runs"), h("th", {}, "Last status"), h("th", {}, ""))),
                    h("tbody", {}, list.map(taskRow)))
                : h("p", { class: "empty" }, "No scheduled tasks match.")),
        out ? taskHistory(out) : null,
        alertsPanel(),
        h("p", { class: "help" }, "Tasks from packages, plugins and accounts' own systemd can be run, stopped, enabled and disabled here; plugins' tasks are changed on their own pages. New tasks are systemd timers: their command is kept in /etc/cockpit-settings/tasks and their output in the system journal. Disabled cron jobs in an account's crontab are kept as comments starting with #cockpit-paused#."),
    ];
}

/* A task's last runs, and the output of one of them. */
function taskHistory(out) {
    const t = out.task;
    const pick = run => void taskDo(t, "output", run.id);
    return h("div", { class: "task-history" }, panel(`History: ${t.name}`,
        out.runs?.length ? h("table", { class: "grid run-table" },
            h("thead", {}, h("tr", {}, h("th", {}, "Started"), h("th", {}, "Took"), h("th", {}, "Result"), h("th", {}, "Exit code"), h("th", {}, ""))),
            h("tbody", {}, out.runs.map(r => h("tr", { class: r.id === out.run ? "chosen" : "" },
                h("td", {}, whenText(r.start)), h("td", {}, r.result === "running" ? "—" : duration(r.end - r.start)),
                h("td", {}, resultBadge(r.result)), h("td", { class: "mono" }, r.exit ?? "—"),
                h("td", { class: "act" }, r.id === out.run ? h("span", { class: "sub" }, "Shown below") : button("Show output", () => pick(r))))))) : null,
        h("p", { class: "help" }, out.unit ? `Output from the system journal for ${out.unit}${out.runs?.length ? " (this run)" : ""}, newest last, up to 300 lines. The last ${out.runs?.length || 0} runs are listed.` : ""),
        h("pre", { class: "install-log task-output" }, out.text),
        h("div", { class: "toolbar" }, button("Refresh", () => void taskDo(t, "output")),
            button("Close", () => { state.taskOutput = null; render() }))));
}

/* Optional alerts: a message to a push service (such as ntfy) when a task fails. */
function alertsPanel() {
    const a = state.tasks?.alerts;
    if (!a || !state.tasks.systemd) return null;
    const enabled = h("input", { type: "checkbox", checked: a.enabled });
    const url = h("input", { type: "text", value: a.url, placeholder: "https://ntfy.sh/your-private-topic", "aria-label": "Send alerts to" });
    const token = h("input", { type: "password", placeholder: a.hasToken ? "Saved (leave blank to keep)" : "Optional", "aria-label": "Access token", autocomplete: "off" });
    const save = async (test) => {
        state.alertsBusy = true; render();
        try {
            await SYS.alertsSave({ enabled: enabled.checked, url: url.value.trim(), ...(token.value ? { token: token.value } : {}) });
            if (test) { await SYS.alertsTest(); toast("Test alert sent. Check your phone or alert service.") }
            else toast(enabled.checked ? "Failure alerts are on." : "Failure alerts are off.");
            await loadTasks();
        } catch (e) { toast(e.message, true) }
        finally { state.alertsBusy = false; render() }
    };
    return panel("Failure alerts",
        h("p", { class: "help" }, "Every 10 minutes, Settings checks for tasks whose last run failed or timed out since the last check, and sends one message for each to the address below, for example an ntfy topic (the ntfy app shows it on your phone). Choose a hard-to-guess topic name: anyone who knows it can read the messages."),
        h("div", { class: "form" },
            h("div", { class: "frow" }, h("label", { class: "lbl" }, ""), h("div", { class: "ctl" }, h("label", { class: "check" }, enabled, " Send an alert when a task fails"))),
            h("div", { class: "frow" }, h("label", { class: "lbl" }, "Send alerts to"), h("div", { class: "ctl" }, url)),
            h("div", { class: "frow" }, h("label", { class: "lbl" }, "Access token"), h("div", { class: "ctl" }, token,
                h("span", { class: "help" }, "Only if the service needs one; sent as a Bearer token.")))),
        h("div", { class: "toolbar" }, button(state.alertsBusy ? "Saving…" : "Save", () => void save(false), { kind: "primary", disabled: state.alertsBusy }),
            button("Save and send a test", () => void save(true), { disabled: state.alertsBusy })));
}

const TASK_TEMPLATES = {
    backup: { label: "Back up a folder", name: "backup-folder", description: "Copy a folder to a backup location",
        command: "# Copies new and changed files; --delete removes files deleted from the source.\nrsync -a --delete /srv/data/ /mnt/backup/data/",
        schedule: { kind: "daily", time: "02:00" }, timeLimit: 360 },
    cleanup: { label: "Delete old files", name: "delete-old-files", description: "Delete files older than 30 days",
        command: "# Change the folder and the number of days first.\nfind /srv/downloads -type f -mtime +30 -delete",
        schedule: { kind: "weekly", time: "03:00", days: ["Sun"] }, timeLimit: 60 },
    docker: { label: "Update Docker Compose containers", name: "update-containers", description: "Pull new images and restart containers",
        command: "docker compose pull\ndocker compose up -d\ndocker image prune -f", workdir: "/srv/compose",
        schedule: { kind: "weekly", time: "04:00", days: ["Mon"] }, timeLimit: 60 },
    restart: { label: "Restart a service", name: "restart-service", description: "Restart a service",
        command: "systemctl restart SERVICE-NAME", schedule: { kind: "daily", time: "05:00" }, timeLimit: 15 },
};

/* A package timer: only its schedule changes, through a systemd override that package upgrades keep. */
function scheduleEditor(t) {
    const picker = schedulePicker(t.schedule);
    const randomDelay = h("select", { "aria-label": "Random delay" }, [[0, "None"], [1, "Up to 1 minute"], [5, "Up to 5 minutes"], [15, "Up to 15 minutes"], [30, "Up to 30 minutes"], [60, "Up to 1 hour"]]
        .map(([v, l]) => h("option", { value: v, selected: v === (t.randomDelay || 0) }, l)));
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const form = h("div", { class: "form" },
        row("Task", h("span", {}, t.name), h("span", { class: "help mono" }, t.unit)),
        row("Now", h("span", {}, t.when), t.customized ? h("span", { class: "help" }, "Changed here; the package's own schedule is kept underneath.") : null),
        row("How often", picker.kind), ...picker.rows, row("", picker.preview),
        row("Random delay", randomDelay),
        t.customized ? row("", h("div", { class: "toolbar" }, button("Restore the package's schedule", async () => {
            try { await SYS.taskAction("restore", t.id); toast(`Restored the package's schedule of ${t.name}.`); document.querySelector(".overlay")?.remove(); await loadTasks() }
            catch (e) { toast(e.message, true) }
        }))) : null,
        h("p", { class: "full help" }, "The new schedule is saved as a systemd override (", h("span", { class: "mono" }, `/etc/systemd/system/${t.unit}.d/`), "), so package upgrades keep it."));
    picker.show();
    modal(`Change the schedule of ${t.name}`, form, "Save", async () => {
        await SYS.taskSave({ id: t.id, schedule: picker.schedule(), randomDelay: Number(randomDelay.value) });
        toast(`Changed the schedule of ${t.name}.`);
        await loadTasks();
    });
}

/* The schedule part of the task dialogs: how often, with the rows that go with it and a live preview. */
function schedulePicker(current) {
    const kind = h("select", { "aria-label": "How often" },
        [["minutes", "Every few minutes"], ["hours", "Every few hours"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["custom", "Custom (systemd calendar)"]]
            .map(([v, l]) => h("option", { value: v }, l)));
    const every = h("select", { "aria-label": "Every" });
    const minute = h("input", { type: "number", class: "short", min: 0, max: 59, value: 0, "aria-label": "At minute" });
    const at = h("input", { type: "time", class: "short", value: "02:30", "aria-label": "At" });
    const day = h("input", { type: "number", class: "short", min: 1, max: 28, value: 1, "aria-label": "Day of the month" });
    const days = h("div", { class: "days" }, WEEKDAYS.map(d => h("label", { class: "check" }, h("input", { type: "checkbox", value: d, checked: d === "Mon" }), d)));
    const custom = h("input", { type: "text", placeholder: "Mon..Fri 08:00", "aria-label": "Calendar expression" });
    const preview = h("div", { class: "help task-preview", role: "status" });
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const rows = { every: row("Every", every), minute: row("At minute", minute), at: row("At", at), days: row("On", days),
        day: row("Day of the month", day, h("span", { class: "help" }, "1 to 28, so it runs every month.")),
        custom: row("Calendar", custom, h("span", { class: "help" }, "A systemd OnCalendar expression, such as Mon..Fri 08:00 or *-*-* 04:00.")) };
    function schedule() {
        const k = kind.value;
        if (k === "minutes") return { kind: k, every: Number(every.value) };
        if (k === "hours") return { kind: k, every: Number(every.value), minute: Number(minute.value) };
        if (k === "daily") return { kind: k, time: at.value };
        if (k === "weekly") return { kind: k, time: at.value, days: [...days.querySelectorAll("input:checked")].map(i => i.value) };
        if (k === "monthly") return { kind: k, time: at.value, day: Number(day.value) };
        return { kind: k, calendar: custom.value };
    }
    let timer = null;
    function refresh() {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            try {
                const p = await SYS.taskPreview({ schedule: schedule() });
                preview.classList.remove("bad");
                preview.replaceChildren(h("strong", {}, p.when), h("br"), `Next: ${p.next.join(", ") || "never"}`);
            } catch (e) { preview.classList.add("bad"); preview.textContent = e.message }
        }, 300);
    }
    function show() {
        const k = kind.value;
        const options = k === "minutes" ? [5, 10, 15, 20, 30] : [1, 2, 3, 4, 6, 8, 12];
        if (k === "minutes" || k === "hours") {
            const keep = every.value;
            every.replaceChildren(...options.map(n => h("option", { value: n }, k === "minutes" ? `${n} minutes` : n === 1 ? "hour" : `${n} hours`)));
            if (options.map(String).includes(keep)) every.value = keep;
        }
        rows.every.hidden = !["minutes", "hours"].includes(k);
        rows.minute.hidden = k !== "hours";
        rows.at.hidden = !["daily", "weekly", "monthly"].includes(k);
        rows.days.hidden = k !== "weekly";
        rows.day.hidden = k !== "monthly";
        rows.custom.hidden = k !== "custom";
        refresh();
    }
    const c = current || "";
    let m;
    if ((m = c.match(/^\*-\*-\* \*:00\/(\d+):00$/))) { kind.value = "minutes"; show(); every.value = String(Number(m[1])) }
    else if ((m = c.match(/^\*-\*-\* 00\/(\d+):(\d\d):00$/))) { kind.value = "hours"; show(); every.value = String(Number(m[1])); minute.value = Number(m[2]) }
    else if ((m = c.match(/^\*-\*-\* (\d\d:\d\d):00$/))) { kind.value = "daily"; at.value = m[1] }
    else if ((m = c.match(/^([A-Z][a-z]{2}(?:,[A-Z][a-z]{2})*) \*-\*-\* (\d\d:\d\d):00$/))) {
        kind.value = "weekly"; at.value = m[2]; days.querySelectorAll("input").forEach(i => { i.checked = m[1].split(",").includes(i.value) }) }
    else if ((m = c.match(/^\*-\*-(\d\d) (\d\d:\d\d):00$/))) { kind.value = "monthly"; day.value = Number(m[1]); at.value = m[2] }
    else if (c && !/[=;]/.test(c)) { kind.value = "custom"; custom.value = c }
    else kind.value = "daily";
    for (const control of [every, minute, at, day, custom]) control.addEventListener("input", refresh);
    kind.addEventListener("change", show);
    days.addEventListener("change", refresh);
    return { kind, rows: Object.values(rows), preview, schedule, show };
}

/* The New task / Edit dialog. */
function taskEditor(t) {
    if (t?.scheduleOnly) return scheduleEditor(t);
    const cron = t?.kind === "cron";
    const accounts = state.tasks?.accounts || ["root"];
    const input = (attrs) => h("input", { type: "text", ...attrs });
    const name = input({ value: t ? (t.unit || "").replace(/^cockpit-task-|\.timer$/g, "") : "", placeholder: "nightly-backup", maxlength: 40,
        disabled: Boolean(t), "aria-label": "Name", pattern: "[a-z0-9][a-z0-9\\-]*" });
    const description = input({ value: t?.description || "", maxlength: 200, placeholder: "What it does", "aria-label": "Description" });
    const user = h("select", { "aria-label": "Run as" }, accounts.map(a => h("option", { value: a, selected: (t?.user || "root") === a }, a)));
    const command = h("textarea", { rows: cron ? 2 : 6, class: "mono", placeholder: cron ? "" : "#!/bin/sh lines, for example:\nrsync -a /srv/data /mnt/backup/", "aria-label": "Command" }, t?.command || "");
    const preview = h("div", { class: "help task-preview", role: "status" });
    const kind = h("select", { "aria-label": "How often" },
        [["minutes", "Every few minutes"], ["hours", "Every few hours"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["custom", "Custom (systemd calendar)"]]
            .map(([v, l]) => h("option", { value: v }, l)));
    const every = h("select", { "aria-label": "Every" });
    const minute = input({ type: "number", class: "short", min: 0, max: 59, value: 0, "aria-label": "At minute" });
    const at = input({ type: "time", class: "short", value: "02:30", "aria-label": "At" });
    const day = input({ type: "number", class: "short", min: 1, max: 28, value: 1, "aria-label": "Day of the month" });
    const days = h("div", { class: "days" }, WEEKDAYS.map(d => h("label", { class: "check" }, h("input", { type: "checkbox", value: d, checked: d === "Mon" }), d)));
    const custom = input({ placeholder: "Mon..Fri 08:00", "aria-label": "Calendar expression" });
    const cronExpr = input({ class: "mono", value: t?.schedule || "", placeholder: "30 2 * * *", "aria-label": "Cron schedule" });
    const catchUp = h("input", { type: "checkbox", checked: t ? t.persistent : true });
    const enabled = h("input", { type: "checkbox", checked: t ? t.enabled : true });
    const opts = t?.options || {};
    const choose = (values, current, label) => h("select", { "aria-label": label }, values.map(([v, l]) => h("option", { value: v, selected: v === current }, l)));
    const timeLimit = choose([[0, "No limit"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [360, "6 hours"], [720, "12 hours"], [1440, "24 hours"]], opts.timeLimit || 0, "Stop after");
    const randomDelay = choose([[0, "None"], [1, "Up to 1 minute"], [5, "Up to 5 minutes"], [15, "Up to 15 minutes"], [30, "Up to 30 minutes"], [60, "Up to 1 hour"]], opts.randomDelay || 0, "Random delay");
    const workdir = input({ value: opts.workdir || "", placeholder: "The account's home folder", "aria-label": "Working folder" });
    const env = h("textarea", { rows: 3, class: "mono", placeholder: "NAME=value, one per line", "aria-label": "Environment variables" }, (opts.env || []).join("\n"));
    const template = h("select", { "aria-label": "Start from" }, [["", "Blank task"], ...Object.entries(TASK_TEMPLATES).map(([k, v]) => [k, v.label])]
        .map(([v, l]) => h("option", { value: v }, l)));
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const rows = {
        every: row("Every", every), minute: row("At minute", minute), at: row("At", at),
        days: row("On", days), day: row("Day of the month", day, h("span", { class: "help" }, "1 to 28, so it runs every month.")),
        custom: row("Calendar", custom, h("span", { class: "help" }, "A systemd OnCalendar expression, such as Mon..Fri 08:00 or *-*-* 04:00.")),
    };
    function schedule() {
        const k = kind.value;
        if (k === "minutes") return { kind: k, every: Number(every.value) };
        if (k === "hours") return { kind: k, every: Number(every.value), minute: Number(minute.value) };
        if (k === "daily") return { kind: k, time: at.value };
        if (k === "weekly") return { kind: k, time: at.value, days: [...days.querySelectorAll("input:checked")].map(i => i.value) };
        if (k === "monthly") return { kind: k, time: at.value, day: Number(day.value) };
        return { kind: k, calendar: custom.value };
    }
    function show() {
        const k = kind.value;
        const options = k === "minutes" ? [5, 10, 15, 20, 30] : [1, 2, 3, 4, 6, 8, 12];
        if (k === "minutes" || k === "hours") {
            const keep = every.value;
            every.replaceChildren(...options.map(n => h("option", { value: n }, k === "minutes" ? `${n} minutes` : n === 1 ? "hour" : `${n} hours`)));
            if (options.map(String).includes(keep)) every.value = keep;
        }
        rows.every.hidden = !["minutes", "hours"].includes(k);
        rows.minute.hidden = k !== "hours";
        rows.at.hidden = !["daily", "weekly", "monthly"].includes(k);
        rows.days.hidden = k !== "weekly";
        rows.day.hidden = k !== "monthly";
        rows.custom.hidden = k !== "custom";
        void refreshPreview();
    }
    let previewTimer = null;
    function refreshPreview() {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(async () => {
            try {
                const p = await SYS.taskPreview(cron ? { cron: cronExpr.value } : { schedule: schedule() });
                preview.classList.remove("bad");
                preview.replaceChildren(h("strong", {}, p.when), h("br"), `Next: ${p.next.join(", ") || "never"}`);
            } catch (e) { preview.classList.add("bad"); preview.textContent = e.message }
        }, 300);
    }
    // Start from the task's own schedule when it is one the picker makes.
    if (t && !cron) {
        const c = t.schedule;
        let m;
        if ((m = c.match(/^\*-\*-\* \*:00\/(\d+):00$/))) { kind.value = "minutes"; show(); every.value = String(Number(m[1])) }
        else if ((m = c.match(/^\*-\*-\* 00\/(\d+):(\d\d):00$/))) { kind.value = "hours"; show(); every.value = String(Number(m[1])); minute.value = Number(m[2]) }
        else if ((m = c.match(/^\*-\*-\* (\d\d:\d\d):00$/))) { kind.value = "daily"; at.value = m[1] }
        else if ((m = c.match(/^([A-Z][a-z]{2}(?:,[A-Z][a-z]{2})*) \*-\*-\* (\d\d:\d\d):00$/))) {
            kind.value = "weekly"; at.value = m[2]; days.querySelectorAll("input").forEach(i => { i.checked = m[1].split(",").includes(i.value) }) }
        else if ((m = c.match(/^\*-\*-(\d\d) (\d\d:\d\d):00$/))) { kind.value = "monthly"; day.value = Number(m[1]); at.value = m[2] }
        else { kind.value = "custom"; custom.value = c }
    } else if (!t) kind.value = "daily";
    for (const control of [kind, every, minute, at, day, custom, cronExpr]) control.addEventListener("input", () => kind === control ? show() : void refreshPreview());
    kind.addEventListener("change", show);
    template.addEventListener("change", () => {
        const x = TASK_TEMPLATES[template.value];
        if (!x) return;
        name.value = x.name; description.value = x.description; command.value = x.command;
        kind.value = x.schedule.kind; at.value = x.schedule.time || at.value;
        days.querySelectorAll("input").forEach(i => { i.checked = (x.schedule.days || ["Mon"]).includes(i.value) });
        timeLimit.value = String(x.timeLimit || 0); workdir.value = x.workdir || "";
        if (x.workdir) form.querySelector(".more-options").open = true;
        show();
    });
    days.addEventListener("change", () => void refreshPreview());
    const form = cron
        ? h("div", { class: "form" },
            row("Account", h("span", {}, t.user)),
            row("Schedule", cronExpr, h("span", { class: "help" }, "Five fields: minute hour day month weekday, or @daily, @hourly…")),
            row("Command", command),
            row("", preview))
        : h("div", { class: "form" },
            t ? null : row("Start from", template, h("span", { class: "help" }, "Fills in the form with an example to adapt.")),
            row("Name", name, h("span", { class: "help" }, t ? "A task's name can't be changed." : "Lowercase letters, numbers and dashes.")),
            row("Description", description),
            row("Run as", user),
            row("Command", command, h("span", { class: "help" }, "Runs with /bin/sh; several lines are fine.")),
            row("How often", kind), rows.every, rows.minute, rows.at, rows.days, rows.day, rows.custom,
            row("", preview),
            row("", h("label", { class: "check" }, catchUp, " Catch up a run missed while the server was off")),
            row("", h("label", { class: "check" }, enabled, " Enabled")),
            h("details", { class: "full more-options", ...((opts.timeLimit || opts.randomDelay || opts.workdir || opts.env?.length) ? { open: true } : {}) },
                h("summary", {}, "More options"),
                h("div", { class: "form" },
                    row("Stop after", timeLimit, h("span", { class: "help" }, "Ends a run that takes longer, so a stuck task can't run forever.")),
                    row("Random delay", randomDelay, h("span", { class: "help" }, "Starts each run a random time later, so tasks don't all start at once.")),
                    row("Working folder", workdir, h("span", { class: "help" }, "Where the commands run. Must already exist.")),
                    row("Environment", env, h("span", { class: "help" }, "Variables the commands can use, as NAME=value.")))));
    if (!cron) show(); else void refreshPreview();
    modal(t ? `Edit ${t.name}` : "New task", form, t ? "Save" : "Create", async () => {
        const request = cron ? { id: t.id, cron: cronExpr.value, command: command.value }
            : { id: t?.id, name: name.value.trim(), description: description.value.trim(), user: user.value,
                command: command.value, schedule: schedule(), catchUp: catchUp.checked, enabled: enabled.checked,
                timeLimit: Number(timeLimit.value), randomDelay: Number(randomDelay.value), workdir: workdir.value.trim(),
                env: env.value.split("\n").map(l => l.trim()).filter(Boolean) };
        const saved = await SYS.taskSave(request);
        toast(t ? `Saved ${t.name}.` : `Created ${saved.saved}.`);
        await loadTasks();
    });
}

/* ---------- Webhooks: a secret link that starts a command or a scheduled task ---------- */
async function loadHooks() {
    if (state.hooksBusy) return;
    state.hooksBusy = true; render();
    try { state.hooks = await SYS.hooks(); state.hooksError = "" }
    catch (e) { state.hooksError = e.message }
    finally { state.hooksBusy = false; render() }
}
async function hookDo(x, action, run = null) {
    if (action === "delete" && !window.confirm(`Delete the webhook "${x.name}"? Its link stops working.`)) return;
    if (action === "stop" && !window.confirm(`Stop "${x.name}" now?`)) return;
    state.hookWorking = `${x.id}:${action}`; render();
    try {
        const result = await SYS.hookAction(action, x.id, run);
        if (action === "output") {
            state.hookOutput = { hook: x, ...result };
            requestAnimationFrame(() => document.querySelector(".task-history")?.scrollIntoView({ behavior: "smooth", block: "start" }));
            return;
        }
        toast({ run: `Started ${x.name}. See History for its output.`, stop: `Stopped ${x.name}.`, delete: `Deleted ${x.name}.`,
                enable: `Enabled ${x.name}.`, disable: `Disabled ${x.name}. Calls to it are refused.` }[action]);
        await loadHooks();
    } catch (e) { toast(e.message, true) }
    finally { state.hookWorking = ""; render() }
}
async function copyText(text, what) {
    try { await navigator.clipboard.writeText(text); toast(`Copied ${what}.`) }
    catch (_) { window.prompt(`Copy ${what}:`, text) }
}
const CALL_CODES = { 202: "Started", 409: "Already running", 429: "Too soon", 403: "Refused: disabled", 405: "Refused: GET", 500: "Couldn't start" };
function hookRow(x) {
    const busy = Boolean(state.hookWorking);
    const working = action => state.hookWorking === `${x.id}:${action}`;
    const act = (action, label, opts = {}) => button(working(action) ? "Working…" : label, () => void hookDo(x, action), { disabled: busy, ...opts });
    const running = x.result === "running";
    const url = x.urls[0] || "";
    return h("tr", { class: x.enabled ? "" : "paused" },
        h("td", {}, h("div", { class: "name" }, x.name),
            h("div", { class: "sub mono", title: x.command || x.taskName }, x.kind === "task" ? `Starts the task: ${x.taskName}` : (x.command || "").split("\n")[0].slice(0, 120)),
            h("div", { class: "sub" }, x.kind === "task" ? "as the task's own account" : `as ${x.user}`, x.allowGet ? " · POST or GET" : " · POST")),
        h("td", {}, h("div", { class: "hook-url" }, h("span", { class: "mono", title: url.replace(/\/hook\/.*/, "/hook/•••") }, url.replace(/^\w+:\/\/|\/hook\/.*/g, "")),
            button("Copy link", () => void copyText(url, "the webhook link"), { title: "Copies the full link with its secret" })),
            x.urls.length > 1 ? h("div", { class: "sub" }, `or ${x.urls.length - 1} other address${x.urls.length > 2 ? "es" : ""} (in Edit)`) : null),
        h("td", {}, h("div", {}, h("span", { class: "sub" }, "Called "), x.lastCall ? whenText(x.lastCall.at) : "—"),
            h("div", {}, h("span", { class: "sub" }, "From "), x.lastCall ? h("span", { class: "mono" }, x.lastCall.from) : "—")),
        h("td", {}, x.enabled ? resultBadge(x.result) || h("span", { class: "sub" }, "—") : badge("Disabled")),
        h("td", { class: "act" }, h("div", { class: "row-actions task-actions" },
            running ? act("stop", "Stop", { kind: "danger" }) : act("run", "Run now"),
            act(x.enabled ? "disable" : "enable", x.enabled ? "Disable" : "Enable"),
            act("output", "History"),
            button("Edit", () => hookEditor(x), { disabled: busy }),
            act("delete", "Delete", { kind: "danger" }))));
}
function hookHistory(out) {
    const x = out.hook;
    return h("div", { class: "task-history" }, panel(`History: ${x.name}`,
        out.calls?.length ? [h("h3", { class: "minor" }, "Recent calls"),
            h("table", { class: "grid run-table" }, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "From"), h("th", {}, "Answer"))),
                h("tbody", {}, out.calls.map(c => h("tr", {}, h("td", {}, whenText(c.at)), h("td", { class: "mono" }, c.from),
                    h("td", {}, `${c.code} ${CALL_CODES[c.code] || ""}`)))))] : h("p", { class: "help" }, "No calls yet."),
        out.runs?.length ? [h("h3", { class: "minor" }, "Runs"), h("table", { class: "grid run-table" },
            h("thead", {}, h("tr", {}, h("th", {}, "Started"), h("th", {}, "Took"), h("th", {}, "Result"), h("th", {}, "Exit code"), h("th", {}, ""))),
            h("tbody", {}, out.runs.map(r => h("tr", { class: r.id === out.run ? "chosen" : "" },
                h("td", {}, whenText(r.start)), h("td", {}, r.result === "running" ? "—" : duration(r.end - r.start)),
                h("td", {}, resultBadge(r.result)), h("td", { class: "mono" }, r.exit ?? "—"),
                h("td", { class: "act" }, r.id === out.run ? h("span", { class: "sub" }, "Shown below") : button("Show output", () => void hookDo(x, "output", r.id)))))))] : null,
        h("pre", { class: "install-log task-output" }, out.text),
        h("div", { class: "toolbar" }, button("Refresh", () => void hookDo(x, "output")), button("Close", () => { state.hookOutput = null; render() }))));
}
function listenerPanel(l) {
    const enabled = h("input", { type: "checkbox", checked: l.enabled });
    const port = h("input", { type: "number", class: "short", min: 1024, max: 65535, value: l.port, "aria-label": "Port" });
    const tls = h("select", { "aria-label": "Protocol" }, [["https", "HTTPS, with Cockpit's certificate"], ["http", "HTTP (only on a private network such as Tailscale, or behind a proxy)"]]
        .map(([v, t]) => h("option", { value: v, selected: (v === "https") === l.tls }, t)));
    const all = l.binds.includes("all");
    const mode = h("div", { class: "seg bind-mode", role: "radiogroup", "aria-label": "Listen on" });
    const picks = h("div", { class: "bind-list", hidden: all });
    const setMode = everything => {
        mode.querySelectorAll("button").forEach(b => { b.classList.toggle("on", (b.dataset.mode === "all") === everything); b.setAttribute("aria-checked", String((b.dataset.mode === "all") === everything)) });
        picks.hidden = everything;
    };
    mode.append(...[["all", "All addresses"], ["some", "Chosen interfaces or addresses"]].map(([v, t]) =>
        h("button", { type: "button", class: "btn", role: "radio", "data-mode": v, onclick: () => setMode(v === "all") }, t)));
    const ifaceLabel = name => name === "lo" ? "This server only" : /^tailscale/.test(name) ? "Tailscale"
        : /^(wg|tun|tap)/.test(name) ? "VPN" : /^(docker|br-|virbr|cni|podman)/.test(name) ? "Containers"
        : /^(wl|wlan)/.test(name) ? "Wi-Fi" : /^(en|eth)/.test(name) ? "Network" : "";
    const order = i => i.interface === "lo" ? 3 : /^tailscale/.test(i.interface) ? 0 : ifaceLabel(i.interface) === "Network" || ifaceLabel(i.interface) === "Wi-Fi" ? 1 : 2;
    const interfaces = l.interfaces.filter(i => !/^veth/.test(i.interface)).sort((a, b) => order(a) - order(b) || a.interface.localeCompare(b.interface));
    for (const i of interfaces) {
        const whole = h("input", { type: "checkbox", value: `iface:${i.interface}`, checked: l.binds.includes(`iface:${i.interface}`) });
        const addresses = i.addresses.map(a => h("label", { class: "check bind-addr" },
            h("input", { type: "checkbox", value: `addr:${a}`, checked: l.binds.includes(`addr:${a}`) }), h("span", { class: "mono" }, a)));
        addresses.forEach(label => { const box = label.querySelector("input"); box.dataset.own = box.checked ? "1" : "" });
        const sync = () => addresses.forEach(label => {
            const box = label.querySelector("input");
            if (whole.checked && !box.disabled) box.dataset.own = box.checked ? "1" : "";
            box.checked = whole.checked || box.dataset.own === "1";  // shown ticked while the interface covers it
            box.disabled = whole.checked;
            label.classList.toggle("included", whole.checked);
            label.title = whole.checked ? "Included: the whole interface is chosen" : "";
        });
        whole.addEventListener("change", sync);
        sync();
        picks.append(h("div", { class: "bind-if" },
            h("label", { class: "check bind-name" }, whole, h("span", { class: "mono strong" }, i.interface),
                ifaceLabel(i.interface) ? h("span", { class: "sub" }, ifaceLabel(i.interface)) : null),
            h("span", {}, i.up ? null : badge("Down")),
            h("div", { class: "bind-addrs" }, addresses.length ? addresses : h("span", { class: "sub" }, "No addresses right now"))));
    }
    setMode(all);
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const save = async () => {
        const binds = picks.hidden ? ["all"] : [...picks.querySelectorAll("input:checked:not(:disabled)")].map(i => i.value);
        state.hooksBusy = true; render();
        try {
            await SYS.listenerSave({ enabled: enabled.checked, port: Number(port.value), tls: tls.value === "https", binds });
            toast(enabled.checked ? "The webhook listener is on." : "The webhook listener is off.");
            state.hooksBusy = false; await loadHooks();
        } catch (e) { toast(e.message, true) }
        finally { state.hooksBusy = false; render() }
    };
    const status = !l.enabled ? badge("Off") : l.active === "active" ? badge("Listening", "ok") : badge(l.active === "activating" ? "Starting" : "Not running", "bad");
    return panel("Listener",
        h("p", {}, status, l.enabled ? ` · ${l.tls ? "HTTPS" : "HTTP"} on port ${l.port} · ${all ? "all addresses" : l.binds.map(b => b.split(":")[1]).join(", ")}` : " · no calls are accepted"),
        l.problem ? h("pre", { class: "install-log" }, l.problem) : null,
        l.firewall ? banner("warn", l.firewall, button("Open Firewall", () => cockpit.location.go(["firewall"]))) : null,
        h("div", { class: "form" },
            row("", h("label", { class: "check" }, enabled, " Accept webhook calls")),
            row("Port", port, h("span", { class: "help" }, "Cockpit uses 9090; 9091 is a good choice.")),
            row("Protocol", tls, l.certificate ? null : h("span", { class: "help bad" }, "Cockpit's certificate wasn't found, so only HTTP is possible.")),
            row("Listen on", mode, picks,
                h("span", { class: "help" }, "Tick an interface to take calls on all its addresses, even if they change, or tick single addresses."))),
        h("div", { class: "toolbar" }, button(state.hooksBusy ? "Saving…" : "Save", () => void save(), { kind: "primary", disabled: state.hooksBusy })));
}
function webhooksPage() {
    const data = state.hooks;
    const out = state.hookOutput;
    return [
        title("Webhooks", "A secret link that another system calls to run a command or start a scheduled task on this server."),
        data?.timezone ? h("p", { class: "help zone-note" }, `Times are in the server's time zone, ${data.timezone}.`) : null,
        state.hooksError ? banner("bad", state.hooksError) : null,
        data && !data.systemd ? banner("warn", "Webhooks need systemd, which isn't running here.") : null,
        data && !data.listener.enabled && data.hooks.length ? banner("warn", "The listener is off, so calls to these webhooks aren't accepted. Turn it on under Listener.") : null,
        panel("Webhooks",
            h("div", { class: "toolbar" }, h("span", { class: "spacer" }),
                button(state.hooksBusy ? "Loading…" : "Refresh", () => void loadHooks(), { disabled: state.hooksBusy }),
                button("New webhook", () => hookEditor(null), { kind: "primary", disabled: !data?.systemd })),
            !data ? h("p", {}, state.hooksBusy ? "Loading webhooks…" : "")
                : data.hooks.length ? h("table", { class: "grid task-table hook-table" },
                    h("colgroup", {}, h("col"), h("col", { class: "c-url" }), h("col", { class: "c-runs" }), h("col", { class: "c-status" }), h("col", { class: "c-act" })),
                    h("thead", {}, h("tr", {}, h("th", {}, "Webhook"), h("th", {}, "Link"), h("th", {}, "Last call"), h("th", {}, "Last status"), h("th", {}, ""))),
                    h("tbody", {}, data.hooks.map(hookRow)))
                : h("p", { class: "empty" }, "No webhooks yet. New webhook makes one.")),
        out ? hookHistory(out) : null,
        data ? listenerPanel(data.listener) : null,
        h("p", { class: "help" }, "Call a webhook with POST (or GET, if allowed) to its link, for example: curl -X POST LINK. It answers at once with 202 and {\"status\": \"started\"}, or 409 if it is still running; its output is under History. Anyone with the link can start it, so keep it secret: Edit can make a new link, which stops the old one. The request body is ignored. Calls are refused while a webhook is disabled or the listener is off."),
    ];
}
function hookEditor(x) {
    const data = state.hooks;
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const name = h("input", { type: "text", value: x?.id || "", placeholder: "deploy-site", maxlength: 40, disabled: Boolean(x), "aria-label": "Name" });
    const description = h("input", { type: "text", value: x?.description || "", maxlength: 200, placeholder: "What it does", "aria-label": "Description" });
    const kind = h("select", { "aria-label": "What it does" }, [["command", "Run commands"], ["task", "Start a scheduled task"]]
        .map(([v, l]) => h("option", { value: v, selected: (x?.kind || "command") === v }, l)));
    const user = h("select", { "aria-label": "Run as" }, data.accounts.map(a => h("option", { value: a, selected: (x?.user || "root") === a }, a)));
    const command = h("textarea", { rows: 6, class: "mono", placeholder: "#!/bin/sh lines, for example:\ncd /srv/site && git pull", "aria-label": "Command" }, x?.command || "");
    const task = h("select", { "aria-label": "Task" }, data.tasks.map(t => h("option", { value: t.id, selected: x?.task === t.id }, t.name)));
    const timeLimit = h("select", { "aria-label": "Stop after" }, [[0, "No limit"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [360, "6 hours"], [720, "12 hours"], [1440, "24 hours"]]
        .map(([v, l]) => h("option", { value: v, selected: v === (x?.timeLimit || 0) }, l)));
    const allowGet = h("input", { type: "checkbox", checked: Boolean(x?.allowGet) });
    const enabled = h("input", { type: "checkbox", checked: x ? x.enabled : true });
    const newSecret = h("input", { type: "checkbox" });
    const commandRows = [row("Run as", user), row("Command", command, h("span", { class: "help" }, "Runs with /bin/sh in the account's home folder; several lines are fine."))];
    const taskRows = [row("Task", task, h("span", { class: "help" }, "Starts the task's service now, as it would run on its schedule."))];
    const show = () => { commandRows.forEach(r => { r.hidden = kind.value !== "command" }); taskRows.forEach(r => { r.hidden = kind.value !== "task" }) };
    kind.addEventListener("change", show);
    const form = h("div", { class: "form" },
        row("Name", name, h("span", { class: "help" }, x ? "A webhook's name can't be changed." : "Lowercase letters, numbers and dashes.")),
        row("Description", description),
        row("What it does", kind), ...commandRows, ...taskRows,
        row("Stop after", timeLimit),
        row("", h("label", { class: "check" }, allowGet, " Also accept GET (for services that can't send POST)")),
        row("", h("label", { class: "check" }, enabled, " Enabled")),
        x ? row("Links", h("div", { class: "hook-links" }, x.urls.map(u => h("div", { class: "hook-url" }, h("span", { class: "mono" }, u.replace(/\/hook\/.*/, "/hook/•••")),
            button("Copy", () => void copyText(u, "the webhook link"))))),
            h("label", { class: "check" }, newSecret, " Make a new secret link (the old link stops working)")) : null);
    show();
    if (!data.tasks.length) kind.querySelector("option[value=task]").disabled = true;
    modal(x ? `Edit ${x.name}` : "New webhook", form, x ? "Save" : "Create", async () => {
        const saved = await SYS.hookSave({ id: x?.id, name: name.value.trim(), description: description.value.trim(), kind: kind.value,
            user: user.value, command: command.value, task: task.value, timeLimit: Number(timeLimit.value),
            allowGet: allowGet.checked, enabled: enabled.checked, newSecret: newSecret.checked });
        toast(x ? `Saved ${x.name}.` : `Created ${saved.saved}. Copy its link from the list.`);
        await loadHooks();
    });
}

/* ---------- Firewall: ufw managed like an Azure network security group ---------- */
async function loadFirewall() {
    if (state.fwBusy) return;
    state.fwBusy = true; render();
    try { state.fw = await SYS.firewall(); state.fwError = "" }
    catch (e) { state.fwError = e.message }
    finally { state.fwBusy = false; render() }
}
/* Runs a firewall change; a change that would cut off Cockpit is only made after the person confirms it. */
async function fwDo(call, done) {
    state.fwWorking = true; render();
    try {
        let result;
        try { result = await call({}) }
        catch (e) {
            if (!String(e.message).startsWith("LOCKOUT:")) throw e;
            if (!window.confirm(`${e.message.slice(9)}\n\nOnly continue if you can reach this server another way (a console, or a rule for your own address). Continue?`)) return;
            result = await call({ acceptLockout: true });
        }
        if (done) toast(typeof done === "function" ? done(result) : done);
        await loadFirewall();
    } catch (e) { toast(e.message, true) }
    finally { state.fwWorking = false; render() }
}
const SERVICES = [["Custom", "", "any"], ["SSH", "22", "tcp"], ["HTTP", "80", "tcp"], ["HTTPS", "443", "tcp"], ["Cockpit", "9090", "tcp"],
    ["DNS", "53", "any"], ["RDP", "3389", "tcp"], ["SMB", "445", "tcp"], ["NFS", "2049", "tcp"], ["MySQL", "3306", "tcp"],
    ["PostgreSQL", "5432", "tcp"], ["Redis", "6379", "tcp"], ["Plex", "32400", "tcp"], ["Emby / Jellyfin", "8096", "tcp"],
    ["qBittorrent", "8080", "tcp"], ["WireGuard", "51820", "udp"], ["Tailscale (direct)", "41641", "udp"]];
const TAG_LABELS = { Tailscale: "Tailscale", PrivateNetworks: "Private networks", LocalNetwork: "Local network" };
const endpointText = e => e.kind === "any" ? "Any" : e.kind === "tag" ? h("span", {}, TAG_LABELS[e.tag] || e.tag, h("span", { class: "sub" }, " (tag)"))
    : h("span", { class: "mono", title: e.addresses.join("\n") }, e.addresses[0], e.addresses.length > 1 ? h("span", { class: "sub" }, ` +${e.addresses.length - 1}`) : "");
const ACTIONS = { allow: ["Allow", "ok"], deny: ["Deny", "bad"], reject: ["Reject", "bad"], limit: ["Limit", "ok"] };
const actionBadge = a => badge(...(ACTIONS[a] || ACTIONS.deny));
function defaultRules(fw, direction) {
    const d = fw.defaults;
    const rows = direction === "inbound"
        ? [[65000, "AllowLoopback", "Any", "Any", "This server (lo)", "Any", "allow", "Traffic within this server."],
           [65001, "AllowReplies", "Any", "Any", "Any", "Any", "allow", "Replies to connections this server made, and parts of connections already allowed."],
           [65002, "AllowICMP", "Any", "ICMP", "Any", "Any", "allow", "Ping and network error messages (ufw's before.rules)."],
           [65500, d.incoming === "allow" ? "AllowAllInBound" : "DenyAllInBound", "Any", "Any", "Any", "Any", d.incoming, "Everything not matched above. Change it under Settings."]]
        : [[65000, "AllowLoopback", "Any", "Any", "Any", "This server (lo)", "allow", "Traffic within this server."],
           [65001, "AllowReplies", "Any", "Any", "Any", "Any", "allow", "Replies to connections that were allowed in."],
           [65500, d.outgoing === "allow" ? "AllowAllOutBound" : "DenyAllOutBound", "Any", "Any", "Any", "Any", d.outgoing, "Everything not matched above. Change it under Settings."]];
    return rows.map(([p, name, port, proto, src, dst, action, note]) => h("tr", { class: "default-rule", title: note },
        h("td", { class: "mono" }, String(p)), h("td", { title: name }, h("div", {}, name), h("div", { class: "sub" }, "Default rule")), h("td", {}, port), h("td", {}, proto),
        h("td", {}, src), h("td", {}, dst), h("td", {}, actionBadge(action === "reject" ? "deny" : action)), h("td", { class: "act" })));
}
function nsgRow(fw, r) {
    const busy = state.fwWorking;
    const del = () => {
        if (!window.confirm(`Delete the ${r.direction} rule ${r.name} (priority ${r.priority})?`)) return;
        void fwDo(extra => SYS.firewallRules({ op: "delete", name: r.name, ...extra }), `Deleted ${r.name}.`);
    };
    const off = r.enabled === false;
    const toggle = () => void fwDo(extra => SYS.firewallRules({ op: "toggle", name: r.name, enabled: off, ...extra }),
        `${off ? "Enabled" : "Disabled"} ${r.name}.`);
    return h("tr", { class: off ? "paused" : "" },
        h("td", { class: "mono" }, String(r.priority)),
        h("td", { title: r.name }, h("div", { class: "name" }, r.name), r.description ? h("div", { class: "sub", title: r.description }, r.description) : null,
            r.iface || r.log ? h("div", { class: "sub" }, [r.iface ? `on ${r.iface}` : "", r.log ? (r.log === "log" ? "logs new connections" : "logs all packets") : ""].filter(Boolean).join(" · ")) : null),
        h("td", { class: "mono" }, r.destinationPorts === "*" ? "Any" : r.destinationPorts, r.sourcePorts !== "*" ? h("div", { class: "sub" }, `from port ${r.sourcePorts}`) : null),
        h("td", {}, r.protocol === "any" ? "Any" : r.protocol.toUpperCase()),
        h("td", {}, endpointText(r.source)), h("td", {}, endpointText(r.destination)),
        h("td", {}, off ? badge("Disabled") : actionBadge(r.action)),
        h("td", { class: "act" }, h("div", { class: "row-actions fw-actions" },
            button("Edit", () => nsgEditor(fw, r), { disabled: busy }),
            button(off ? "Enable" : "Disable", toggle, { disabled: busy }),
            button("Delete", del, { kind: "danger", disabled: busy }))));
}
function nsgMatches(r, q) {
    if (!q) return true;
    const text = [r.name, r.description, r.destinationPorts, r.protocol, r.action, r.iface, r.source.tag, r.destination.tag,
        ...(r.source.addresses || []), ...(r.destination.addresses || [])].join(" ").toLowerCase();
    return text.includes(q.toLowerCase());
}
function firewallPage() {
    const fw = state.fw;
    if (!fw) return [title("Firewall", "Network security rules for this server, applied with ufw."),
        state.fwError ? banner("bad", state.fwError) : h("p", {}, state.fwBusy ? "Loading the firewall…" : "")];
    if (!fw.installed) return [title("Firewall", "Network security rules for this server, applied with ufw."),
        panel("ufw isn't installed", h("p", {}, "This page manages ufw (Uncomplicated Firewall), Ubuntu's standard firewall. Installing it doesn't turn it on."),
            fw.firewalld ? banner("warn", "firewalld is running. Use one firewall only: manage firewalld in Cockpit's Networking page instead.") : null,
            h("div", { class: "toolbar" }, fw.canInstall ? button(state.fwWorking ? "Installing…" : "Install ufw",
                () => void fwDo(() => SYS.firewallInstall(), "Installed ufw."), { kind: "primary", disabled: state.fwWorking || fw.firewalld })
                : h("span", { class: "sub" }, "Install it with your package manager.")))];
    const direction = state.fwDirection;
    const rules = fw.rules.filter(r => r.direction === direction);
    const shown = rules.filter(r => nsgMatches(r, state.fwSearch));
    const count = d => fw.rules.filter(r => r.direction === d).length;
    const offCount = d => fw.rules.filter(r => r.direction === d && r.enabled === false).length;
    const turnOn = () => {
        const keep = [];
        const ask = [];
        if (!fw.access.cockpit) ask.push(["cockpit", `Add an inbound rule allowing Cockpit (port ${fw.cockpitPort}/tcp) from anywhere`]);
        if (!fw.access.ssh) ask.push(["ssh", `Add an inbound rule allowing SSH (port ${fw.sshPort}/tcp) from anywhere`]);
        const boxes = ask.map(([k, label]) => h("label", { class: "check" }, h("input", { type: "checkbox", value: k, checked: true }), " ", label));
        modal("Turn the firewall on", h("div", {},
            h("p", {}, `Incoming connections will be ${fw.defaults.incoming === "allow" ? "allowed" : "blocked"} unless a rule says otherwise, and the rules below apply in priority order.`),
            ask.length ? [h("p", {}, h("strong", {}, "Keep access to this server:")), ...boxes,
                h("p", { class: "help" }, "Without a rule for Cockpit you'd lose this page once your current connection ends.")]
                : h("p", { class: "help" }, "Rules already allow Cockpit and SSH.")),
            "Turn on", async () => {
                await fwDo(extra => SYS.firewallEnable({ keep: boxes.map(b => b.querySelector("input")).filter(i => i.checked).map(i => i.value), ...extra }),
                    r => r.added.length ? `The firewall is on. Added: ${r.added.join(", ")}.` : "The firewall is on.");
            });
    };
    const turnOff = () => {
        if (!window.confirm("Turn the firewall off? All traffic is allowed until it is turned on again. The rules are kept.")) return;
        void fwDo(() => SYS.firewallDisable(), "The firewall is off. Rules are kept.");
    };
    return [
        title("Firewall", "Inbound and outbound security rules for this server, checked in priority order like an Azure network security group, and applied with ufw."),
        state.fwError ? banner("bad", state.fwError) : null,
        fw.firewalld ? banner("warn", "firewalld is also running. Two firewalls give confusing results: turn one off.") : null,
        fw.active && fw.lockout ? banner("bad", `No inbound rule allows Cockpit's port ${fw.cockpitPort}. New connections to Cockpit are blocked; add a rule.`) : null,
        panel("Overview",
            h("div", { class: "fw-overview" },
                h("div", {}, h("div", { class: "sub" }, "Status"), fw.active ? badge("On", "ok") : badge("Off", "warn")),
                h("div", {}, h("div", { class: "sub" }, "Inbound rules"), `${count("inbound")}${offCount("inbound") ? ` (${offCount("inbound")} disabled)` : ""}`),
                h("div", {}, h("div", { class: "sub" }, "Outbound rules"), `${count("outbound")}${offCount("outbound") ? ` (${offCount("outbound")} disabled)` : ""}`),
                h("div", {}, h("div", { class: "sub" }, "Default inbound"), actionBadge(fw.defaults.incoming === "allow" ? "allow" : "deny")),
                h("div", {}, h("div", { class: "sub" }, "Default outbound"), actionBadge(fw.defaults.outgoing === "allow" ? "allow" : "deny")),
                h("div", {}, h("div", { class: "sub" }, "IPv6"), fw.defaults.ipv6 ? "On" : "Off"),
                h("div", {}, h("div", { class: "sub" }, "Logging"), fw.defaults.logging[0].toUpperCase() + fw.defaults.logging.slice(1)),
                h("div", { class: "fw-switch" }, fw.active ? button("Turn off", turnOff, { disabled: state.fwWorking })
                    : button(state.fwWorking ? "Working…" : "Turn on", turnOn, { kind: "primary", disabled: state.fwWorking }))),
            fw.active ? null : h("p", { class: "help" }, "The firewall is off: all traffic is allowed. You can set up rules first and turn it on when they're ready.")),
        panel("Security rules",
            h("div", { class: "toolbar fw-toolbar" },
                h("div", { class: "seg" }, [["inbound", "Inbound"], ["outbound", "Outbound"]].map(([d, l]) =>
                    button(`${l} (${count(d)})`, () => { state.fwDirection = d; render() }, { kind: d === direction ? "on" : "" }))),
                h("input", { type: "search", placeholder: "Filter rules", value: state.fwSearch, "aria-label": "Filter rules",
                    oninput: e => { state.fwSearch = e.target.value; render(); const i = document.querySelector("input[aria-label='Filter rules']"); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length) } }),
                h("span", { class: "spacer" }),
                button(state.fwBusy ? "Loading…" : "Refresh", () => void loadFirewall(), { disabled: state.fwBusy }),
                button("Import", () => fwImport(fw), { disabled: state.fwWorking }),
                button("Export", () => fwExport(fw), { disabled: !fw.rules.length }),
                button("Add", () => nsgEditor(fw, null, { direction }), { kind: "primary", disabled: state.fwWorking })),
            h("table", { class: "grid fw-table" },
                h("colgroup", {}, h("col", { class: "c-prio" }), h("col"), h("col", { class: "c-port" }), h("col", { class: "c-proto" }),
                    h("col", { class: "c-end" }), h("col", { class: "c-end" }), h("col", { class: "c-action" }), h("col", { class: "c-fwact" })),
                h("thead", {}, h("tr", {}, ["Priority", "Name", "Port", "Protocol", "Source", "Destination", "Action", ""].map(t => h("th", {}, t)))),
                h("tbody", {}, shown.map(r => nsgRow(fw, r)),
                    !rules.length ? h("tr", {}, h("td", { colspan: 8, class: "empty" }, `No ${direction} rules yet. Add makes one.`)) : null,
                    state.fwSearch ? null : defaultRules(fw, direction))),
            h("p", { class: "help" }, "Rules are checked from the lowest priority number up; the first enabled rule that matches decides; disabled rules are kept but not applied. Each rule becomes one or more ufw rules (labelled nsg:NAME), applied in that order. The default rules (65000 and up) are built into ufw.")),
        fw.foreign.length ? panel("Other ufw rules",
            h("p", {}, `${fw.foreign.length} ufw rule${fw.foreign.length === 1 ? " was" : "s were"} made outside this page. They're kept, and checked after the security rules.`),
            h("table", { class: "grid ports-table foreign" }, h("tbody", {}, fw.foreign.map(r => h("tr", {},
                h("td", { class: "mono" }, `ufw ${r.spec}`), h("td", {}, r.route ? h("span", { class: "sub" }, "Routed (forwarding)") : r.fromApp ? h("span", { class: "sub" }, "Uses an application profile as the source") : ""),
                h("td", { class: "act" }, button("Delete", () => {
                    if (!window.confirm(`Delete this ufw rule?\n\nufw ${r.spec}`)) return;
                    void fwDo(extra => SYS.firewallRules({ op: "delete-other", spec: r.spec, ...extra }), "Deleted the ufw rule.");
                }, { kind: "danger", disabled: state.fwWorking })))))),
            h("div", { class: "toolbar" }, button("Import as security rules", () => {
                if (!window.confirm(`Turn ${fw.foreign.length} ufw rules into security rules (priorities after the existing ones, same order), so you can edit them here? Traffic is handled the same way afterwards.`)) return;
                void fwDo(extra => SYS.firewallRules({ op: "import", ...extra }), r => `Done: ${r.changed}.`);
            }, { disabled: state.fwWorking })),
            h("p", { class: "help" }, "Import keeps each rule's action (including Limit and Reject), logging and order; application profiles become their ports. Routed (forwarding) rules can't be security rules and stay here, where they can be deleted.")) : null,
        panel("Open ports on this server",
            fw.ports.length ? h("table", { class: "grid ports-table" },
                h("thead", {}, h("tr", {}, ["Port", "Protocol", "Program", "Listening on", "Inbound", ""].map(t => h("th", {}, t)))),
                h("tbody", {}, fw.ports.map(p => h("tr", {},
                    h("td", { class: "mono" }, String(p.port)), h("td", {}, p.proto.toUpperCase()), h("td", {}, p.process || "—"),
                    h("td", { class: "mono" }, p.addresses.join(", ")),
                    h("td", {}, !fw.active ? h("span", { class: "sub" }, "Firewall off") : p.allowed === "anywhere" ? badge("Allowed", "ok")
                        : p.allowed === "some" ? badge("Some sources", "info") : badge("Blocked", "bad")),
                    h("td", { class: "act" }, p.allowed === "anywhere" ? null : button("Add inbound rule", () => nsgEditor(fw, null, {
                        direction: "inbound", destinationPorts: String(p.port), protocol: p.proto, name: `Allow-${(p.process || "port").replace(/[^A-Za-z0-9_.-]/g, "")}-${p.port}` })))))))
                : h("p", { class: "empty" }, "No programs accept connections from other machines."),
            h("p", { class: "help" }, "Programs listening on this server's network addresses. Docker publishes container ports around ufw, so its rules don't apply to them.")),
        fw.blocked.length ? panel("Recently blocked",
            h("table", { class: "grid ports-table" },
                h("thead", {}, h("tr", {}, ["When", "From", "To port", "Protocol", "Interface"].map(t => h("th", {}, t)))),
                h("tbody", {}, fw.blocked.slice(0, 20).map(b => h("tr", {}, h("td", {}, whenText(b.at)), h("td", { class: "mono" }, b.from),
                    h("td", { class: "mono" }, b.port || "—"), h("td", {}, (b.proto || "").toUpperCase()), h("td", { class: "mono" }, b.iface))))),
            h("p", { class: "help" }, "From the kernel log, when logging is on.")) : null,
        fwSettingsPanel(fw),
    ];
}
function fwSettingsPanel(fw) {
    const choose = (label, value, options) => h("select", { "aria-label": label }, options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
    const incoming = choose("Default inbound", fw.defaults.incoming, [["deny", "Deny (recommended)"], ["reject", "Reject (refuse at once)"], ["allow", "Allow"]]);
    const outgoing = choose("Default outbound", fw.defaults.outgoing, [["allow", "Allow (recommended)"], ["deny", "Deny"], ["reject", "Reject"]]);
    const routed = choose("Default routed", fw.defaults.routed, [["deny", "Deny"], ["reject", "Reject"], ["allow", "Allow (for routers and VPN exit nodes)"]]);
    const logging = choose("Logging", fw.defaults.logging, [["off", "Off"], ["low", "Low (blocked connections)"], ["medium", "Medium"], ["high", "High"], ["full", "Full"]]);
    const row = (label, control, help) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, control, help ? h("span", { class: "help" }, help) : null));
    return panel("Settings",
        h("div", { class: "form" },
            row("Default inbound", incoming, "Rule 65500: what happens to incoming connections no rule matches."),
            row("Default outbound", outgoing, "Rule 65500 for outbound."),
            row("Routed traffic", routed, "Traffic this server forwards between networks."),
            row("Logging", logging, "Logged connections show under Recently blocked.")),
        h("div", { class: "toolbar" }, button("Save", () => void fwDo(extra => SYS.firewallSettings({ incoming: incoming.value, outgoing: outgoing.value,
            routed: routed.value, logging: logging.value, ...extra }), r => r.changed.length ? "Saved the firewall settings." : "Nothing changed."),
            { kind: "primary", disabled: state.fwWorking })));
}
/* Export: the security rules and default settings as a JSON file. */
function fwExport(fw) {
    const strip = r => ({ name: r.name, priority: r.priority, direction: r.direction, action: r.action, protocol: r.protocol,
        source: r.source, sourcePorts: r.sourcePorts, destination: r.destination, destinationPorts: r.destinationPorts,
        iface: r.iface || "", description: r.description || "", enabled: r.enabled !== false, log: r.log || "" });
    const data = { format: "cockpit-settings-firewall", version: 1, exported: new Date().toISOString(),
        defaults: { incoming: fw.defaults.incoming, outgoing: fw.defaults.outgoing, routed: fw.defaults.routed, logging: fw.defaults.logging },
        rules: fw.rules.map(strip) };
    const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
    const link = h("a", { href: URL.createObjectURL(blob), download: `firewall-rules-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    toast(`Exported ${data.rules.length} rules.`);
}

/* Azure NSG rules (az network nsg rule list, an NSG's JSON or an ARM template) as security rules here. */
function fromAzure(items) {
    const rules = [], skipped = [];
    const endpoint = (one, many) => {
        const list = (many && many.length ? many : [one]).filter(Boolean);
        if (!list.length || list.some(x => ["*", "Any", "Internet", "0.0.0.0/0"].includes(x))) return { kind: "any" };
        if (list.some(x => x === "VirtualNetwork")) return list.length === 1 ? { kind: "tag", tag: "LocalNetwork" } : null;
        if (list.some(x => !/^[0-9a-fA-F:.]+(\/\d+)?$/.test(x))) return null;
        return { kind: "ip", addresses: list };
    };
    const ports = (one, many) => { const list = (many && many.length ? many : [one]).filter(Boolean); return !list.length || list.includes("*") ? "*" : list.join(",") };
    for (const item of items) {
        const p = item.properties || item;
        const name = String(item.name || p.name || "").replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 80);
        const protocol = String(p.protocol || "*").toLowerCase();
        const source = endpoint(p.sourceAddressPrefix, p.sourceAddressPrefixes);
        const destination = endpoint(p.destinationAddressPrefix, p.destinationAddressPrefixes);
        if (!["*", "tcp", "udp"].includes(protocol)) { skipped.push(`${name}: protocol ${p.protocol} isn't supported by ufw rules`); continue }
        if (!source || !destination) { skipped.push(`${name}: uses a service tag or application security group that has no meaning here`); continue }
        rules.push({ name, priority: Number(p.priority), direction: String(p.direction).toLowerCase() === "outbound" ? "outbound" : "inbound",
            action: String(p.access).toLowerCase() === "deny" ? "deny" : "allow", protocol: protocol === "*" ? "any" : protocol,
            source, sourcePorts: ports(p.sourcePortRange, p.sourcePortRanges), destination,
            destinationPorts: ports(p.destinationPortRange, p.destinationPortRanges), iface: "", description: String(p.description || "Imported from Azure").slice(0, 140), enabled: true });
    }
    return { rules, skipped };
}
function readRulesFile(text) {
    let data;
    try { data = JSON.parse(text) } catch (_) { throw new Error("The file isn't JSON.") }
    if (data?.format === "cockpit-settings-firewall") return { kind: "Cockpit Settings", rules: data.rules || [], defaults: data.defaults || null, skipped: [] };
    const azure = Array.isArray(data) ? data
        : data?.properties?.securityRules || data?.securityRules
        || (data?.resources || []).flatMap(r => r.properties?.securityRules || []);
    if (Array.isArray(azure) && azure.length && azure.every(x => (x.properties || x).access)) return { kind: "Azure NSG", defaults: null, ...fromAzure(azure) };
    throw new Error("This isn't a firewall export from here or a list of Azure NSG security rules.");
}
function fwImport(fw) {
    const file = h("input", { type: "file", accept: ".json,application/json", "aria-label": "Rules file" });
    const preview = h("div", { class: "fw-import-preview" }, h("p", { class: "help" }, "Choose a file exported from this page on any server, or Azure NSG rules (az network nsg rule list -o json, an NSG's JSON, or an ARM template)."));
    const mode = h("select", { "aria-label": "Import mode" }, h("option", { value: "merge" }, "Add to the existing rules (a rule with the same name is replaced)"),
        h("option", { value: "replace" }, "Replace all the existing rules"));
    const withDefaults = h("input", { type: "checkbox" });
    const defaultsRow = h("label", { class: "check", hidden: true }, withDefaults, " Also use the file's default settings (default inbound, outbound, routed and logging)");
    let parsed = null;
    file.addEventListener("change", async () => {
        parsed = null;
        try {
            const f = file.files[0];
            if (!f) return;
            if (f.size > 1024 * 1024) throw new Error("The file is larger than 1 MB.");
            parsed = readRulesFile(await f.text());
            defaultsRow.hidden = !parsed.defaults;
            preview.replaceChildren(
                h("p", {}, h("strong", {}, `${parsed.rules.length} rule${parsed.rules.length === 1 ? "" : "s"}`), ` from ${parsed.kind.startsWith("A") ? "an" : "a"} ${parsed.kind} file.`),
                parsed.rules.length ? h("table", { class: "grid ports-table" }, h("thead", {}, h("tr", {}, ["Priority", "Name", "Direction", "Port", "Source", "Action"].map(t => h("th", {}, t)))),
                    h("tbody", {}, parsed.rules.slice(0, 50).map(r => h("tr", {}, h("td", { class: "mono" }, String(r.priority)), h("td", {}, r.name),
                        h("td", {}, r.direction), h("td", { class: "mono" }, r.destinationPorts === "*" ? "Any" : r.destinationPorts),
                        h("td", {}, endpointText(r.source)), h("td", {}, r.enabled === false ? badge("Disabled") : actionBadge(r.action)))))) : null,
                parsed.skipped.length ? banner("warn", `${parsed.skipped.length} rule${parsed.skipped.length === 1 ? " is" : "s are"} left out: `, parsed.skipped.join("; ")) : null);
        } catch (e) { preview.replaceChildren(banner("bad", e.message)) }
    });
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    modal("Import security rules", h("div", { class: "form" }, row("File", file), row("", preview), row("How", mode), row("", defaultsRow)), "Import", async () => {
        if (!parsed || !parsed.rules.length) throw new Error("Choose a file with rules first.");
        if (mode.value === "replace" && !window.confirm(`Replace all ${fw.rules.length} existing rules with the ${parsed.rules.length} in the file?`)) throw new Error("Not imported.");
        const send = extra => SYS.firewallRules({ op: "load", mode: mode.value, rules: parsed.rules, ...extra });
        let result;
        try { result = await send({}) }
        catch (e) {
            if (!String(e.message).startsWith("LOCKOUT:")) throw e;
            if (!window.confirm(`${e.message.slice(9)}\n\nOnly continue if you can reach this server another way. Continue?`)) throw new Error("Not imported.");
            result = await send({ acceptLockout: true });
        }
        if (withDefaults.checked && parsed.defaults) await SYS.firewallSettings({ ...parsed.defaults, acceptLockout: true });
        toast(`Done: ${result.changed}.`);
        await loadFirewall();
    });
}

/* Add or edit a security rule, laid out like Azure's "Add inbound security rule". */
function nsgEditor(fw, r, preset = {}) {
    const v = r || { direction: preset.direction || "inbound", action: "allow", protocol: preset.protocol || "any",
        source: { kind: "any" }, destination: { kind: "any" }, sourcePorts: "*", destinationPorts: preset.destinationPorts || "", iface: "", description: "" };
    const direction = v.direction;
    const taken = fw.rules.filter(x => x.direction === direction && x.name !== r?.name).map(x => x.priority);
    const nextPriority = r ? r.priority : (() => { let p = Math.max(90, ...taken) + 10; if (p > 4096) p = [...Array(3997).keys()].map(i => i + 100).find(x => !taken.includes(x)) || 4096; return p })();
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const seg = (label, value, options, onchange) => {
        const box = h("div", { class: "seg", role: "radiogroup", "aria-label": label });
        box.value = value;
        const draw = () => box.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === box.value));
        box.append(...options.map(([val, text]) => h("button", { type: "button", class: "btn", "data-v": val, onclick: () => { box.value = val; draw(); onchange?.() } }, text)));
        draw();
        return box;
    };
    const endpoint = (label, e, tags) => {
        const kind = seg(label, e.kind, [["any", "Any"], ["ip", "IP addresses"], ...(tags ? [["tag", "Service tag"]] : [])], () => show());
        const addresses = h("textarea", { rows: 2, class: "mono", placeholder: "192.0.2.10, 198.51.100.0/24", "aria-label": `${label} IP addresses` }, (e.addresses || []).join(", "));
        const tag = h("select", { "aria-label": `${label} service tag` }, Object.entries(TAG_LABELS).map(([k, l]) =>
            h("option", { value: k, selected: e.tag === k }, `${l} (${(fw.tags[k] || []).join(", ") || "none found"})`)));
        const ipRow = row(`${label} IP addresses/CIDR ranges`, addresses);
        const tagRow = row(`${label} service tag`, tag);
        const show = () => { ipRow.hidden = kind.value !== "ip"; tagRow.hidden = kind.value !== "tag" };
        show();
        return { rows: [row(label, kind), ipRow, tagRow],
                 value: () => kind.value === "ip" ? { kind: "ip", addresses: addresses.value } : kind.value === "tag" ? { kind: "tag", tag: tag.value } : { kind: "any" } };
    };
    const src = endpoint("Source", v.source, true);
    const dst = endpoint("Destination", v.destination, false);
    const sourcePorts = h("input", { type: "text", value: v.sourcePorts || "*", "aria-label": "Source port ranges" });
    const service = h("select", { "aria-label": "Service" }, SERVICES.map(([n, p, pr]) => h("option", { value: n, selected: !r && !preset.destinationPorts ? n === "Custom" : SERVICES.find(s => s[1] === v.destinationPorts && s[2] === v.protocol)?.[0] === n }, n)));
    const ports = h("input", { type: "text", value: v.destinationPorts || "", placeholder: "8080, 80,443 or 8000-8100; * for any", "aria-label": "Destination port ranges" });
    const protocol = seg("Protocol", v.protocol, [["any", "Any"], ["tcp", "TCP"], ["udp", "UDP"]]);
    const action = seg("Action", v.action, [["allow", "Allow"], ["deny", "Deny"], ["reject", "Reject"], ...(direction === "inbound" ? [["limit", "Limit"]] : [])]);
    const logSel = h("select", { "aria-label": "Logging" }, [["", "Off (default)"], ["log", "New connections"], ["log-all", "All packets"]]
        .map(([val, l]) => h("option", { value: val, selected: val === (v.log || "") }, l)));
    const priority = h("input", { type: "number", class: "short", min: 100, max: 4096, value: nextPriority, "aria-label": "Priority" });
    const name = h("input", { type: "text", value: r?.name || preset.name || "", maxlength: 80, "aria-label": "Name" });
    const description = h("input", { type: "text", value: v.description || "", maxlength: 140, "aria-label": "Description" });
    const enabledBox = h("input", { type: "checkbox", checked: r ? r.enabled !== false : true });
    const iface = h("select", { "aria-label": "Interface" }, [["", "Any"], ...fw.interfaces.map(i => [i, i])].map(([val, l]) => h("option", { value: val, selected: val === (v.iface || "") }, l)));
    service.addEventListener("change", () => {
        const s = SERVICES.find(x => x[0] === service.value);
        if (s && s[1]) { ports.value = s[1]; protocol.value = s[2]; protocol.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === s[2])) }
    });
    const autoName = () => {
        if (r || name.dataset.touched) return;
        const s = SERVICES.find(x => x[0] === service.value && x[1]);
        const what = s ? s[0].replace(/[^A-Za-z0-9]/g, "") : `Port_${(ports.value || "Any").replace(/[^0-9]+/g, "_")}`;
        name.value = `${(ACTIONS[action.value] || ACTIONS.allow)[0]}${src.value().kind === "tag" ? src.value().tag : src.value().kind === "ip" ? "Some" : "Any"}${what}${direction === "inbound" ? "Inbound" : "Outbound"}`;
    };
    name.addEventListener("input", () => { name.dataset.touched = "1" });
    if (!r && !preset.name) { autoName(); }
    for (const el of [service, ports]) el.addEventListener("change", autoName);
    action.addEventListener("click", autoName);
    const form = h("div", { class: "form nsg-form" },
        ...src.rows, row("Source port ranges", sourcePorts, h("span", { class: "help" }, "Usually * (any).")),
        ...dst.rows,
        row("Service", service, h("span", { class: "help" }, "Fills in the port and protocol.")),
        row("Destination port ranges", ports),
        row("Protocol", protocol),
        row("Action", action, h("span", { class: "help" }, "Deny drops silently; Reject refuses at once; Limit allows but blocks an address after 6 connections in 30 seconds (against password guessing).")),
        row("Priority", priority, h("span", { class: "help" }, "100 to 4096. Lower numbers are checked first.")),
        row("Name", name),
        row("Description", description),
        row("Interface", iface, h("span", { class: "help" }, "Only for traffic on this network interface. Usually Any.")),
        row("Logging", logSel, h("span", { class: "help" }, "Writes matching traffic to the firewall log (shown in Logs).")),
        row("", h("label", { class: "check" }, enabledBox, " Enabled")));
    modal(`${r ? "Edit" : "Add"} ${direction} security rule`, form, r ? "Save" : "Add", async () => {
        const rule = { name: name.value.trim(), priority: Number(priority.value), direction, action: action.value, protocol: protocol.value,
            iface: iface.value, description: description.value.trim(), source: src.value(), sourcePorts: sourcePorts.value.trim() || "*",
            destination: dst.value(), destinationPorts: ports.value.trim() || "*", enabled: enabledBox.checked, log: logSel.value };
        let result;
        try { result = await SYS.firewallRules({ op: "save", old: r?.name, rule }) }
        catch (e) {
            if (!String(e.message).startsWith("LOCKOUT:")) throw e;
            if (!window.confirm(`${e.message.slice(9)}\n\nOnly continue if you can reach this server another way. Continue?`)) throw new Error("Not saved.");
            result = await SYS.firewallRules({ op: "save", old: r?.name, rule, acceptLockout: true });
        }
        toast(`Saved ${rule.name}: ${result.changed}.`);
        await loadFirewall();
    });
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
    "tailscale": "Its pages are deleted. Tailscale itself keeps running, with its login and settings unchanged.",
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
            "Disable hides a page from Cockpit for every account without deleting anything; Enable brings it back. Remove deletes it: pages from an Ubuntu package are removed with apt after showing what it will remove. Built-in pages can be disabled but not removed, and Overview and Settings always stay enabled.")));
}

function installRunPanel() {
    const run = state.installRun;
    if (!run) return null;
    const result = run.running ? badge("Running…") : run.ok ? badge("Finished: reload Cockpit to load the new versions", "ok")
        : badge("Finished with errors: see the output", "bad");
    return h("div", { class: "panel" },
        h("div", { class: "panel-title" }, run.title, h("span", { class: "spacer" }), result,
            run.running ? null : h("a", { href: "#/logs", title: "Every run is kept in Logs",
                onclick: e => { e.preventDefault(); state.installRun = null; cockpit.location.go(["logs"]) } }, "Logs"),
            run.running ? null : button("Close", () => { state.installRun = null; render() })),
        h("pre", { class: "install-log", id: "install-log" }, run.output || "Starting…"));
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
    return [title("Plugins", "Cockpit plugins from this collection: installed versions, and the newest version on GitHub."),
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
                    h("tbody", {}, list.map(row))),
            h("div", { class: "panel-body" }, h("p", { class: "help" }, "Install, Update, Update all and Remove run the installer as an administrator, and every run's output is kept in Logs: it installs each plugin's latest release, or its main branch when that is newer, keeps settings and data, and moves aside older per-account copies that would hide a system-wide install. Remove keeps settings and data too. Release checksums come from the same repository as the release, so they are not independent signatures: only update from repositories you trust."))),
        cockpitPagesPanel(),
        otherPluginsPanel(),
        state.plugins && !canInstall
            ? banner("info", "To update plugins from this page, run the installer once on the server: curl -fsSL https://raw.githubusercontent.com/rzv1dk/cockpit-settings/main/install-all.sh | sudo sh -s -- --user YOUR-NAME. It installs the Update all helper at ", SYS.INSTALL_ALL, ".") : null,
        state.admin !== true && canInstall ? banner("warn", "Turn on administrative access in Cockpit's top bar to install updates.") : null];
}

const pages = { overview, updates, release, schedule: schedulePage, logs: logsPage, tasks: tasksPage, webhooks: webhooksPage, firewall: firewallPage, plugins: pluginsPage, settings: settingsPage };
/* Overview stands alone at the top, as in Storage Console and Cloud Sync. */
const NAV = [[null, ["overview"]], ["Updates", ["updates", "release", "schedule"]], ["System", ["logs", "tasks", "webhooks", "firewall", "plugins", "settings"]]];
const labels = { overview: "Overview", updates: "Package Updates", release: "Release Upgrade", schedule: "Automatic Updates", logs: "Logs", tasks: "Scheduled tasks", webhooks: "Webhooks", firewall: "Firewall", plugins: "Plugins", settings: "Settings" };
function render() {
    const root = document.getElementById("app");
    if (!root) return;
    let body;
    if (state.page === "plugins") body = pluginsPage();
    else if (state.admin !== true) body = [title("Settings", "Administrative access is required."), banner("warn", "Turn on administrative access in Cockpit's top bar to manage updates.")];
    else if (!state.data) body = [title("Settings", "Loading system information."), state.error ? banner("bad", state.error) : h("p", {}, "Loading…")];
    else body = [state.error ? banner("bad", state.error) : null, (pages[state.page] || overview)(state.data)];
    root.replaceChildren(
        h("header", { class: "topbar" }, h("div", { class: "brand", title: `Settings ${VERSION_LABEL}` },
            h("span", { class: "logo" }, icon("logo")), "Settings", h("span", { class: "sub" }, `v${VERSION_LABEL}`)),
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
    if (state.page === "settings" && state.admin === true && state.data?.version === VERSION) loadWebRedirect();
    if (state.page === "plugins" && !state.plugins) void loadPlugins();
    // Check GitHub for newer versions whenever the Plugins page is opened.
    if (state.page === "plugins" && !state.pluginsBusy) void checkPluginReleases();
    if (state.page === "plugins" && state.admin === true) void loadCockpitPages();
    if ((state.page === "tasks" || state.page === "overview") && state.admin === true) void loadTasks();
    if (state.page === "webhooks" && state.admin === true) void loadHooks();
    if (state.page === "firewall" && state.admin === true) void loadFirewall();
    if (state.page === "logs" && state.admin === true) void loadFeed();
}
function watchSuperuser() {
    try {
        const proxy = cockpit.dbus(null, { bus: "internal" }).proxy("cockpit.Superuser", "/superuser");
        const update = () => {
            const before = state.admin;
            state.admin = proxy.Current === "init" ? null : proxy.Current !== "none";
            if (before !== state.admin) {
                refresh();
                if (state.page === "plugins") state.admin === true ? void loadCockpitPages() : (state.cockpitPages = null);
                if (state.page === "tasks" || state.page === "overview") state.admin === true ? void loadTasks() : (state.tasks = null);
                if (state.page === "webhooks") state.admin === true ? void loadHooks() : (state.hooks = null);
                if (state.page === "firewall") state.admin === true ? void loadFirewall() : (state.fw = null);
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
