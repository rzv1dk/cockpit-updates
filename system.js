"use strict";

const SYS = (() => {
    const RUNNER = "/usr/local/sbin/cockpit-updates-runner";
    function run(argv, admin = true) {
        return new Promise((resolve, reject) => {
            const p = cockpit.spawn(argv, { ...(admin ? { superuser: "require" } : {}), err: "message" });
            p.then(resolve, e => reject(new Error((e && e.message) || String(e))));
        });
    }
    /* Scheduled Tasks' helper, for the Overview's summary (when that plugin is installed). */
    const scheduledTasks = async () => JSON.parse(await run(["/usr/local/sbin/cockpit-scheduled-tasks-runner", "tasks"]));
    async function logsFeed(hours, level) {
        if (![1, 6, 24, 168, 720].includes(hours) || !["error", "warning", "info"].includes(level)) throw new Error("Invalid log filter.");
        return JSON.parse(await run([RUNNER, "logs-feed", String(hours), level]));
    }
    const status = async () => JSON.parse(await run([RUNNER, "status"]));
    const updates = async () => JSON.parse(await run([RUNNER, "updates"]));
    const releaseAvailability = async () => JSON.parse(await run([RUNNER, "release-availability"]));
    async function githubLatest(repo = "rzv1dk/cockpit-updates") {
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("Invalid repository.");
        const out = await run(["curl", "-fsSL", "--connect-timeout", "10", "--max-time", "20",
            "--proto", "=https", "--proto-redir", "=https",
            `https://api.github.com/repos/${repo}/releases/latest`], false);
        const result = JSON.parse(out);
        if (!/^v\d+\.\d+\.\d+$/.test(result.tag_name || "") || result.draft || result.prerelease)
            throw new Error("GitHub did not return a valid stable release.");
        return { tag: result.tag_name, published: result.published_at || "" };
    }
    function compareVersions(a, b) {
        const parse = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v || "");
        const x = parse(a), y = parse(b);
        if (!x || !y) return null;
        for (let i = 1; i <= 3; i++) {
            if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]) ? 1 : -1;
        }
        return 0;
    }
    const log = id => {
        if (!/^\d{8}T\d{6}Z-[0-9a-f]{8}$/.test(id)) throw new Error("Invalid log ID.");
        return run([RUNNER, "log", id]);
    };
    const clear = async () => JSON.parse(await run([RUNNER, "clear"]));
    const extract = async (detailed = false) =>
        JSON.parse(await run([RUNNER, detailed ? "configuration" : "extract"], false));
    const schedule = (action, time) => {
        if (!["enable", "disable"].includes(action)) throw new Error("Invalid schedule action.");
        if (action === "enable" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Enter a valid HH:MM time.");
        return run([RUNNER, "schedule", action, ...(action === "enable" ? [time] : [])]);
    };
    const securityUpdates = action => {
        if (!["enable", "disable"].includes(action)) throw new Error("Invalid action.");
        return run([RUNNER, "security-updates", action]).then(out => JSON.parse(out));
    };
    const restartWindow = (action, time) => {
        if (!["enable", "disable"].includes(action)) throw new Error("Invalid restart window action.");
        if (action === "enable" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Enter a valid HH:MM time.");
        return run([RUNNER, "restart-window", action, ...(action === "enable" ? [time] : [])]);
    };
    const APP_ACTIONS = ["app-install", "app-update", "app-remove"];
    const PACKAGE_ACTIONS = ["package-update"];
    const start = (action, target = "") => {
        if (![...["update", "upgrade", "preview", "preflight", "release"], ...APP_ACTIONS, ...PACKAGE_ACTIONS].includes(action)) throw new Error("Invalid operation.");
        if (PACKAGE_ACTIONS.includes(action) && !/^cockpit[a-z0-9.+-]{0,60}$/.test(target)) throw new Error("Invalid package.");
        if (action === "release" && !/^\d{2}\.\d{2}$/.test(target)) throw new Error("Invalid target release.");
        if (APP_ACTIONS.includes(action) && !/^[a-z][a-z0-9-]{1,31}$/.test(target)) throw new Error("Invalid app.");
        const unit = `cockpit-updates-${action}-${Date.now()}`;
        return run(["systemd-run", "--quiet", "--no-block", "--collect", `--unit=${unit}`,
            `--description=Cockpit Updates ${action}${target ? ` ${target}` : ""}`, RUNNER, action, ...(target ? [target] : [])]);
    };
    /* The app catalogue: what's installed, the newest versions (check asks the publishers again now). */
    const apps = async (check = false) => JSON.parse(await run([RUNNER, "apps", ...(check ? ["check"] : [])]));
    /* Other Cockpit plugins installed from packages, with apt's newer version if there is one. */
    const cockpitPackages = async () => JSON.parse(await run([RUNNER, "cockpit-packages"]));
    /* The Cockpit plugins this page manages: Cockpit package name, GitHub repository and
       where each keeps its version. Updates for the others are made in their own Settings. */
    // versionFile: where each repository's main branch states its version; installer: the
    // name install-all.sh uses for it.
    const PLUGINS = [
        { id: "storage-console", name: "Storage Console", repo: "rzv1dk/cockpit-storage-console", open: "/storage-console/settings",
          versionFile: "src/app.js", installer: "storage-console" },
        { id: "cloud-sync", name: "Cloud Sync", repo: "rzv1dk/cockpit-cloud-sync", open: "/cloud-sync/settings",
          versionFile: "VERSION", installer: "cloud-sync" },
        { id: "cockpit-updates", name: "Updates", repo: "rzv1dk/cockpit-updates", open: "/cockpit-updates/settings",
          versionFile: "VERSION", installer: "updates" },
        { id: "cockpit-media-manager", legacy: ["disk-usage"], name: "Media Manager", repo: "rzv1dk/cockpit-media-manager", open: "/cockpit-media-manager/settings",
          versionFile: "payload/VERSION", installer: "media-manager" },
        { id: "cockpit-scheduled-tasks", name: "Scheduled Tasks", repo: "rzv1dk/cockpit-scheduled-tasks", open: "/cockpit-scheduled-tasks",
          versionFile: "VERSION", installer: "scheduled-tasks" },
        { id: "cockpit-webhooks", name: "Webhooks", repo: "rzv1dk/cockpit-webhooks", open: "/cockpit-webhooks",
          versionFile: "VERSION", installer: "webhooks" },
        { id: "cockpit-network", name: "Network", repo: "rzv1dk/cockpit-network", open: "/cockpit-network/status",
          versionFile: "VERSION", installer: "network" },
        { id: "cockpit-security", name: "Security", repo: "rzv1dk/cockpit-security", open: "/cockpit-security/overview",
          versionFile: "VERSION", installer: "security" },
    ];
    const INSTALL_ALL = "/usr/local/sbin/cockpit-plugins-update";
    const accountName = user => {
        if (!/^[A-Za-z0-9._-]+$/.test(user || "")) throw new Error("Unknown Cockpit account.");
        return user;
    };
    /* Every page in Cockpit's menu for this account, with where it comes from. */
    const pages = async user => JSON.parse(await run([RUNNER, "pages", accountName(user)]));
    async function setPageEnabled(user, name, enabled) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name || "")) throw new Error("Invalid page name.");
        return JSON.parse(await run([RUNNER, enabled ? "enable-page" : "disable-page", accountName(user), name]));
    }
    async function removePage(user, name, dryRun) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name || "")) throw new Error("Invalid page name.");
        return JSON.parse(await run([RUNNER, "remove-page", accountName(user), name, ...(dryRun ? ["--dry-run"] : [])]));
    }
    /* The version on a plugin's main branch, which can be newer than its latest release. */
    async function githubMain(plugin) {
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(plugin.repo) || !/^[A-Za-z0-9_./-]+$/.test(plugin.versionFile))
            throw new Error("Invalid repository.");
        const out = await run(["curl", "-fsSL", "--connect-timeout", "10", "--max-time", "20",
            "--proto", "=https", "--proto-redir", "=https", "--max-filesize", "1048576",
            `https://github.com/${plugin.repo}/raw/main/${plugin.versionFile}`], false);
        const found = plugin.versionFile.endsWith(".js")
            ? /^const STORAGE_CONSOLE_VERSION = "(\d+\.\d+\.\d+)";$/m.exec(out) : /^(\d+\.\d+\.\d+)\s*$/.exec(out);
        if (!found) throw new Error("The main branch did not state a version.");
        return { tag: `v${found[1]}` };
    }
    /* Run install-all.sh (installed root-owned by itself) for the signed-in account. */
    function installAll(user, only, onOutput, remove = false) {
        if (!/^[A-Za-z0-9._-]+$/.test(user || "")) throw new Error("Unknown Cockpit account.");
        const argv = [INSTALL_ALL, "--user", user];
        if (remove && !only) throw new Error("Choose a plugin to remove.");
        if (only) {
            if (!PLUGINS.some(p => p.installer === only)) throw new Error("Unknown plugin.");
            argv.push(remove ? "--remove" : "--only", only);
        }
        const process = cockpit.spawn(argv, { superuser: "require", err: "out", environ: ["LC_ALL=C.UTF-8"] });
        process.stream(onOutput);
        return process;
    }
    /* Lists installed Cockpit packages and reads each managed plugin's version. Read-only. */
    const PLUGINS_SCRIPT = `import json, os, re, subprocess, sys
from pathlib import Path
out = subprocess.run(["cockpit-bridge", "--packages"], capture_output=True, text=True,
                     env={**os.environ, "LC_ALL": "C"}, timeout=20).stdout
found = {}
for line in out.splitlines():
    # "name  labels  path": cockpit-bridge pads the name to 20 characters, so a longer name has only one space after it.
    name, path = line.split()[:1], re.search(r"\\s(/\\S+)\\s*$", line)
    if name and path:
        found[name[0]] = path[1]
VERSION = re.compile(r"\\d+\\.\\d+\\.\\d+(?:-local)?")
def text(path):
    try:
        value = path.read_text(encoding="utf-8").strip()
        return value if VERSION.fullmatch(value) else None
    except OSError:
        return None
def version(name, path):
    p = Path(path)
    if name == "storage-console":
        try:
            m = re.search(r'STORAGE_CONSOLE_VERSION = "([^"]+)"', (p / "app.js").read_text(encoding="utf-8"))
            return m[1] if m and VERSION.fullmatch(m[1]) else None
        except OSError:
            return None
    if name in ("cockpit-media-manager", "disk-usage"):
        return text(p.resolve() / ".." / "VERSION")
    return text(p / "VERSION")
names = sys.argv[1:]
print(json.dumps({"plugins": {n: {"path": found[n], "version": version(n, found[n])} for n in names if n in found},
                  "installAll": os.access("${INSTALL_ALL}", os.X_OK)}))`;
    async function plugins() {
        const local = JSON.parse(await run(["python3", "-I", "-c", PLUGINS_SCRIPT, ...PLUGINS.flatMap(p => [p.id, ...(p.legacy || [])])], false));
        // A plugin still installed under an earlier package name (Media Manager before 2.10.0: disk-usage) is found there.
        const at = p => [p.id, ...(p.legacy || [])].map(id => local.plugins[id]).find(Boolean);
        return {
            installAll: Boolean(local.installAll),
            plugins: PLUGINS.map(p => ({ ...p, installed: Boolean(at(p)), version: at(p)?.version || null, path: at(p)?.path || null })),
        };
    }
    const listExtracts = async () => JSON.parse(await run([RUNNER, "list-extracts"], false));
    const webRedirect = async action => {
        if (!["status", "enable", "disable"].includes(action)) throw new Error("Invalid redirect action.");
        return JSON.parse(await run([RUNNER, "web-redirect", action]));
    };
    async function downloadUrl({ path, name }) {
        if (!/^system-(?:extract|configuration)-(?:[A-Za-z0-9.-]{1,64}_(?:[a-f0-9]{32}|unknown-id)_)?\d{8}-\d{6}-[a-f0-9]{4,8}\.tar\.gz$/.test(name) ||
            typeof path !== "string" || !path.startsWith("/") || !path.endsWith(`/system-extracts/${name}`))
            throw new Error("Invalid archive path.");
        await new Promise(resolve => cockpit.transport.wait(resolve));
        const options = JSON.stringify({
            payload: "fsread1", binary: "raw", path, host: cockpit.transport.host,
            external: { "content-disposition": `attachment; filename="${name}"`, "content-type": "application/gzip" },
            max_read_size: 64 * 1024 * 1024,
        });
        const query = btoa(String.fromCharCode(...new TextEncoder().encode(options)));
        return `${new URL(cockpit.transport.uri(`channel/${cockpit.transport.csrf_token}`)).pathname}?${query}`;
    }
    /* Notifications for every plugin, sent by cockpit-notify (installed with Updates). */
    const NOTIFY = "/usr/local/sbin/cockpit-notify";
    const notifyStatus = async () => JSON.parse(await run([NOTIFY, "status"]));
    const notifyTest = async () => JSON.parse(await run([NOTIFY, "test"]));
    function notifySave(request) {
        return new Promise((resolve, reject) => {
            const p = cockpit.spawn([NOTIFY, "save"], { superuser: "require", err: "message", environ: [`COCKPIT_NOTIFY_USER=${request.user || ""}`] });
            p.input(JSON.stringify(request.settings));
            p.then(out => resolve(JSON.parse(out)), e => reject(new Error((e && e.message) || String(e))));
        });
    }
    return { securityUpdates, restartWindow, notifyStatus, notifySave, notifyTest, status, updates, releaseAvailability, githubLatest, githubMain, compareVersions, log, clear, extract,
        PLUGINS, plugins, installAll, INSTALL_ALL, pages, removePage, setPageEnabled,
        listExtracts, downloadUrl, schedule, start, apps, cockpitPackages, webRedirect, scheduledTasks, logsFeed };
})();
