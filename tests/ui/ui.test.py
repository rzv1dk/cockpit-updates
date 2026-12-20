#!/usr/bin/python3
"""Browser test: every Settings page in headless Chrome with the real app.js and system.js.
The helper, GitHub and Cockpit's package list are answered with sample data (SERVER below);
nothing on this machine is changed. Checks that each page draws without script errors, that
the Plugins page lines up, and that switches and tiles are drawn properly.
Needs: pip install playwright, and Google Chrome. With UI_SHOTS set to a folder, it also
saves screenshots of every page at two widths, light and dark, for reviewing layout."""
import json
import functools
import http.server
import os
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

PREFIX = "settings"
repo = Path(__file__).resolve().parents[2]
VERSION = (repo / "VERSION").read_text().strip()
SERVER = r"""
window.ranCommands = [];
const STATUS = {version: "%s", os: {id: "ubuntu", version: "24.04", name: "Ubuntu 24.04 LTS", host: "server1"},
    cron: "active", cronEnabled: "enabled", schedule: {enabled: true, time: "02:30"}, running: null, releaseTool: true,
    preflight: null, history: [
        // The runner saves start and finish times as ISO text.
        {id: "20261213T020000Z-aaaaaaaa", action: "scheduled", status: "ok", started: "2025-12-13T02:00:00+00:00", finished: "2025-12-13T02:01:00+00:00", user: "tester"},
        {id: "20261212T101059Z-bbbbbbbb", action: "Plugins: install or update all", status: "error", started: 1765534259, finished: 1765534300, user: "tester"}],
    timers: [{name: "Settings daily updates", state: "active", next: "Mon 2026-12-14 02:30"}], rebootRequired: true, restartWindow: {enabled: false, time: ""},
    securityUpdates: {installed: false, enabled: false, lastRun: null, reboot: false, rebootTime: "", timer: "active", file: "/etc/apt/apt.conf.d/20auto-upgrades"}};
const UPDATES = {upgraded: 2, new: 0, held: 1, security: 1, complete: true, packages: [
    {name: "openssl", installed: "3.0.13-0ubuntu3.4", candidate: "3.0.13-0ubuntu3.5", action: "upgrade", security: true},
    {name: "linux-image-generic", installed: "6.8.0-49", candidate: "6.8.0-50", action: "upgrade"},
    {name: "cockpit", installed: "314-1", candidate: "", action: "held back"}]};
const PAGES = [
    {name: "systemd", labels: ["Overview", "Services", "Logs", "Terminal"], path: "/usr/share/cockpit/systemd", kind: "core", owner: "cockpit-system", disabled: false, canDisable: false},
    {name: "users", labels: ["Accounts"], path: "/usr/share/cockpit/users", kind: "core", owner: "cockpit-system", disabled: false, canDisable: true},
    {name: "storaged", labels: ["Storage"], path: "/usr/share/cockpit/storaged", kind: "package", owner: "cockpit-storaged", disabled: true, canDisable: true},
    {name: "cloud-sync", labels: ["Cloud Sync"], path: "/home/tester/.local/share/cockpit/cloud-sync", kind: "collection", installer: "cloud-sync", where: "account", disabled: false, canDisable: true}];
const PLUGINS = {plugins: {
    "storage-console": {path: "/usr/share/cockpit/storage-console", version: "0.3.1"},
    "cloud-sync": {path: "/home/tester/.local/share/cockpit/cloud-sync", version: "1.3.1"},
    "cockpit-updates": {path: "/home/tester/.local/share/cockpit/cockpit-updates", version: "%s"},
    "disk-usage": {path: "/usr/local/share/cockpit/disk-usage", version: "2.5.3"}}, installAll: true};
const NOW = Math.floor(Date.now() / 1000);
const svc = (unit, active) => ({unit, active, state: active ? "active" : "inactive", enabled: active});
const APPS = {checked: NOW - 600, apps: [
    {id: "emby", name: "Emby Server", description: "Media server for films, TV, music and photos.", kind: "github-deb", installed: true, version: "4.9.5.0",
     latest: "4.10.1.0", latestError: "", update: true, port: 8096, path: "/web/index.html", service: svc("emby-server.service", true),
     source: "https://github.com/MediaBrowser/Emby.Releases", notes: ["No /dev/dri here, so hardware transcoding is off. In Proxmox, pass the GPU through to this LXC."]},
    {id: "qbittorrent", name: "qBittorrent", description: "BitTorrent client with a web interface.", kind: "apt", installed: false, version: null,
     latest: "5.1.2-1", latestError: "", update: false, port: 8080, path: "/", service: null, source: "Ubuntu package qbittorrent-nox", notes: []},
    {id: "sonarr", name: "Sonarr", description: "Finds and organises TV series.", kind: "servarr", installed: true, version: "4.0.15.2941",
     latest: "4.0.15.2941", latestError: "", update: false, port: 8989, path: "/", service: svc("sonarr.service", true), source: "https://github.com/Sonarr/Sonarr", notes: []},
    {id: "radarr", name: "Radarr", description: "Finds and organises films.", kind: "servarr", installed: false, version: null,
     latest: null, latestError: "rate limited", update: false, port: 7878, path: "/", service: null, source: "https://github.com/Radarr/Radarr", notes: []},
    {id: "cockpit-files", name: "Files", description: "Cockpit's file manager.", kind: "cockpit-apt", installed: false, version: null,
     latest: "43-1", latestError: "", update: false, port: null, path: null, page: "/files", service: null, source: "Ubuntu package cockpit-files", notes: []}]};
const can = (run, pause, edit, del, output) => ({run, pause, edit, delete: del, output});
const TASKS = {systemd: true, cron: true, accounts: ["root", "tester"], timezone: "Etc/UTC",
    alerts: {enabled: false, url: "", hasToken: false}, tasks: [
    {id: "timer:cockpit-task-nightly-report.timer", kind: "timer", name: "Write a nightly report", unit: "cockpit-task-nightly-report.timer",
     description: "Write a nightly report", command: "echo report\necho done", user: "tester", schedule: "*-*-* 02:30:00", calendar: "*-*-* 02:30:00",
     when: "Daily at 02:30", next: NOW + 3600, last: NOW - 80000, result: "success", enabled: true, paused: false, persistent: true,
     options: {timeLimit: 60, randomDelay: 5, workdir: "/srv/work", env: ["GREETING=hello"]},
     owner: "Settings", link: null, source: "/etc/systemd/system", createdHere: true, can: can(true, true, true, true, true)},
    {id: "timer:cockpit-media-youtube@tester.timer", kind: "timer", name: "YouTube shortcuts for tester", unit: "cockpit-media-youtube@tester.timer",
     description: "", command: "", user: "root", schedule: "hourly", when: "Hourly at :00", next: NOW + 600, last: NOW - 3000, result: "failed",
     enabled: true, paused: false, owner: "Media Manager", link: "/cockpit-media-manager/youtube", source: "", createdHere: false, can: can(true, true, false, false, true)},
    {id: "timer:fstrim.timer", kind: "timer", name: "Discard unused blocks on filesystems from /etc/fstab", unit: "fstrim.timer", description: "",
     command: "/sbin/fstrim --listed-in /etc/fstab", user: "root", schedule: "weekly", when: "Weekly on Mon at 00:00", next: null, last: null,
     result: null, enabled: false, paused: false, owner: null, link: null, source: "/usr/lib/systemd/system", createdHere: false,
     scheduleOnly: true, customized: true, randomDelay: 0, can: can(true, true, true, false, true)},
    {id: "cron:/etc/cron.d/cloud-sync:aaaaaaaaaaaa:1", kind: "cron", name: "Nightly photos", description: "Nightly photos", command: "/usr/local/bin/cloud-sync run photos",
     user: "root", schedule: "15 3 * * *", when: "Daily at 03:15", next: NOW + 7200, last: null, result: null, enabled: true, paused: false,
     owner: "Cloud Sync", link: "/cloud-sync", source: "/etc/cron.d/cloud-sync", createdHere: false, can: can(true, false, false, false, true)},
    {id: "crontab:tester:bbbbbbbbbbbb:1", kind: "cron", name: "Say hello", description: "Say hello", command: "echo hello", user: "tester",
     schedule: "*/5 * * * *", when: "Every 5 minutes", next: null, last: NOW - 300, result: "success", enabled: false, paused: true,
     owner: null, link: null, source: "crontab of tester", createdHere: false, can: can(true, true, true, true, true)},
    {id: "usertimer:tester:sample-update.timer", kind: "usertimer", name: "Container auto-update", unit: "sample-update.timer", description: "",
     command: "/usr/bin/podman auto-update", user: "tester", schedule: "*-*-* 03:00:00", when: "Daily at 03:00", next: NOW + 9000,
     last: NOW - 60, result: "running", enabled: true, paused: false, owner: null, link: null, source: "tester's own systemd",
     createdHere: false, can: {run: true, pause: true, edit: false, delete: false, output: true, stop: true}},
    {id: "cron:/etc/crontab:cccccccccccc:2", kind: "cron", name: "Daily scripts in /etc/cron.daily", description: "",
     command: "test -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.daily; }", user: "root", schedule: "25 6 * * *",
     when: "Daily at 06:25", next: NOW + 20000, last: null, result: null, enabled: true, paused: false, owner: null, link: null,
     source: "/etc/crontab", createdHere: false, scripts: ["apt-compat", "dpkg", "logrotate"], anacron: false, can: can(true, false, false, false, true)}]};
const HOOKS = {systemd: true, timezone: "Etc/UTC", accounts: ["root", "tester"],
    tasks: [{id: "timer:cockpit-task-nightly-report.timer", name: "Write a nightly report"}],
    listener: {enabled: true, port: 9091, tls: true, binds: ["iface:tailscale0"], active: "active", problem: "", certificate: true, firewall: "",
        interfaces: [{interface: "lo", addresses: ["127.0.0.1"], up: true}, {interface: "eth0", addresses: ["192.0.2.10"], up: true},
                     {interface: "tailscale0", addresses: ["100.64.0.5", "fd7a:115c:a1e0::5"], up: true},
                     {interface: "docker0", addresses: ["172.17.0.1"], up: false}, {interface: "veth1a2b3c", addresses: [], up: true}]},
    hooks: [{id: "deploy-site", name: "Deploy the site", description: "Deploy the site", kind: "command", command: "cd /srv/site && git pull",
             user: "tester", allowGet: false, enabled: true, timeLimit: 15, urls: ["https://100.64.0.5:9091/hook/" + "s".repeat(43)],
             last: NOW - 600, result: "success", lastCall: {at: NOW - 600, from: "100.64.0.9", code: 202}},
            {id: "report-now", name: "Report now", description: "Report now", kind: "task", task: "timer:cockpit-task-nightly-report.timer",
             taskName: "Write a nightly report", user: "root", allowGet: true, enabled: false, timeLimit: 0,
             urls: ["https://100.64.0.5:9091/hook/" + "t".repeat(43)], last: null, result: null, lastCall: null}]};
const FEED = {timezone: "Etc/UTC", hours: 24, level: "warning", truncated: false, since: NOW - 86400,
    counts: {changes: 1, system: 1, firewall: 1, signins: 1, packages: 1, tasks: 1},
    entries: [
        {at: NOW - 60, source: "firewall", level: "warning", title: "Blocked TCP 203.0.113.50 → 192.0.2.10:3389", message: "IN=eth0 SRC=203.0.113.50 DST=192.0.2.10 PROTO=TCP DPT=3389", port: "3389"},
        {at: NOW - 120, source: "signins", level: "warning", title: "sshd", message: "Failed password for invalid user admin from 203.0.113.9 port 51515 ssh2"},
        {at: NOW - 300, source: "changes", level: "info", title: "Firewall: added inbound rule 140 Allow-EmbyServer-8096", message: "ok · by admin",
         ref: {id: "20261215T010000Z-abcdef12", action: "Firewall: added inbound rule 140 Allow-EmbyServer-8096", status: "ok", started: "2026-12-15T01:00:00+00:00"}},
        {at: NOW - 600, source: "tasks", level: "error", title: "Task nightly-report failed", message: "cockpit-task-nightly-report.service: Failed with result 'exit-code'.", unit: "cockpit-task-nightly-report.service"},
        {at: NOW - 900, source: "system", level: "error", title: "mydaemon", message: "Something broke badly\nsecond line"},
        {at: NOW - 3600, source: "packages", level: "info", title: "apt-get install -y sl", message: "Installed 3: libgpm2, sl, libncurses6"}]};
const RUNS = [{id: "a".repeat(32), start: NOW - 80000, end: NOW - 79990, result: "success", exit: "0", lines: 3},
              {id: "b".repeat(32), start: NOW - 166400, end: NOW - 162800, result: "timeout", exit: null, lines: 9}];
const NOTIFY = {enabled: false, url: "", hasToken: false, version: "1.0.0", lastSent: null, lastError: null,
    events: {tasks: true, webhooks: true, backups: true, media: true, updates: true, storage: true, firewall: true, "stale-backups": true, disk: true, restart: true, certificates: true, "plugin-updates": true},
    labels: {tasks: "Scheduled Tasks", webhooks: "Webhooks", backups: "Cloud Sync", media: "Media Manager", updates: "Updates", storage: "Storage Console", firewall: "Security",
             "stale-backups": "Backups overdue", disk: "Disk space", restart: "Restart needed", certificates: "Certificates", "plugin-updates": "Plugin updates"},
    limits: {backupDays: 3, diskPercent: 90, certDays: 14}};
window.stubSpawn = (argv, input) => {
    window.ranCommands.push(argv);
    if (argv[0] === "systemd-run") {
        window.startedJob = argv.slice(-3);
        const [action, target] = argv.slice(argv.indexOf("/usr/local/sbin/cockpit-updates-runner") + 1);
        window.jobNumber = (window.jobNumber || 0) + 1;
        STATUS.running = {id: `20261219T06000${window.jobNumber %% 10}Z-cccccccc`, action, ...(target ? {target} : {}), started: "2026-12-19T06:00:00+00:00", status: "running"};
        window.jobPolls = 0;
        return "";
    }
    if (argv[0] === "/usr/local/sbin/cockpit-scheduled-tasks-runner" && argv[1] === "tasks") return JSON.stringify(TASKS);
    const runner = argv.indexOf("/usr/local/sbin/cockpit-updates-runner");
    if (runner >= 0) {
        const [command, arg] = argv.slice(runner + 1);
        if (command === "status") {
            if (STATUS.running && ++window.jobPolls >= (window.quickJob ? 1 : 3)) {
                STATUS.history.unshift({...STATUS.running, status: "ok", finished: Math.floor(Date.now() / 1000), user: "tester"});
                STATUS.running = null;
            }
            return JSON.stringify(STATUS);
        }
        if (command === "security-updates") { window.securityArgs = argv.slice(runner + 2); STATUS.securityUpdates = {...STATUS.securityUpdates, installed: true, enabled: argv[runner + 2] === "enable", lastRun: argv[runner + 2] === "enable" ? NOW : null}; return JSON.stringify(STATUS.securityUpdates); }
        if (command === "restart-window") { window.restartArgs = argv.slice(runner + 2); STATUS.restartWindow = {enabled: argv[runner + 2] === "enable", time: argv[runner + 3] || ""}; return JSON.stringify(STATUS.restartWindow); }
        if (command === "updates") return JSON.stringify(UPDATES);
        if (command === "cockpit-packages") return JSON.stringify({packages: [
            {package: "cockpit-podman", summary: "Cockpit component for Podman containers", version: "99-1", pages: ["podman"], latest: "100-1", update: true},
            {package: "cockpit-system", summary: "Cockpit admin interface for a system", version: "350-1", pages: ["shell", "systemd", "users"], latest: "350-1", update: false}]});
        if (command === "apps") { window.appsChecked = window.appsChecked || arg === "check"; return JSON.stringify(APPS); }
        if (command === "release-availability") return JSON.stringify({state: "none", message: "Ubuntu reports no new supported release."});
        if (command === "web-redirect") return JSON.stringify({enabled: false, active: false, configured: false});
        if (command === "pages") return JSON.stringify(PAGES);
        if (command === "list-extracts") return "[]";
        if (command === "log") return /^20261219T06000\dZ-cccccccc$/.test(arg) ? `Downloading the release\nChecked against GitHub's SHA-256\n${STATUS.running ? "" : "Completed successfully.\n"}` : "Example log line\n";
        if (command === "tasks") return JSON.stringify(TASKS);
        if (command === "task-preview") {
            const request = JSON.parse(input || "{}");
            if (request.schedule && request.schedule.kind === "custom" && !request.schedule.calendar) return {fail: "Enter a calendar expression."};
            return JSON.stringify({calendar: "*-*-* 02:30:00", when: "Daily at 02:30", next: ["Wed 2026-12-16 02:30:00 UTC", "Thu 2026-12-17 02:30:00 UTC"]});
        }
        if (command === "task-output") {
            const chosen = argv[runner + 3] || RUNS[0].id;
            return JSON.stringify({unit: "cockpit-task-nightly-report.service", runs: RUNS, run: chosen,
                text: chosen === RUNS[0].id ? "2026-12-15 02:30:00  report done\n" : "2026-12-13 02:30:00  slow run\n2026-12-13 03:30:00  timed out\n"});
        }
        if (command === "logs-feed") { window.feedArgs = argv.slice(runner + 2); return JSON.stringify(FEED); }
        if (command === "hooks") return JSON.stringify(HOOKS);
        if (command === "hook-save") { window.savedHook = JSON.parse(input || "{}"); return JSON.stringify({saved: window.savedHook.name || "deploy-site"}); }
        if (command === "listener-save") { window.savedListener = JSON.parse(input || "{}"); return JSON.stringify(HOOKS.listener); }
        if (command === "hook-output") return JSON.stringify({unit: "cockpit-hook-deploy-site.service", runs: RUNS.slice(0, 1), run: RUNS[0].id,
            text: "2026-12-15 10:00:00  Already up to date.\n", calls: [{at: NOW - 600, from: "100.64.0.9", code: 202}, {at: NOW - 700, from: "100.64.0.9", code: 409}]});
        if (command && command.startsWith("hook-")) return JSON.stringify({ok: true});
        if (command === "task-save") { window.savedTask = JSON.parse(input || "{}"); return JSON.stringify({saved: "nightly-report"}); }
        if (command === "task-alerts-save") { window.savedAlerts = JSON.parse(input || "{}"); return JSON.stringify({enabled: true, url: window.savedAlerts.url, hasToken: false}); }
        if (command === "task-alerts-test") { window.alertTested = true; return JSON.stringify({sent: true}); }
        if (command === "task-save") { window.savedTask = JSON.parse(input || "{}"); return JSON.stringify({saved: "nightly-report"}); }
        if (command && command.startsWith("task-")) return JSON.stringify({ok: true});
        return "{}";
    }
    if (argv[0] === "/usr/local/sbin/cockpit-notify") {
        if (argv[1] === "save") { window.savedNotify = JSON.parse(input || "{}"); return JSON.stringify({...NOTIFY, ...window.savedNotify, hasToken: true}); }
        if (argv[1] === "test") { window.notifyTested = true; return JSON.stringify({sent: true}); }
        return JSON.stringify(NOTIFY);
    }
    if (argv[0] === "python3") return JSON.stringify(PLUGINS);
    if (argv[0] === "curl") {
        const url = argv[argv.length - 1];
        if (url.includes("api.github.com")) return JSON.stringify({tag_name: url.includes("cloud-sync") ? "v1.3.2" : "v0.1.0", published_at: "2026-12-01T00:00:00Z"});
        if (url.endsWith("src/app.js")) return 'const STORAGE_CONSOLE_VERSION = "0.3.1";\n';
        if (url.includes("cloud-sync")) return "1.3.2\n";
        if (url.includes("media-manager")) return "2.5.3\n";
        if (url.includes("cockpit-network")) return "1.0.0\n";
        return "%s\n";
    }
    return "";
};
""" % (VERSION, VERSION, VERSION)
PAGE_TITLES = {"overview": "Overview", "updates": "Package Updates", "apps": "Apps", "release": "Release Upgrade",
               "schedule": "Automatic Updates", "logs": "Logs", "tasks": "Scheduled tasks", "webhooks": "Webhooks", "firewall": "Firewall", "plugins": "Plugins", "settings": "Settings"}


def shots(page, name, ready="h1", reload=True):
    """With UI_SHOTS set to a folder: screenshots at two widths, light and dark, for reviewing layout.
    reload=False keeps what is open (a dialog or panel) instead of reloading the page."""
    folder = os.environ.get("UI_SHOTS")
    if not folder:
        return
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        if reload:
            page.reload()
        page.wait_for_selector(ready, timeout=10000)
        page.wait_for_timeout(800)
        for width in (1280, 1700):
            page.set_viewport_size({"width": width, "height": 900})
            tall = page.evaluate("Math.max(900, ...[...document.querySelectorAll('*')].map(e => e.scrollHeight))")
            page.set_viewport_size({"width": width, "height": min(int(tall) + 40, 6000)})
            page.wait_for_timeout(200)
            page.screenshot(path=f"{folder}/{PREFIX}-{name}-{scheme}-{width}.png", full_page=True)
    page.emulate_media(color_scheme="light")
    page.set_viewport_size({"width": 1280, "height": 900})


with tempfile.TemporaryDirectory() as folder:
    web = Path(folder)
    (web / "base1").mkdir()
    (web / "base1/cockpit.js").write_text((repo / "tests/ui/cockpit-stub.js").read_text())
    (web / "cockpit-updates").symlink_to(repo)
    (web / "favicon.ico").write_bytes(b"")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def end_headers(self):
            # Cockpit's policy: styles and scripts only from files, never added inline (eval is allowed only for the test's own checks).
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-eval'; connect-src 'self' ws: wss:; form-action 'self'; base-uri 'self'; object-src 'none'; font-src 'self' data:; img-src 'self' data:")
            super().end_headers()

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(web)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/cockpit-updates/index.html"
    errors = []
    with sync_playwright() as p:
        browser = (p.webkit.launch() if os.environ.get("UI_BROWSER") == "webkit" else p.chromium.launch(channel="chrome", args=["--no-sandbox"]))
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.add_init_script(SERVER)
        for n, (name, heading) in enumerate(PAGE_TITLES.items()):
            page.goto(f"{base}?n={n}#/{name}")
            page.wait_for_selector(f"h1:has-text('{heading}')", timeout=10000)
            page.wait_for_selector(".topbar .chip:has-text('Administrator')", timeout=10000)
            assert page.locator(f".topbar .brand:has-text('v{VERSION}')").count() == 1
            shots(page, name)
        # Plugins: every row's actions line up in one column, and the Cockpit pages are listed.
        page.goto(f"{base}?n=20#/plugins")
        page.wait_for_selector("text=Cockpit pages", timeout=10000)
        page.wait_for_selector("tr:has-text('Cloud Sync') >> text=Update available", timeout=10000)
        page.wait_for_selector("tr:has-text('Storage') >> text=Enable", timeout=10000)
        # Disable/Enable and Remove line up in their own columns from row to row.
        for label in ("Disable", "Remove"):
            lefts = page.locator(f"table.grid tr button:text-is('{label}'), table.grid tr button:text-is('Enable')"
                                 if label == "Disable" else f"table.grid tr button:text-is('{label}')").evaluate_all(
                "els => els.filter(e => e.closest('table').querySelector('th') && e.closest('table').innerText.includes('Comes from'))"
                ".map(e => Math.round(e.getBoundingClientRect().right))")
            assert len(lefts) >= 2 and len(set(lefts)) == 1, f"{label} buttons end at {lefts}"
        # Scheduled tasks and webhooks are in the Scheduled Tasks plugin: old links say so and open it.
        assert page.locator(".sidebar a[href='#/tasks'], .sidebar a[href='#/webhooks']").count() == 0
        page.goto(f"{base}?n=30#/tasks")
        page.click("button:text-is('Open Scheduled Tasks')")
        assert page.evaluate("window.jumped") == "/cockpit-scheduled-tasks"
        page.goto(f"{base}?n=31#/webhooks")
        page.click("button:text-is('Open Webhooks')")
        assert page.evaluate("window.jumped") == "/cockpit-webhooks"
        # The Overview still summarises tasks, from Scheduled Tasks' helper.
        page.goto(f"{base}?n=32#/overview")
        page.wait_for_selector(".panel:has-text('Scheduled tasks') >> text=1 failed", timeout=10000)
        # Recent activity shows readable times, from ISO text and from seconds alike.
        activity = page.locator(".panel:has-text('Recent activity')").inner_text()
        assert "Invalid Date" not in activity and activity.count("Dec") == 2 and "02:00" in activity, activity
        # Its own version, checked against GitHub: up to date here, so there is no Update now.
        page.wait_for_selector(f".pu >> text=Up to date (v{VERSION})", timeout=10000)
        assert page.locator(".pu button:text-is('Update now')").count() == 0
        page.click("button:text-is('See failed tasks')")
        assert page.evaluate("window.jumped") == "/cockpit-scheduled-tasks"
        # The firewall is in Security now: an old link explains that and opens it.
        assert page.locator(".sidebar a[href='#/firewall']").count() == 0
        page.goto(f"{base}?n=70#/firewall")
        page.click("button:text-is('Open Security')")
        assert page.evaluate("window.jumped") == "/cockpit-security/firewall"
        page.goto(f"{base}?n=71#/settings")
        # Notifications: one address for every plugin, the token never shown, and a test message.
        page.wait_for_selector(".panel:has-text('Notifications') input[aria-label='Send to']", timeout=10000)
        assert page.locator(".notify-event").count() == 12
        page.check(".panel:has-text('Notifications') label.check:has-text('Send notifications') input")
        page.fill("input[aria-label='Send to']", "https://ntfy.example/alerts")
        page.fill("input[aria-label='Access token']", "tk_test")
        page.uncheck(".notify-event:has-text('Media Manager') input[type=checkbox]")
        page.fill("input[data-limit=diskPercent]", "85")
        page.click("button:text-is('Save and send a test')")
        page.wait_for_function("window.notifyTested", timeout=10000)
        saved = page.evaluate("window.savedNotify")
        assert saved["enabled"] and saved["url"] == "https://ntfy.example/alerts" and saved["token"] == "tk_test", saved
        assert saved["events"]["media"] is False and saved["events"]["backups"] is True, saved
        assert saved["limits"] == {"backupDays": 3, "diskPercent": 85, "certDays": 14}, saved
        assert page.locator(".panel-title:text-is('About')").count() == 1
        page.click("button:text-is('Open Port forwarding')")
        assert page.evaluate("window.jumped") == "/cockpit-network/forwarding"
        # Logs: one timeline from every source, with filters and details.
        page.goto(f"{base}?n=80#/logs")
        page.wait_for_selector(".feed-table tr:has-text('Failed password')", timeout=10000)
        assert page.locator(".feed-table tbody tr.feed-row").count() == 6
        assert page.evaluate("window.feedArgs") == ["24", "warning"]
        tops = page.locator(".feed-toolbar > :not(.spacer)").evaluate_all("els => els.map(e => Math.round(e.getBoundingClientRect().top))")
        assert max(tops) - min(tops) < 8, f"the logs toolbar is one row: {tops}"
        page.select_option("select[aria-label='Source']", "firewall")
        assert page.locator(".feed-table tbody tr.feed-row").count() == 1
        page.click(".feed-row:has-text('Blocked TCP')")
        page.click(".feed-detail button:text-is('Open Firewall')")
        assert page.evaluate("window.jumped") == "/cockpit-security/firewall"
        page.select_option("select[aria-label='Source']", "all")
        page.fill("input[aria-label='Search logs']", "broke")
        assert page.locator(".feed-table tbody tr.feed-row").count() == 1
        page.fill("input[aria-label='Search logs']", "")
        shots(page, "logs", ready=".feed-table", reload=False)
        page.select_option("select[aria-label='Level']", "info")
        page.wait_for_function("window.feedArgs && window.feedArgs[1] === 'info'", timeout=10000)
        page.select_option("select[aria-label='Time']", "168")
        page.wait_for_function("window.feedArgs && window.feedArgs[0] === '168'", timeout=10000)
        page.click(".feed-row:has-text('Allow-EmbyServer-8096')")
        page.wait_for_selector(".feed-detail button:text-is('View the full log')", timeout=10000)
        # Apps: status, versions, an update offered, Open only for running apps, and one click starts the job.
        page.goto(f"{base}?n=43#/apps")
        page.wait_for_selector("tr[data-app='emby'] button:text-is('Update to v4.10.1.0')", timeout=10000)
        assert page.locator("tr[data-app='emby'] a:text-is('Open')").get_attribute("href").endswith(":8096/web/index.html")
        assert page.locator("tr[data-app='qbittorrent'] a:text-is('Open')").count() == 0 and page.locator("tr[data-app='qbittorrent'] button:text-is('Install')").count() == 1
        assert page.locator("tr[data-app='sonarr'] button:has-text('Update')").count() == 0 and "Proxmox" in page.locator("tr[data-app='emby']").inner_text()
        assert "couldn't check" in page.locator("tr[data-app='radarr']").inner_text()
        page.click("button:text-is('Check for new versions')")
        page.wait_for_function("window.appsChecked === true", timeout=10000)
        page.click("tr[data-app='emby'] button:text-is('Update to v4.10.1.0')")
        page.click(".modal button:text-is('Update')")
        page.wait_for_function("window.startedJob && window.startedJob.join(' ').endsWith('app-update emby')", timeout=10000)
        # Its output is shown live on the page, in the same panel Plugins uses, until it finishes.
        page.wait_for_selector(".panel:has-text('Updating Emby Server') pre:has-text('Checked against GitHub')", timeout=10000)
        page.wait_for_selector(".panel:has-text('Updating Emby Server') .badge:has-text('Finished')", timeout=15000)
        assert "Completed successfully." in page.locator("#install-log").inner_text()
        shots(page, "apps-job", reload=False)
        page.click(".panel:has-text('Updating Emby Server') button:text-is('Close')")
        # Cockpit Files is on the Plugins page (not Apps), installed with the same job and output.
        assert page.locator("tr[data-app='cockpit-files']").count() == 0
        page.goto(f"{base}?n=45#/plugins")
        page.wait_for_selector(".panel:has-text('Installed plugins') tr[data-app='cockpit-files'] button:text-is('Install')", timeout=10000)
        assert page.locator(".panel-title:has-text('Cockpit plugins from Ubuntu')").count() == 0, "one table, not a section of its own"
        # Other Cockpit plugins installed from packages: an update when apt has one, nothing to do otherwise.
        assert page.locator("tr[data-package='cockpit-podman'] button:text-is('Update')").count() == 1
        assert page.locator("tr[data-package='cockpit-system'] button:text-is('Update')").count() == 0
        assert "Up to date (350-1)" in page.locator("tr[data-package='cockpit-system']").inner_text()
        page.click("tr[data-app='cockpit-files'] button:text-is('Install')")
        page.click(".modal button:text-is('Install')")
        page.wait_for_function("window.startedJob && window.startedJob.join(' ').endsWith('app-install cockpit-files')", timeout=10000)
        page.wait_for_selector(".job-panel .badge:has-text('Finished')", timeout=15000)
        page.click(".job-panel button:text-is('Close')")
        page.click("tr[data-package='cockpit-podman'] button:text-is('Update')")
        page.click(".modal button:text-is('Update')")
        page.wait_for_function("window.startedJob && window.startedJob.join(' ').endsWith('package-update cockpit-podman')", timeout=10000)
        page.wait_for_selector(".job-panel .badge:has-text('Finished')", timeout=15000)
        page.click(".job-panel button:text-is('Close')")
        # Package updates use the same panel.
        page.goto(f"{base}?n=44#/updates")
        page.evaluate("window.quickJob = true")  # finished before the page first looks: still found, by its new record
        page.click("button:text-is('Preview available updates')")
        page.wait_for_selector(".panel:has-text('Preview updates') .badge:has-text('Finished')", timeout=15000)
        # Security updates come first and are marked; a restart window can be set.
        page.goto(f"{base}?n=40#/updates")
        page.wait_for_selector(".banner >> text=1 security update", timeout=10000)
        assert page.locator("tbody tr").first.locator("text=Security").count() == 1 and "openssl" in page.locator("tbody tr").first.inner_text()
        page.goto(f"{base}?n=41#/overview")
        page.wait_for_selector(".ck-tile:has-text('Package updates') >> text=1 security", timeout=10000)
        assert page.locator(".banner >> text=A package has requested a restart").count() == 1
        page.goto(f"{base}?n=42#/schedule")
        page.wait_for_selector(".panel:has-text('Restart when needed')", timeout=10000)
        page.fill("input[aria-label='Restart time']", "04:30")
        page.click(".panel:has-text('Restart when needed') button:text-is('Turn on')")
        page.wait_for_function("window.restartArgs && window.restartArgs[0] === 'enable' && window.restartArgs[1] === '04:30'", timeout=10000)
        # Automatic security updates: off and not installed, then turned on (which installs unattended-upgrades).
        panel = page.locator(".panel:has(.panel-title:has-text('Automatic security updates'))")
        assert panel.locator(":text(\"unattended-upgrades isn't installed\")").count() == 1
        panel.locator("button:has-text('Turn on')").click()
        page.wait_for_function("window.securityArgs && window.securityArgs[0] === 'enable'", timeout=10000)
        page.wait_for_selector(".panel:has(.panel-title:has-text('Automatic security updates')) .badge:has-text('On')", timeout=10000)
        page.locator(".panel:has(.panel-title:has-text('Automatic security updates')) button:has-text('Turn off')").click()
        page.wait_for_function("window.securityArgs && window.securityArgs[0] === 'disable'", timeout=10000)
        # Limited access: a lock screen, except for Plugins (which only reads GitHub).
        locked = browser.new_page(viewport={"width": 1280, "height": 900})
        locked.add_init_script("window.limitedAccess = true;")
        locked.add_init_script(SERVER)
        locked.goto(f"{base}?n=95#/overview")
        locked.wait_for_selector("h1:text-is('Administrative access needed')", timeout=10000)
        locked.goto(f"{base}?n=96#/plugins")
        locked.wait_for_selector("h1:text-is('Plugins')", timeout=10000)
        locked.close()
        browser.close()
    server.shutdown()
    assert not errors, "\n".join(errors)
print(f"All {len(PAGE_TITLES)} Updates pages drew in Chrome without errors; the Plugins page lines up, and links to Network and Scheduled Tasks work.")
