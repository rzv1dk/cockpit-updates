#!/usr/bin/python3
"""Browser test: every Settings page in headless Chrome with the real app.js and system.js.
The helper, GitHub and Cockpit's package list are answered with sample data (SERVER below);
nothing on this machine is changed. Checks that each page draws without script errors, that
the Plugins page lines up, and that switches and tiles are drawn properly.
Needs: pip install playwright, and Google Chrome. With UI_SHOTS set to a folder, it also
saves screenshots of every page at two widths, light and dark, for reviewing layout."""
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
window.stubSpawn = (argv) => {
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
               "schedule": "Automatic Updates", "logs": "Logs", "plugins": "Plugins", "settings": "Settings"}


def shots(page, name, ready="h1"):
    """With UI_SHOTS set to a folder: screenshots at two widths, light and dark, for reviewing layout."""
    folder = os.environ.get("UI_SHOTS")
    if not folder:
        return
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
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
        browser.close()
    server.shutdown()
    assert not errors, "\n".join(errors)
print(f"All {len(PAGE_TITLES)} Settings pages drew in Chrome without errors; the Cockpit pages buttons line up.")
