#!/usr/bin/python3
"""Runs install-all.sh for real against local test releases and main-branch archives:
a temporary account gets Cloud Sync and Settings, and stand-in installers take the place
of Media Manager's and Storage Console's own installers (writing under a temporary
root). Needs root (it creates and removes a test account); nothing outside a temporary
folder and that account is changed."""
import hashlib
import io
import json
import re
import os
import pwd
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parents[1]
script = here / "install-all.sh"
assert os.geteuid() == 0, "run as root, in a disposable environment"
USER = "ia-test-user"
REPOS = ("cockpit-media-manager", "cockpit-storage-console", "cockpit-cloud-sync", "cockpit-updates", "cockpit-network", "cockpit-scheduled-tasks", "cockpit-webhooks", "cockpit-security")


def archive(path, top, files, extra=None):
    with tarfile.open(path, "w:gz") as tar:
        for name, data in files.items():
            data = data.encode() if isinstance(data, str) else data
            info = tarfile.TarInfo(f"{top}/{name}")
            info.size, info.mode = len(data), 0o755 if name.endswith(("runner", ".sh", "release")) else 0o644
            tar.addfile(info, io.BytesIO(data))
        if extra:
            extra(tar)


def sums(folder, *names, file="SHA256SUMS"):
    (folder / file).write_text("".join(f"{hashlib.sha256((folder / n).read_bytes()).hexdigest()}  {n}\n" for n in names))


def mm_installer(version, how):
    """Stand-in for Media Manager's install.sh: records the call, installs like the real layout."""
    return (f'echo "media-manager-{how} $*" >> "$INSTALL_ALL_TEST_RELEASES/installers.log"\n'
            'r="$INSTALL_ALL_TEST_ROOT"; rel="$r/opt/cockpit-media-manager/releases/' + version + '"\n'
            'mkdir -p "$rel/cockpit-media-manager" "$rel/disk-usage" "$r/usr/local/share/cockpit"\n'
            f'echo {version} > "$rel/VERSION"; echo {{}} > "$rel/cockpit-media-manager/manifest.json"; echo {{}} > "$rel/disk-usage/manifest.json"\n'
            'ln -sfn "$rel" "$r/opt/cockpit-media-manager/current"\n'
            'ln -sfn "$r/opt/cockpit-media-manager/current/cockpit-media-manager" "$r/usr/local/share/cockpit/cockpit-media-manager"\n'
            'ln -sfn "$r/opt/cockpit-media-manager/current/disk-usage" "$r/usr/local/share/cockpit/disk-usage"\n')


def sc_installer(version, how):
    """Stand-in for Storage Console's install.sh."""
    return (f'echo "storage-console-{how} $*" >> "$INSTALL_ALL_TEST_RELEASES/installers.log"\n'
            'd="$INSTALL_ALL_TEST_ROOT/usr/share/cockpit/storage-console"; mkdir -p "$d"; echo {} > "$d/manifest.json"\n'
            f'echo \'const STORAGE_CONSOLE_VERSION = "{version}";\' > "$d/app.js"\n')


def publish(base, release=None, code=None, skip_assets=(), broken=None):
    """release: version with release files (None: no release); code: version on the main branch."""
    for repo in REPOS:
        d = base / repo
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    if code:
        archive(base / "cockpit-media-manager/source.tar.gz", "cockpit-plugins-main", {  # a renamed repository's folder name
            "payload/VERSION": f"{code}\n",
            "package-release": 'out=$1; mkdir -p "$out"; cat > "$out/install.sh" <<\'X\'\n' + mm_installer(code, "source") + "X\n",
            "install.sh": 'echo "media-manager-uninstall $*" >> "$INSTALL_ALL_TEST_RELEASES/installers.log"\n'})
        archive(base / "cockpit-storage-console/source.tar.gz", "cockpit-storage-console-main", {
            "src/manifest.json": "{}", "src/app.js": f'const STORAGE_CONSOLE_VERSION = "{code}";\n', "install.sh": sc_installer(code, "source")})
        archive(base / "cockpit-cloud-sync/source.tar.gz", "cockpit-cloud-sync-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "cloud-sync-run": "#!/bin/bash\n", "tests/x.js": "//"})
        archive(base / "cockpit-updates/source.tar.gz", "cockpit-updates-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "updater.py": "#",
            "cockpit-updates-runner": "#!/usr/bin/python3\n", "test-runner.py": "#", "install-all.sh": f"#!/bin/sh\n# main {code}\n"})
        archive(base / "cockpit-scheduled-tasks/source.tar.gz", "cockpit-scheduled-tasks-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "webhooks.html": "<!DOCTYPE html>", "tests/x.js": "//",
            "cockpit-scheduled-tasks-runner": "#!/usr/bin/python3\n"})
        archive(base / "cockpit-webhooks/source.tar.gz", "cockpit-webhooks-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "webhooks-system.js": "//", "tests/x.js": "//",
            "cockpit-webhooks-runner": "#!/usr/bin/python3\n"})
        archive(base / "cockpit-network/source.tar.gz", "cockpit-network-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "ts.js": "//", "network.js": "//", "tests/x.js": "//",
            "cockpit-network-runner": "#!/usr/bin/python3\n"})
        archive(base / "cockpit-security/source.tar.gz", "cockpit-security-main", {
            "manifest.json": "{}", "VERSION": f"{code}\n", "app.js": "//", "sec.js": "//", "pages.js": "//", "firewall.js": "//", "tests/x.py": "#",
            "added-later.js": "//", "added-later.css": "/**/",
            "cockpit-security-runner": "#!/usr/bin/python3\n"})
    if release:
        tag = f"v{release}"
        for repo in REPOS:
            (base / repo / "latest").write_text(tag + "\n")
        mm = base / "cockpit-media-manager"
        (mm / "install.sh").write_text(mm_installer(release, "release"))
        sums(mm, "install.sh", file="install.sh.sha256")
        sc = base / "cockpit-storage-console"
        (sc / "install.sh").write_text(sc_installer(release, "release"))
        sums(sc, "install.sh")
        cs = base / "cockpit-cloud-sync"
        archive(cs / f"cockpit-cloud-sync-{tag}.tar.gz", "cockpit-cloud-sync",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "cloud-sync-run": "#!/bin/bash\n"}, extra=broken)
        sums(cs, f"cockpit-cloud-sync-{tag}.tar.gz")
        sy = base / "cockpit-updates"
        archive(sy / f"cockpit-updates-{tag}.tar.gz", "cockpit-updates",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "cockpit-updates-runner": "#!/usr/bin/python3\n"})
        sums(sy, f"cockpit-updates-{tag}.tar.gz")
        st = base / "cockpit-scheduled-tasks"
        archive(st / f"cockpit-scheduled-tasks-{tag}.tar.gz", "cockpit-scheduled-tasks",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "webhooks.html": "<!DOCTYPE html>",
                 "cockpit-scheduled-tasks-runner": "#!/usr/bin/python3\n"})
        sums(st, f"cockpit-scheduled-tasks-{tag}.tar.gz")
        wh = base / "cockpit-webhooks"
        archive(wh / f"cockpit-webhooks-{tag}.tar.gz", "cockpit-webhooks",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "cockpit-webhooks-runner": "#!/usr/bin/python3\n"})
        sums(wh, f"cockpit-webhooks-{tag}.tar.gz")
        nc = base / "cockpit-network"
        archive(nc / f"cockpit-network-{tag}.tar.gz", "cockpit-network",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "ts.js": "//", "cockpit-network-runner": "#!/usr/bin/python3\n"})
        sums(nc, f"cockpit-network-{tag}.tar.gz")
        se = base / "cockpit-security"
        archive(se / f"cockpit-security-{tag}.tar.gz", "cockpit-security",
                {"manifest.json": "{}", "VERSION": f"{release}\n", "app.js": "//", "sec.js": "//", "firewall.js": "//", "cockpit-security-runner": "#!/usr/bin/python3\n"})
        sums(se, f"cockpit-security-{tag}.tar.gz")
        for repo in skip_assets:
            for asset in (base / repo).iterdir():
                if asset.name not in ("latest", "source.tar.gz"):
                    asset.unlink()


def run(base, root, *args, as_user=None, umask=None):
    (base / "installers.log").unlink(missing_ok=True)
    env = {"PATH": os.environ["PATH"], "INSTALL_ALL_TEST_RELEASES": str(base), "INSTALL_ALL_TEST_ROOT": str(root)}
    argv = ["sh", str(script), *args]
    if as_user:
        # A copy the other account can read: the checkout may sit in a home folder it can't enter (as on GitHub's runners).
        readable = Path(tempfile.mkdtemp(prefix="install-all-")) / "install-all.sh"
        readable.write_text(script.read_text())
        readable.parent.chmod(0o755)
        readable.chmod(0o644)
        argv = ["runuser", "-u", as_user, "--", "env", *[f"{k}={v}" for k, v in env.items()], "sh", str(readable), *args]
    done = subprocess.run(argv, env=env, capture_output=True, text=True, timeout=60,
                          preexec_fn=(lambda: os.umask(umask)) if umask is not None else None)
    log = base / "installers.log"
    done.calls = log.read_text().splitlines() if log.exists() else []
    return done


def run_logs(root):
    """The runs kept for Updates' Logs page: {id: (record, log text)}."""
    logs = root / "var/log/cockpit-updates"
    found = {}
    for record in sorted(logs.glob("*.json")) if logs.exists() else []:
        assert re.fullmatch(r"\d{8}T\d{6}Z-[0-9a-f]{8}", record.stem), record.name
        assert record.stat().st_mode & 0o777 == 0o600 and (logs / f"{record.stem}.log").stat().st_mode & 0o777 == 0o600
        found[record.stem] = (json.loads(record.read_text()), (logs / f"{record.stem}.log").read_text())
    return found


def loads(done):
    """The 'Cockpit now loads' report as {plugin: version}."""
    report = done.stdout.split("Cockpit now loads", 1)[1].split("\n\n", 1)[0].splitlines()[1:]
    return {line.split()[0]: line.split()[1] for line in report}


subprocess.run(["userdel", "-r", USER], capture_output=True)
subprocess.run(["useradd", "-m", "-s", "/bin/sh", USER], check=True)
try:
    home = Path(pwd.getpwnam(USER).pw_dir)
    data = home / ".local/share/cockpit"
    with tempfile.TemporaryDirectory() as folder:
        base, root = Path(folder) / "releases", Path(folder) / "root"
        root.mkdir()
        os.chmod(folder, 0o755)
        runner = root / "usr/local/sbin/cockpit-updates-runner"
        everything = {"media-manager", "storage-console", "cloud-sync", "updates", "network", "security", "scheduled-tasks", "webhooks"}

        # Settings was called System: an old copy, helper and schedule are left from it.
        old_copy = data / "cockpit-system"
        old_copy.mkdir(parents=True)
        (old_copy / "VERSION").write_text("0.2.6\n")
        (old_copy / "manifest.json").write_text("{}")
        (data / "cockpit-system-backups").mkdir()
        # Network replaces the Tailscale plugin.
        (data / "tailscale").mkdir()
        (data / "tailscale/manifest.json").write_text("{}")
        subprocess.run(["chown", "-R", f"{USER}:{USER}", str(home / ".local")], check=True)
        (root / "usr/local/sbin").mkdir(parents=True)
        (root / "usr/local/sbin/cockpit-system-runner").write_text("#!/bin/sh\n")
        (root / "etc/cron.d").mkdir(parents=True)
        (root / "etc/cron.d/cockpit-system").write_text("# old\n")

        # Fresh install from releases, with the main branch at the same version.
        publish(base, release="1.0.0", code="1.0.0")
        done = run(base, root, "--user", USER)
        assert not old_copy.exists() and not (data / "cockpit-system-backups").exists(), "the old System copy is deleted"
        assert not (root / "usr/local/sbin/cockpit-system-runner").exists() and not (root / "etc/cron.d/cockpit-system").exists()
        assert done.returncode == 0, done.stdout + done.stderr
        assert loads(done) == dict.fromkeys(everything, "1.0.0"), repr(done.stdout[-900:]) + done.stderr
        assert done.calls == [f"media-manager-release --user {USER}", "storage-console-release "], done.calls
        # The run is kept for Updates' Logs page: its output and a record of how it went.
        logs = run_logs(root)
        assert len(logs) == 1, logs
        record, text = next(iter(logs.values()))
        assert record["action"] == "Plugins: install or update all" and record["status"] == "ok", record
        assert record["started"] <= record["finished"] and "Cockpit now loads" in text and "== updates" in text
        assert "This run's log is kept in Updates, Logs" in done.stdout
        assert not (data / "cockpit-updates/cockpit-updates-runner").exists() and runner.stat().st_mode & 0o777 == 0o755
        net_runner = root / "usr/local/sbin/cockpit-network-runner"
        assert not (data / "cockpit-network/cockpit-network-runner").exists() and net_runner.stat().st_mode & 0o777 == 0o755
        assert not (data / "tailscale").exists(), "the old Tailscale plugin is replaced"
        wh_runner = root / "usr/local/sbin/cockpit-webhooks-runner"
        assert wh_runner.stat().st_mode & 0o777 == 0o755 and not (data / "cockpit-webhooks/cockpit-webhooks-runner").exists()
        st_runner = root / "usr/local/sbin/cockpit-scheduled-tasks-runner"
        assert st_runner.stat().st_mode & 0o777 == 0o755 and (data / "cockpit-scheduled-tasks/webhooks.html").exists()
        sec_runner = root / "usr/local/sbin/cockpit-security-runner"
        assert sec_runner.stat().st_mode & 0o777 == 0o755 and (data / "cockpit-security/sec.js").exists() and (data / "cockpit-security/firewall.js").exists() and not (data / "cockpit-security/cockpit-security-runner").exists()
        for path in (data / "cloud-sync", data / "cloud-sync/app.js", data / "cockpit-updates"):
            assert path.stat().st_uid == pwd.getpwnam(USER).pw_uid, f"{path} must belong to the user"

        # Running again changes nothing.
        again = run(base, root, "--user", USER)
        assert again.returncode == 0 and again.calls == [] and again.stdout.count("already up to date") == 8, again.stdout

        # A copy missing a file its page loads (left by an older installer) is installed again, though its version is current.
        (data / "cockpit-network/index.html").write_text('<link rel="stylesheet" href="cockpit-layout.css">\n<script src="../base1/cockpit.js"></script>\n<script defer src="app.js"></script>\n')
        repaired = run(base, root, "--user", USER, "--only", "network")
        assert repaired.returncode == 0 and "incomplete: cockpit-layout.css is missing" in repaired.stdout and "Installed or updated: network" in repaired.stdout, repaired.stdout

        # The main branch is newer than the latest release: the newer code is installed.
        publish(base, release="1.0.0", code="1.1.0")
        newer = run(base, root, "--user", USER)
        assert newer.returncode == 0, newer.stdout + newer.stderr
        assert newer.stdout.count("installing 1.1.0 from the main branch") == 8, newer.stdout
        assert loads(newer) == dict.fromkeys(everything, "1.1.0"), newer.stdout
        assert newer.calls[0].startswith(f"media-manager-source --user {USER} --from ") and newer.calls[1] == "storage-console-source "
        assert not (data / "cloud-sync/tests").exists() and not (data / "cockpit-updates/test-runner.py").exists(), "only plugin files"
        assert (data / "cockpit-network/network.js").exists() and not (data / "cockpit-network/tests").exists()
        assert (data / "cockpit-security/pages.js").exists() and not (data / "cockpit-security/tests").exists()
        # A file a plugin adds is installed from the code without this installer naming it.
        assert (data / "cockpit-security/added-later.js").exists() and (data / "cockpit-security/added-later.css").exists()
        # The installer keeps a root-owned copy of itself for Settings' Update all button.
        helper = root / "usr/local/sbin/cockpit-plugins-update"
        assert helper.read_text() == "#!/bin/sh\n# main 1.1.0\n" and helper.stat().st_mode & 0o777 == 0o755
        assert not (data / "cockpit-updates/install-all.sh").exists()

        # A newer release wins over older code.
        publish(base, release="1.2.0", code="1.1.0")
        assert loads(run(base, root, "--user", USER)) == dict.fromkeys(everything, "1.2.0")

        # A release without files falls back to the code; a failed checksum never does.
        publish(base, release="1.3.0", code="1.3.0", skip_assets=("cockpit-cloud-sync",))
        step = run(base, root, "--user", USER, "--only", "cloud-sync,system")  # the old name still works
        assert "the release has no installable files" in step.stdout and loads(step) == {"cloud-sync": "1.3.0", "updates": "1.3.0"}, step.stdout
        publish(base, release="1.4.0", code="1.3.0")
        tampered = base / "cockpit-cloud-sync/cockpit-cloud-sync-v1.4.0.tar.gz"
        tampered.write_bytes(tampered.read_bytes() + b"x")
        bad = run(base, root, "--user", USER)
        assert bad.returncode == 1 and "checksum check failed" in bad.stdout and "Failed: cloud-sync" in bad.stdout, bad.stdout
        assert "from the main branch" not in bad.stdout and loads(bad)["cloud-sync"] == "1.3.0" and loads(bad)["updates"] == "1.4.0"
        failed = [record for record, text in run_logs(root).values() if record["status"] == "failed"]
        assert len(failed) == 1 and failed[0]["error"].startswith("See the log"), failed

        # No releases at all: everything comes from the code.
        publish(base, release=None, code="1.5.0")
        none = run(base, root, "--user", USER)
        assert none.returncode == 0 and loads(none) == dict.fromkeys(everything, "1.5.0"), none.stdout

        # Older copies in the account's own Cockpit folder hid the system-wide installs:
        # they are moved aside so Cockpit loads the new ones.
        for pkg, files in (("storage-console", {"manifest.json": "{}", "app.js": 'const STORAGE_CONSOLE_VERSION = "0.0.1";\n'}),
                           ("cockpit-media-manager", {"manifest.json": "{}"}), ("disk-usage", {"manifest.json": "{}"}),
                           ("cockpit-plugins", {"manifest.json": "{}"})):
            (data / pkg).mkdir(parents=True)
            for name, text in files.items():
                (data / pkg / name).write_text(text)
        shutil.chown(data, USER, USER)
        for path in data.rglob("*"):
            shutil.chown(path, USER, USER)
        hidden = run(base, root, "--user", USER, "--only", "media-manager,storage-console")
        assert hidden.returncode == 0 and hidden.stdout.count("hides the system-wide install") == 2, hidden.stdout
        assert not any((data / p).exists() for p in ("storage-console", "cockpit-media-manager", "disk-usage", "cockpit-plugins"))
        assert (data / "storage-console-backups").is_dir() and (data / "cockpit-plugins-backups").is_dir()
        assert loads(hidden) == {"media-manager": "1.5.0", "storage-console": "1.5.0"}, hidden.stdout
        assert f"from {root}/usr/share/cockpit/storage-console" in hidden.stdout

        # Something newer than both the release and the code is left alone.
        (data / "cloud-sync/VERSION").write_text("9.0.0\n")
        left = run(base, root, "--user", USER, "--only", "cloud-sync")
        assert left.returncode == 0 and "already up to date" in left.stdout and loads(left) == {"cloud-sync": "9.0.0"}, left.stdout
        (data / "cloud-sync/VERSION").write_text("1.5.0\n")

        # Updates keep the previous copy; only the newest three stay.
        for version in ("1.6.0", "1.7.0", "1.8.0", "1.9.0"):
            publish(base, release=version, code=version)
            assert run(base, root, "--user", USER, "--only", "cloud-sync", "--no-deps").returncode == 0
        assert (data / "cloud-sync/VERSION").read_text() == "1.9.0\n" and len(list((data / "cloud-sync-backups").iterdir())) == 3

        # Archives with links or paths outside their folder are refused.
        def link(tar):
            info = tarfile.TarInfo("cockpit-cloud-sync/evil")
            info.type, info.linkname = tarfile.SYMTYPE, "/etc/shadow"
            tar.addfile(info)

        def escape(tar):
            info = tarfile.TarInfo("cockpit-cloud-sync/../../escape")
            info.size = 1
            tar.addfile(info, io.BytesIO(b"x"))
        for broken, message in ((link, "links or special files"), (escape, "unexpected paths")):
            publish(base, release="3.0.0", code="1.9.0", broken=broken)
            refused = run(base, root, "--user", USER, "--only", "cloud-sync")
            assert refused.returncode == 1 and message in refused.stdout, refused.stdout
        assert not Path(folder, "escape").exists() and (data / "cloud-sync/VERSION").read_text() == "1.9.0\n"

        # Choosing plugins, and refusing bad input.
        publish(base, release="4.0.0", code="4.0.0")
        some = run(base, root, "--user", USER, "--skip", "cloud-sync,settings")
        assert some.returncode == 0 and some.calls == [f"media-manager-release --user {USER}", "storage-console-release "], some.calls
        for args, message in ((["--user", "root"], "name the Cockpit account"), (["--user", "no-such-user-x"], "no such user"),
                              (["--user", "a;b"], "invalid user name"), (["--user", USER, "--only", "nope"], "unknown plugin"),
                              (["--user", USER, "--frobnicate"], "unknown option"), ([], "name the Cockpit account")):
            wrong = run(base, root, *args)
            assert wrong.returncode != 0 and message in wrong.stderr, (args, wrong.stderr)
        user_run = run(base, root, "--user", USER, as_user=USER)
        assert user_run.returncode != 0 and "run it with sudo" in user_run.stderr

        # Started with a umask that lets anyone write (umask 0): what root stages for installing is still not writable
        # by other accounts, which could otherwise swap a helper before it is installed as root.
        publish(base, release="4.0.0", code="4.0.0")
        sc = base / "cockpit-storage-console"
        with (sc / "install.sh").open("a") as f:
            f.write('echo "umask $(umask)" >> "$INSTALL_ALL_TEST_RELEASES/installers.log"\n'
                    'find "$(dirname "$0")/.." ! -type l -perm -0002 | sed "s/^/writable /" >> "$INSTALL_ALL_TEST_RELEASES/installers.log"\n')
        sums(sc, "install.sh")
        shutil.rmtree(root / "usr/share/cockpit/storage-console")  # so it is installed again
        loose = run(base, root, "--user", USER, "--only", "storage-console,cloud-sync", umask=0)
        assert loose.returncode == 0, loose.stdout + loose.stderr
        assert "umask 0022" in loose.calls and not [c for c in loose.calls if c.startswith("writable")], loose.calls
        assert not [p for p in (data / "cloud-sync").rglob("*") if p.stat().st_mode & 0o002], "the account's copy isn't writable by others"

        # Removing: Media Manager and Storage Console through their own uninstallers, Cloud Sync
        # and Settings moved to backups in the account's folder (restorable); nothing else changes.
        publish(base, release="4.0.0", code="4.0.0")
        assert run(base, root, "--user", USER).returncode == 0
        # A Disable override left by Settings is cleared with the plugin; an unrelated override stays.
        (root / "etc/cockpit").mkdir(parents=True, exist_ok=True)
        (root / "etc/cockpit/cloud-sync.override.json").write_text('{"conditions": [{"path-exists": "/nonexistent/disabled-by-cockpit-updates"}]}')
        (root / "etc/cockpit/storage-console.override.json").write_text('{"menu": {"index": {"order": 5}}}')
        # Updating Settings alone also brings Scheduled Tasks (first) when Settings' old tasks or webhooks are set up.
        (root / "etc/cockpit-settings/tasks").mkdir(parents=True, exist_ok=True)
        (root / "etc/cockpit-scheduled-tasks").mkdir(parents=True, exist_ok=True)
        (root / "etc/cockpit-scheduled-tasks/webhooks.json").write_text("{}")  # left by Scheduled Tasks 1.0
        both = run(base, root, "--user", USER, "--only", "settings")
        out = both.stdout
        assert both.returncode == 0 and out.index("== webhooks") < out.index("== scheduled-tasks") < out.index("== updates"), out
        only_tasks = run(base, root, "--user", USER, "--only", "scheduled-tasks")
        assert only_tasks.stdout.index("== webhooks") < only_tasks.stdout.index("== scheduled-tasks"), only_tasks.stdout
        (root / "etc/cockpit-scheduled-tasks/webhooks.json").unlink()
        (root / "etc/cockpit-settings/tasks").rmdir()
        alone = run(base, root, "--user", USER, "--only", "settings")
        assert "== scheduled-tasks" not in alone.stdout, "only when there is something to move"
        # Removing one plugin touches nothing else.
        one = run(base, root, "--user", USER, "--remove", "tailscale")  # the old name still works
        assert one.returncode == 0 and one.calls == [], one.stdout + str(one.calls)
        assert "== removing network" in one.stdout and one.stdout.count("== removing") == 1, one.stdout
        assert not (data / "cockpit-network").exists() and not net_runner.exists() and (data / "cloud-sync").exists() and (data / "cockpit-updates").exists() and runner.exists()
        assert run(base, root, "--user", USER, "--only", "network").returncode == 0
        removed = run(base, root, "--user", USER, "--remove", "media-manager,storage-console,cloud-sync,settings,network,security,scheduled-tasks,webhooks")
        assert removed.returncode == 0, removed.stdout + removed.stderr
        assert removed.calls == [f"media-manager-uninstall --uninstall --user {USER}", "storage-console-source --uninstall"], removed.calls
        # Remove deletes: the plugins' files and their update backups, Settings' helper and schedule,
        # Media Manager's releases and update helper. Settings and data are other files and stay.
        for gone in (data / "cloud-sync", data / "cloud-sync-backups", data / "cockpit-updates", data / "cockpit-updates-backups",
                     data / "cockpit-network", net_runner, data / "cockpit-scheduled-tasks", st_runner, data / "cockpit-webhooks", wh_runner, data / "cockpit-security", sec_runner,
                     runner, root / "opt/cockpit-media-manager"):
            assert not gone.exists() and not gone.is_symlink(), f"{gone} was not deleted"
        assert any((root / "var/log/cockpit-updates").glob("*.log")), "logs are kept"
        assert not (root / "etc/cockpit/cloud-sync.override.json").exists()
        assert (root / "etc/cockpit/storage-console.override.json").exists(), "the administrator's own override stays"
        assert "Removed: media-manager storage-console cloud-sync webhooks scheduled-tasks network security updates" in removed.stdout
        assert any(record["action"] == "Plugins: remove media-manager, storage-console, cloud-sync, webhooks, scheduled-tasks, network, security, updates"
                   for record, _ in run_logs(root).values())
        again = run(base, root, "--user", USER, "--remove", "cloud-sync")
        assert again.returncode == 0, "removing something already removed is fine"
        for args, message in ((["--remove", "nope"], "unknown plugin"), (["--remove", "cloud-sync", "--only", "system"], "can't be combined")):
            wrong = run(base, root, "--user", USER, *args)
            assert wrong.returncode != 0 and message in wrong.stderr, (args, wrong.stderr)

        # The account's folder is changed with the account's own permissions: a link
        # planted in place of its Cockpit folder can't make root write elsewhere.
        target = Path(folder) / "root-owned"
        target.mkdir(mode=0o755)
        shutil.rmtree(data)
        data.symlink_to(target)
        publish(base, release="5.0.0", code="5.0.0")
        planted = run(base, root, "--user", USER, "--only", "cloud-sync")
        assert planted.returncode == 1 and not any(target.iterdir()), planted.stdout + planted.stderr
finally:
    subprocess.run(["userdel", "-r", USER], capture_output=True)

print("install-all: removal, release or newer main branch, fallback without release files, no fallback after a bad checksum, "
      "no downgrade, hidden older copies, backups, archive refusal, selection, input and ownership tests passed.")
