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
        {id: "20261213T020000Z-aaaaaaaa", action: "scheduled", status: "ok", started: 1765591200, finished: 1765591260, user: "tester"},
        {id: "20261212T101059Z-bbbbbbbb", action: "Plugins: install or update all", status: "error", started: 1765534259, finished: 1765534300, user: "tester"}],
    timers: [{name: "Settings daily updates", state: "active", next: "Mon 2026-12-14 02:30"}], rebootRequired: false};
const UPDATES = {upgraded: 2, new: 0, held: 1, complete: true, packages: [
    {name: "openssl", installed: "3.0.13-0ubuntu3.4", candidate: "3.0.13-0ubuntu3.5", action: "upgrade"},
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
    "cockpit-settings": {path: "/home/tester/.local/share/cockpit/cockpit-settings", version: "%s"},
    "disk-usage": {path: "/usr/local/share/cockpit/disk-usage", version: "2.5.3"}}, installAll: true};
const NOW = Math.floor(Date.now() / 1000);
const can = (run, pause, edit, del, output) => ({run, pause, edit, delete: del, output});
const TASKS = {systemd: true, cron: true, accounts: ["root", "tester"], timezone: "Australia/Adelaide",
    alerts: {enabled: false, url: "", hasToken: false}, tasks: [
    {id: "timer:cockpit-task-nightly-report.timer", kind: "timer", name: "Write a nightly report", unit: "cockpit-task-nightly-report.timer",
     description: "Write a nightly report", command: "echo report\necho done", user: "tester", schedule: "*-*-* 02:30:00", calendar: "*-*-* 02:30:00",
     when: "Daily at 02:30", next: NOW + 3600, last: NOW - 80000, result: "success", enabled: true, paused: false, persistent: true,
     options: {timeLimit: 60, randomDelay: 5, workdir: "/srv/work", env: ["GREETING=hello"]},
     owner: "Settings", link: null, source: "/etc/systemd/system", createdHere: true, can: can(true, true, true, true, true)},
    {id: "timer:cockpit-media-youtube@tester.timer", kind: "timer", name: "YouTube shortcuts for tester", unit: "cockpit-media-youtube@tester.timer",
     description: "", command: "", user: "root", schedule: "hourly", when: "Hourly at :00", next: NOW + 600, last: NOW - 3000, result: "failed",
     enabled: true, paused: false, owner: "Media Manager", link: "/disk-usage/youtube", source: "", createdHere: false, can: can(true, true, false, false, true)},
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
const HOOKS = {systemd: true, timezone: "Australia/Adelaide", accounts: ["root", "tester"],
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
const rule = (name, priority, direction, action, ports, protocol, source, extra = {}) => ({name, priority, direction, action,
    destinationPorts: ports, protocol, source, sourcePorts: "*", destination: {kind: "any"}, iface: "", description: "", ...extra});
const FW = {installed: true, canInstall: true, firewalld: false, active: true, cockpitPort: 9090, sshPort: 22, timezone: "Australia/Adelaide",
    interfaces: ["lo", "eth0", "tailscale0"], lockout: false, access: {cockpit: "some", ssh: "anywhere"},
    defaults: {incoming: "deny", outgoing: "allow", routed: "deny", ipv6: true, logging: "low"},
    tags: {Tailscale: ["100.64.0.0/10", "fd7a:115c:a1e0::/48"], PrivateNetworks: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"], LocalNetwork: ["192.0.2.0/24"]},
    rules: [rule("Allow-SSH", 100, "inbound", "allow", "22", "tcp", {kind: "any"}, {description: "Keeps SSH reachable"}),
            rule("AllowTailscaleCockpitInbound", 110, "inbound", "allow", "9090", "tcp", {kind: "tag", tag: "Tailscale"}),
            rule("Deny-Bad-Host", 120, "inbound", "deny", "*", "any", {kind: "ip", addresses: ["198.51.100.7", "203.0.113.0/24"]}),
            rule("Block-SMTP", 200, "outbound", "deny", "25", "tcp", {kind: "any"}),
            rule("Allow-Old-App", 130, "inbound", "allow", "7000", "tcp", {kind: "any"}, {enabled: false})],
    foreign: [{spec: "route allow in on wg0 out on eth0", comment: "", route: true}],
    ports: [{port: 22, proto: "tcp", process: "sshd", addresses: ["all"], allowed: "anywhere"},
            {port: 8096, proto: "tcp", process: "EmbyServer", addresses: ["all"], allowed: null},
            {port: 9090, proto: "tcp", process: "systemd", addresses: ["all"], allowed: "some"}],
    blocked: [{at: NOW - 120, from: "203.0.113.50", to: "192.0.2.10", proto: "tcp", port: "3389", iface: "eth0"}]};
const FEED = {timezone: "Australia/Adelaide", hours: 24, level: "warning", truncated: false, since: NOW - 86400,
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
window.stubSpawn = (argv, input) => {
    window.ranCommands.push(argv);
    const runner = argv.indexOf("/usr/local/sbin/cockpit-settings-runner");
    if (runner >= 0) {
        const [command, arg] = argv.slice(runner + 1);
        if (command === "status") return JSON.stringify(STATUS);
        if (command === "updates") return JSON.stringify(UPDATES);
        if (command === "release-availability") return JSON.stringify({state: "none", message: "Ubuntu reports no new supported release."});
        if (command === "web-redirect") return JSON.stringify({enabled: false, active: false, configured: false});
        if (command === "pages") return JSON.stringify(PAGES);
        if (command === "list-extracts") return "[]";
        if (command === "log") return "Example log line\n";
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
        if (command === "firewall") return JSON.stringify(FW);
        if (command === "firewall-rules") {
            const request = JSON.parse(input || "{}");
            window.fwRequests = (window.fwRequests || []).concat([request]);
            if (request.rule && request.rule.action === "deny" && request.rule.destinationPorts === "*" && !request.acceptLockout)
                return {fail: "LOCKOUT: After this change no inbound rule allows Cockpit's port 9090."};
            return JSON.stringify({changed: "saved"});
        }
        if (command === "firewall-enable" || command === "firewall-settings") { window.fwOther = JSON.parse(input || "{}"); return JSON.stringify({active: true, added: [], changed: []}); }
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
    if (argv[0] === "python3") return JSON.stringify(PLUGINS);
    if (argv[0] === "curl") {
        const url = argv[argv.length - 1];
        if (url.includes("api.github.com")) return JSON.stringify({tag_name: url.includes("cloud-sync") ? "v1.3.2" : "v0.1.0", published_at: "2026-12-01T00:00:00Z"});
        if (url.endsWith("src/app.js")) return 'const STORAGE_CONSOLE_VERSION = "0.3.1";\n';
        if (url.includes("cloud-sync")) return "1.3.2\n";
        if (url.includes("media-manager")) return "2.5.3\n";
        if (url.includes("tailscale")) return "0.1.1\n";
        return "%s\n";
    }
    return "";
};
""" % (VERSION, VERSION, VERSION)
PAGE_TITLES = {"overview": "Overview", "updates": "Package Updates", "release": "Release Upgrade",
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
    (web / "cockpit-settings").symlink_to(repo)
    (web / "favicon.ico").write_bytes(b"")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(web)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/cockpit-settings/index.html"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--no-sandbox"])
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
        # Scheduled tasks: owners, states and results show; actions line up; filters, output and the dialogs work.
        page.goto(f"{base}?n=30#/tasks")
        page.wait_for_selector(".task-table tr:has-text('Nightly photos') >> text=Managed by Cloud Sync", timeout=10000)
        assert page.locator(".task-table tr:has-text('Say hello') >> text=Disabled").count() == 1
        assert page.locator(".task-table tr:has-text('Discard unused') >> text=Disabled").count() == 1
        assert page.locator(".task-table tr:has-text('Discard unused') button:text-is('Enable')").count() == 1
        assert page.locator(".task-table tr:has-text('YouTube') >> text=Failed").count() == 1
        assert page.locator(".task-table tr:has-text('Container auto-update') button:text-is('Stop')").count() == 1, "a running task offers Stop"
        assert page.locator(".task-table tr:has-text('cron.daily') >> text=Runs 3 scripts: apt-compat, dpkg, logrotate").count() == 1
        assert page.locator("text=in the server's time zone, Australia/Adelaide").count() == 1
        assert page.locator(".task-table th:text-is('Last status')").count() == 1
        for column in range(1, 6):  # three over two, or five in a row
            rights = page.locator(f".task-table tbody tr .task-actions > :nth-child({column})").evaluate_all(
                "els => els.map(e => Math.round(e.getBoundingClientRect().right))")
            assert len(rights) == 7 and len(set(rights)) == 1, f"action column {column} ends at {rights}"
        page.click(".seg button:has-text('Disabled')")
        assert page.locator(".task-table tbody tr").count() == 2
        page.click(".seg button:has-text('Accounts')")
        assert page.locator(".task-table tbody tr").count() == 2
        page.click(".seg button:has-text('Failed')")
        assert page.locator(".task-table tbody tr").count() == 1
        page.click(".seg button:has-text('Plugins')")
        assert page.locator(".task-table tbody tr").count() == 2
        page.click(".seg button:has-text('All')")
        page.fill(".task-toolbar input", "hello")
        assert page.locator(".task-table tbody tr").count() == 1
        page.fill(".task-toolbar input", "")
        page.click(".task-table tr:has-text('Write a nightly report') button:text-is('History')")
        page.wait_for_selector("pre.task-output:has-text('report done')", timeout=10000)
        assert page.locator(".run-table tbody tr").count() == 2 and page.locator(".run-table >> text=Timed out").count() == 1
        page.click(".run-table tr:has-text('Timed out') button:text-is('Show output')")
        page.wait_for_selector("pre.task-output:has-text('slow run')", timeout=10000)
        shots(page, "tasks-output", ready="pre.task-output", reload=False)
        # Alerts: saved with the address, then a test is sent.
        page.check(".panel:has-text('Failure alerts') input[type=checkbox]")
        page.fill("input[aria-label='Send alerts to']", "https://ntfy.sh/example-topic")
        page.click("button:text-is('Save and send a test')")
        page.wait_for_function("window.alertTested", timeout=10000)
        assert page.evaluate("window.savedAlerts") == {"enabled": True, "url": "https://ntfy.sh/example-topic"}
        page.click("button:text-is('New task')")
        page.wait_for_selector(".task-preview:has-text('Daily at 02:30')", timeout=10000)
        page.select_option("select[aria-label='Start from']", "docker")
        assert page.input_value("input[aria-label='Working folder']") == "/srv/compose" and page.locator(".more-options[open]").count() == 1
        assert "docker compose pull" in page.input_value("textarea[aria-label='Command']")
        page.select_option("select[aria-label='Start from']", "")
        page.fill("input[aria-label='Name']", "nightly-backup")
        page.fill("textarea[aria-label='Command']", "rsync -a /srv/data /mnt/backup/")
        page.select_option("select[aria-label='How often']", "weekly")
        assert page.locator(".days").is_visible() and not page.locator("input[aria-label='Day of the month']").is_visible()
        shots(page, "tasks-new", ready=".task-preview", reload=False)
        page.locator(".modal button:has-text('Create')").click()
        page.wait_for_function("window.savedTask", timeout=10000)
        saved = page.evaluate("window.savedTask")
        assert saved["name"] == "nightly-backup" and saved["schedule"]["kind"] == "weekly" and saved["schedule"]["days"] == ["Mon"], saved
        assert saved["timeLimit"] == 60 and saved["workdir"] == "/srv/compose" and saved["env"] == [], saved
        # Editing a task made here shows its extra options.
        page.wait_for_selector(".modal", state="detached", timeout=10000)
        page.click(".task-table tr:has-text('Write a nightly report') button:text-is('Edit')")
        page.wait_for_selector(".more-options[open]", timeout=10000)
        assert page.input_value("select[aria-label='Stop after']") == "60" and page.input_value("textarea[aria-label='Environment variables']") == "GREETING=hello"
        shots(page, "tasks-edit-timer", ready=".more-options[open]", reload=False)
        page.click(".modal button:text-is('Cancel')")
        page.click(".task-table tr:has-text('Say hello') button:text-is('Edit')")
        page.wait_for_selector("input[aria-label='Cron schedule']", timeout=10000)
        assert page.input_value("input[aria-label='Cron schedule']") == "*/5 * * * *"
        shots(page, "tasks-edit-cron", ready="input[aria-label='Cron schedule']", reload=False)
        # A package timer's schedule can be changed, and restored.
        page.goto(f"{base}?n=50#/tasks")
        page.click(".task-table tr:has-text('Discard unused') button:text-is('Schedule')")
        page.wait_for_selector(".modal >> text=Restore the package's schedule", timeout=10000)
        page.select_option(".modal select[aria-label='How often']", "daily")
        page.fill(".modal input[aria-label='At']", "04:45")
        shots(page, "tasks-schedule", ready=".modal .task-preview", reload=False)
        page.locator(".modal button:text-is('Save')").click()
        page.wait_for_function("window.savedTask && window.savedTask.id === 'timer:fstrim.timer'", timeout=10000)
        assert page.evaluate("window.savedTask") == {"id": "timer:fstrim.timer", "schedule": {"kind": "daily", "time": "04:45"}, "randomDelay": 0}
        # Webhooks: the list, history with calls, a new webhook that starts a task, and the listener's addresses.
        page.goto(f"{base}?n=60#/webhooks")
        page.wait_for_selector(".hook-table tr:has-text('Deploy the site') >> text=100.64.0.9", timeout=10000)
        assert page.locator(".hook-table tr:has-text('Report now') >> text=Disabled").count() == 1
        assert page.locator(".hook-table tr:has-text('Report now') button:text-is('Enable')").count() == 1
        assert page.locator(".hook-table .hook-url .mono:text-is('100.64.0.5:9091')").count() == 2, "the list shows where, not the secret"
        assert "s" * 43 not in page.locator(".hook-table").inner_html(), "secrets aren't in the list"
        for column in range(1, 6):
            rights = page.locator(f".hook-table tbody tr .task-actions > :nth-child({column})").evaluate_all(
                "els => els.map(e => Math.round(e.getBoundingClientRect().right))")
            assert len(rights) == 2 and len(set(rights)) == 1, f"webhook action column {column} ends at {rights}"
        page.click(".hook-table tr:has-text('Deploy the site') button:text-is('History')")
        page.wait_for_selector(".task-history >> text=409 Already running", timeout=10000)
        shots(page, "webhooks", ready=".task-history", reload=False)
        page.click("button:text-is('New webhook')")
        page.fill(".modal input[aria-label='Name']", "report-now-2")
        page.select_option(".modal select[aria-label='What it does']", "task")
        assert not page.locator(".modal textarea[aria-label='Command']").is_visible()
        shots(page, "webhooks-new", ready=".modal", reload=False)
        page.locator(".modal button:text-is('Create')").click()
        page.wait_for_function("window.savedHook", timeout=10000)
        hook = page.evaluate("window.savedHook")
        assert hook["kind"] == "task" and hook["task"] == "timer:cockpit-task-nightly-report.timer" and hook["name"] == "report-now-2", hook
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        assert page.locator(".bind-list input[value='iface:tailscale0']").is_checked()
        assert page.locator(".bind-list input[value='addr:100.64.0.5']").is_disabled(), "a chosen interface includes its addresses"
        assert page.locator(".bind-list input[value^='iface:veth']").count() == 0, "container links are left out"
        names = page.locator(".bind-if .bind-name .mono").all_inner_texts()
        assert names == ["tailscale0", "eth0", "docker0", "lo"], names
        page.check(".bind-list input[value='addr:192.0.2.10']")
        page.locator(".panel:has-text('Listener')").scroll_into_view_if_needed()
        shots(page, "webhooks-listener", ready=".bind-list", reload=False)
        page.click(".panel:has-text('Listener') button:text-is('Save')")
        page.wait_for_function("window.savedListener", timeout=10000)
        listener = page.evaluate("window.savedListener")
        assert sorted(listener.pop("binds")) == ["addr:192.0.2.10", "iface:tailscale0"] and listener == {"enabled": True, "port": 9091, "tls": True}, listener
        # Firewall: NSG-style rule tables with default rules, the rule editor, and confirming a lockout.
        page.goto(f"{base}?n=70#/firewall")
        page.wait_for_selector(".fw-table tr:has-text('AllowTailscaleCockpitInbound') >> text=Tailscale", timeout=10000)
        assert page.locator(".fw-table tbody tr:not(.default-rule)").count() == 4
        assert page.locator(".fw-table tr:has-text('Allow-Old-App') >> text=Disabled").count() == 1
        assert page.locator(".fw-table tr:has-text('Allow-Old-App') button:text-is('Enable')").count() == 1
        assert page.locator(".fw-table tr.default-rule").count() == 4 and page.locator(".fw-table >> text=DenyAllInBound").count() == 1
        assert page.locator(".fw-table tr:has-text('Deny-Bad-Host') >> text=+1").count() == 1
        assert page.locator(".ports-table tr:has-text('EmbyServer') >> text=Blocked").count() == 1
        tops = page.locator(".fw-toolbar > :not(.spacer)").evaluate_all("els => els.map(e => Math.round(e.getBoundingClientRect().top))")
        assert max(tops) - min(tops) < 8, f"the rules toolbar is one row: {tops}"
        for column in (1, 2, 3):
            rights = page.locator(f".fw-table tbody tr:not(.default-rule) .fw-actions > :nth-child({column})").evaluate_all(
                "els => els.map(e => Math.round(e.getBoundingClientRect().right))")
            assert len(set(rights)) == 1, f"firewall action column {column} lines up: {rights}"
        clipped = page.evaluate("""[...document.querySelectorAll('.fw-table .fw-actions .btn')].filter(b => {
            const td = b.closest('td'), c = td.getBoundingClientRect(), r = b.getBoundingClientRect(), pad = parseFloat(getComputedStyle(td).paddingLeft); return r.left < c.left + pad - 1 || r.right > c.right + 1 }).length""")
        assert clipped == 0, f"{clipped} firewall buttons stick out of their cell"
        shots(page, "firewall", ready=".fw-table", reload=False)
        page.click(".fw-toolbar .seg button:has-text('Outbound')")
        assert page.locator(".fw-table tbody tr:not(.default-rule)").count() == 1 and page.locator(".fw-table >> text=AllowAllOutBound").count() == 1
        page.click(".fw-toolbar .seg button:has-text('Inbound')")
        page.click(".ports-table tr:has-text('EmbyServer') button:text-is('Add inbound rule')")
        page.wait_for_selector(".modal input[aria-label='Destination port ranges']", timeout=10000)
        assert page.input_value(".modal input[aria-label='Destination port ranges']") == "8096" and page.input_value(".modal input[aria-label='Priority']") == "140"
        page.click(".modal [aria-label='Source'] button:text-is('Service tag')")
        page.select_option(".modal select[aria-label='Source service tag']", "Tailscale")
        shots(page, "firewall-rule", ready=".modal", reload=False)
        page.locator(".modal button:text-is('Add')").click()
        page.wait_for_function("window.fwRequests && window.fwRequests.length === 1", timeout=10000)
        saved = page.evaluate("window.fwRequests[0]")["rule"]
        assert saved["destinationPorts"] == "8096" and saved["protocol"] == "tcp" and saved["source"] == {"kind": "tag", "tag": "Tailscale"} \
            and saved["priority"] == 140 and saved["name"] == "Allow-EmbyServer-8096" and saved["direction"] == "inbound", saved
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        page.click("button:text-is('Add')")
        page.select_option(".modal select[aria-label='Service']", "HTTPS")
        assert page.input_value(".modal input[aria-label='Destination port ranges']") == "443"
        assert page.input_value(".modal input[aria-label='Name']") == "AllowAnyHTTPSInbound", page.input_value(".modal input[aria-label='Name']")
        page.fill(".modal input[aria-label='Destination port ranges']", "*")
        page.click(".modal [aria-label='Action'] button:text-is('Deny')")
        page.once("dialog", lambda d: d.accept())
        page.locator(".modal button:text-is('Add')").click()
        page.wait_for_function("window.fwRequests.length === 3", timeout=10000)
        assert page.evaluate("window.fwRequests[2]")["acceptLockout"] is True, "a lockout is only made after confirming"
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        page.click(".fw-table tr:has-text('Allow-Old-App') button:text-is('Enable')")
        page.wait_for_function("window.fwRequests.length === 4", timeout=10000)
        assert page.evaluate("window.fwRequests[3]") == {"op": "toggle", "name": "Allow-Old-App", "enabled": True}
        # Export downloads the rules; Import reads an Azure NSG rule list.
        with page.expect_download() as download:
            page.click("button:text-is('Export')")
        exported = json.loads(Path(download.value.path()).read_text())
        assert exported["format"] == "cockpit-settings-firewall" and len(exported["rules"]) == 5 and exported["defaults"]["incoming"] == "deny"
        azure = [{"name": "AllowHTTPS", "properties": {"priority": 300, "direction": "Inbound", "access": "Allow", "protocol": "Tcp",
                  "sourceAddressPrefix": "Internet", "sourcePortRange": "*", "destinationAddressPrefix": "*", "destinationPortRange": "443"}},
                 {"name": "AllowVnet", "properties": {"priority": 310, "direction": "Inbound", "access": "Allow", "protocol": "*",
                  "sourceAddressPrefix": "VirtualNetwork", "sourcePortRange": "*", "destinationAddressPrefix": "*", "destinationPortRanges": ["80", "8000-8100"]}},
                 {"name": "DenyPing", "properties": {"priority": 320, "direction": "Inbound", "access": "Deny", "protocol": "Icmp",
                  "sourceAddressPrefix": "*", "sourcePortRange": "*", "destinationAddressPrefix": "*", "destinationPortRange": "*"}}]
        page.click("button:text-is('Import')")
        page.set_input_files(".modal input[type=file]", files=[{"name": "nsg.json", "mimeType": "application/json", "buffer": json.dumps(azure).encode()}])
        page.wait_for_selector(".fw-import-preview >> text=2 rules", timeout=10000)
        assert page.locator(".fw-import-preview >> text=DenyPing: protocol Icmp").count() == 1
        shots(page, "firewall-import", ready=".fw-import-preview table", reload=False)
        page.locator(".modal button:text-is('Import')").click()
        page.wait_for_function("window.fwRequests.length === 5", timeout=10000)
        loaded = page.evaluate("window.fwRequests[4]")
        assert loaded["op"] == "load" and loaded["mode"] == "merge" and [r["name"] for r in loaded["rules"]] == ["AllowHTTPS", "AllowVnet"]
        assert loaded["rules"][1]["source"] == {"kind": "tag", "tag": "LocalNetwork"} and loaded["rules"][1]["destinationPorts"] == "80,8000-8100"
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
        page.wait_for_selector(".feed-detail >> text=Open Firewall", timeout=10000)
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
        # Overview: a Scheduled tasks summary with the failed task.
        page.goto(f"{base}?n=40#/overview")
        page.wait_for_selector(".panel:has-text('Scheduled tasks') >> text=1 failed", timeout=10000)
        page.click("button:text-is('See failed tasks')")
        page.wait_for_selector(".seg button.on:has-text('Failed')", timeout=10000)
        browser.close()
    server.shutdown()
    assert not errors, "\n".join(errors)
print(f"All {len(PAGE_TITLES)} Settings pages drew in Chrome without errors; the Cockpit pages and Scheduled tasks buttons line up, and the task dialogs work.")
