#!/usr/bin/python3
"""Disposable mocked tests: no real package, service, account or cron changes."""
import importlib.machinery
import json
import os
import sys
import tarfile
import tempfile
from pathlib import Path
from types import SimpleNamespace

sys.dont_write_bytecode = True
m = importlib.machinery.SourceFileLoader("cockpit_settings_test", str(Path(__file__).resolve().parents[1] / "cockpit-updates-runner")).load_module()

with tempfile.TemporaryDirectory(prefix="cockpit-updates-test-") as folder:
    root = Path(folder)
    m.STATE, m.LOGS, m.RUN, m.CRON = root / "state", root / "logs", root / "run", root / "cron"
    m.osinfo = lambda: {"id": "ubuntu", "version": "26.04", "name": "Ubuntu", "host": "test"}
    m.shutil.which = lambda cmd: "/usr/bin/do-release-upgrade"
    m.shutil.disk_usage = lambda p: SimpleNamespace(free=12 * 1024**3)
    m.systemctl = lambda *args: "inactive"
    calls = []
    hold = [False]
    offered = ["26.10"]
    def fake_capture(args, timeout=180, limit=65536):
        calls.append(("capture", args))
        if args[0] == "dpkg":
            return 0, ""
        if args[0] == "apt-mark":
            return 0, "held-package\n" if hold[0] else ""
        if args[0] == "do-release-upgrade":
            return (1, "Checking for a new Ubuntu release\nNo new release found.\n") if offered[0] is None else (0, f"New release '{offered[0]}' available.\n")
        if "--simulate" in args:
            return 0, "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.\n"
        return 0, "Updated indexes\n"
    def fake_execute(args, log, timeout=None):
        calls.append(("execute", args))
        log.write("simulated command\n")
    m.capture, m.execute = fake_capture, fake_execute

    summary = m.updates_info()
    assert summary["upgraded"] == 0 and summary["new"] == 0 and summary["held"] == 0 and summary["complete"]
    def updates_capture(args, timeout=180, limit=65536):
        return 0, ("Inst example [1.0] (2.0 Ubuntu:stable [amd64])\n"
                   "Inst new-dependency (3.0 Ubuntu:stable [amd64])\n"
                   "Inst openssl [3.0.13-0ubuntu3.4] (3.0.13-0ubuntu3.5 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])\n"
                   "Inst libc6 [2.36-9] (2.36-9+deb12u9 Debian-Security:12/stable-security [amd64])\n"
                   "3 upgraded, 1 newly installed, 0 to remove and 2 not upgraded.\n")
    m.capture = updates_capture
    summary = m.updates_info()
    assert summary["upgraded"] == 3 and summary["new"] == 1 and summary["held"] == 2
    assert [p["name"] for p in summary["packages"]] == ["example", "new-dependency", "openssl", "libc6"]
    assert [p["security"] for p in summary["packages"]] == [False, False, True, True] and summary["security"] == 2
    assert summary["packages"][0]["installed"] == "1.0" and summary["packages"][1]["action"] == "new dependency"
    m.capture = lambda *args, **kwargs: (1, "Could not read package lists")
    try:
        m.updates_info()
        raise AssertionError("failed simulation reported as no updates")
    except RuntimeError:
        pass
    m.capture = lambda *args, **kwargs: (0, "New release '26.10' available.\n")
    assert m.release_availability()["state"] == "available"
    m.capture = lambda *args, **kwargs: (1, "No new release found.\n")
    assert m.release_availability()["state"] == "none"
    m.capture = lambda *args, **kwargs: (1, "Failed to connect\nNo new release found.\n")
    assert m.release_availability()["state"] == "unknown"
    m.osinfo = lambda: {"id": "debian", "version": "12", "name": "Debian", "host": "test"}
    m.https_bytes = lambda *args, **kwargs: b"Version: 13.2\nCodename: trixie\n"
    assert m.release_availability()["state"] == "available"
    m.osinfo = lambda: {"id": "ubuntu", "version": "26.04", "name": "Ubuntu", "host": "test"}
    m.capture = fake_capture

    assert not m.schedule_info()["enabled"]
    m.schedule("enable", "02:45")
    assert m.schedule_info() == {"enabled": True, "time": "02:45"}
    original = m.CRON.read_text()
    m.CRON.write_text(original + "# externally edited\n")
    try:
        m.schedule("disable")
        raise AssertionError("modified schedule must be preserved")
    except RuntimeError:
        pass
    assert m.CRON.read_text() == original + "# externally edited\n"
    m.CRON.write_text(original)
    m.schedule("disable")
    assert not m.CRON.exists()
    other = root / "other-cron"
    other.write_text(original)
    m.CRON.symlink_to(other)
    try:
        m.schedule("disable")
        raise AssertionError("symlink schedule accepted")
    except RuntimeError:
        pass
    assert other.read_text() == original
    m.CRON.unlink()
    try:
        m.schedule("enable", "25:90")
        raise AssertionError("invalid schedule accepted")
    except RuntimeError:
        pass

    m.ensure()
    try:
        m.job("release", "26.10")
        raise AssertionError("release without preflight accepted")
    except RuntimeError:
        pass
    assert not any(a[0] == "execute" and a[1][0] == "do-release-upgrade" for a in calls)
    offered[0] = None  # already on the newest release: no blocker, a note on when the next one comes
    m.job("preflight")
    pre = json.loads((m.STATE / "preflight.json").read_text())
    assert not pre["ready"] and not pre["errors"] and pre["newest"] and "is the newest release" in pre["newest"], pre
    offered[0] = "26.10"
    m.job("preflight")
    pre = json.loads((m.STATE / "preflight.json").read_text())
    assert pre["ready"] and pre["target"] == "26.10"
    m.job("release", "26.10")
    assert any(a[0] == "execute" and a[1] == ["do-release-upgrade", "-f", "DistUpgradeViewNonInteractive"] for a in calls)
    assert not (m.STATE / "preflight.json").exists()
    m.job("preflight")
    pre = json.loads((m.STATE / "preflight.json").read_text())
    pre["timestamp"] -= 3601
    m.write_json(m.STATE / "preflight.json", pre)
    before = len([a for kind, a in calls if kind == "execute" and a[0] == "do-release-upgrade"])
    try:
        m.job("release", "26.10")
        raise AssertionError("stale preflight accepted")
    except RuntimeError:
        pass
    assert len([a for kind, a in calls if kind == "execute" and a[0] == "do-release-upgrade"]) == before
    m.job("preflight")
    offered[0] = "27.04"
    try:
        m.job("release", "26.10")
        raise AssertionError("changed target accepted")
    except RuntimeError:
        pass
    assert len([a for kind, a in calls if kind == "execute" and a[0] == "do-release-upgrade"]) == before
    offered[0] = "26.10"

    m.job("scheduled")
    executed = [a for kind, a in calls if kind == "execute"]
    upgrade = next(a for a in executed if "--assume-yes" in a)
    assert "--no-remove" in upgrade and "--with-new-pkgs" in upgrade
    assert "--force-confold" in " ".join(upgrade)
    m.job("preview")
    assert any("--simulate" in a for kind, a in calls if kind == "execute")

    hold[0] = True
    m.job("preflight")
    pre = json.loads((m.STATE / "preflight.json").read_text())
    assert not pre["ready"] and any("Held packages" in e for e in pre["errors"])
    try:
        m.job("release", "26.10")
        raise AssertionError("blocked preflight accepted")
    except RuntimeError:
        pass
    hold[0] = False
    m.osinfo = lambda: {"id": "debian", "version": "13", "name": "Debian", "host": "test"}
    m.job("preflight")
    assert not json.loads((m.STATE / "preflight.json").read_text())["ready"]

    lock = m.take_lock()
    try:
        try:
            m.clear()
            raise AssertionError("clear allowed during active lock")
        except RuntimeError:
            pass
        try:
            m.job("update")
            raise AssertionError("overlapping job accepted")
        except RuntimeError:
            pass
        assert any(json.loads(p.read_text())["status"] == "skipped" for p in m.LOGS.glob("*.json"))
    finally:
        os.close(lock)
    outside = root / "outside"
    outside.write_text("keep")
    (m.LOGS / "20260101T010101Z-00000000.log").symlink_to(outside)
    (m.LOGS / "unrelated.txt").write_text("keep")
    assert m.clear()["removed"] > 0
    assert outside.read_text() == "keep" and (m.LOGS / "unrelated.txt").exists()
    assert (m.LOGS / "20260101T010101Z-00000000.log").is_symlink()

    fake_home = root / "home" / "tester"
    fake_home.mkdir(parents=True, exist_ok=True)
    class FakePassword:
        pw_name = "tester"
        pw_dir = str(fake_home)
        pw_uid = fake_home.stat().st_uid
        pw_gid = fake_home.stat().st_gid
    m.pwd.getpwuid = lambda uid: FakePassword()
    m.osinfo = lambda: {"id": "ubuntu", "version": "26.10", "name": "Ubuntu", "host": "test"}
    m.machine_id = lambda: "0123456789abcdef" * 2
    m.tree_lines = lambda base, depth, skip_top=(): "d etc\nf os-release\n"
    m.plugin_list = lambda home: "cockpit-updates\t0.1.2\n"
    m.apt_sources_text = lambda: "sources.list\thttps://example.test\n"
    assert "***:***@" in m.redact("deb https://user:pass@example.test stable main\n")
    assert m.redact("token=abc123\n") == "token=REDACTED\n"
    result = m.generate_extract(detailed=True)
    archive = Path(result["path"])
    assert archive.is_file() and result["size"] > 0 and result["user"] == "tester"
    assert archive.parent == root / "home" / "tester" / "system-extracts"
    if os.geteuid() == 0:
        assert archive.stat().st_uid == FakePassword.pw_uid
    with tarfile.open(archive, "r:gz") as tf:
        names = tf.getnames()
        assert {"manifest.json", "checksums.sha256", "installed-packages.txt", "folder-structure.txt",
                "apt-sources.txt", "configuration.json", "COMPARE.txt"} <= set(names)
        manifest = json.load(tf.extractfile("manifest.json"))
        assert manifest["user"] == "tester" and manifest["generator"] == "cockpit-updates " + m.VERSION
        assert b"https://example.test" in tf.extractfile("apt-sources.txt").read()
        assert b"d etc" in tf.extractfile("folder-structure.txt").read()
        inventory = json.load(tf.extractfile("configuration.json"))
        assert inventory["schema"] == 1
        assert manifest["systemName"] == inventory["systemName"] == "test"
        assert manifest["machineId"] == inventory["machineId"] == m.machine_id()
        assert manifest["createdAt"] == inventory["createdAt"] == result["createdAt"]
        assert result["name"].startswith(f"system-configuration-test_{m.machine_id()}_")
    legacy = archive.parent / "system-extract-20200101-000000-ab12.tar.gz"
    legacy.touch()
    assert [entry["name"] for entry in m.saved_extracts()] == [archive.name, legacy.name]
    m.OTHER_PATCHER = root / "other-patcher.json"
    assert m.other_patcher() is None
    m.OTHER_PATCHER.write_text(json.dumps({"name": "Nightly patch", "timer": "nightly.timer",
                                           "service": "nightly.service", "lock": "/run/lock/nightly.lock"}))
    assert m.other_patcher()["name"] == "Nightly patch"
    for bad in ({"name": "x", "timer": "x.service", "service": "x.service"},
                {"name": "x", "timer": "x.timer", "service": "x.service", "lock": "/tmp/x.lock"},
                {"name": "x", "timer": "../x.timer", "service": "x.service"}):
        m.OTHER_PATCHER.write_text(json.dumps(bad))
        try:
            m.other_patcher()
            raise AssertionError(f"accepted {bad}")
        except RuntimeError:
            pass
    m.OTHER_PATCHER.unlink()
    print("Mocked package, preflight, release gating, scheduling, overlap, log safety and system extract tests passed.")

# Moving over from the old name, Cockpit System: state and logs, schedule, Disable overrides.
with tempfile.TemporaryDirectory(prefix="cockpit-updates-migrate-") as folder:
    t = Path(folder)
    old_lib, old_log, old_etc = t / "var/lib/cockpit-system", t / "var/log/cockpit-system", t / "etc/cockpit-system"
    new_lib, new_log, new_etc = t / "var/lib/cockpit-updates", t / "var/log/cockpit-updates", t / "etc/cockpit-updates"
    (old_lib / "page-overrides").mkdir(parents=True)
    (old_lib / "page-overrides/x.override.json").write_text("{}")
    old_log.mkdir(parents=True)
    (old_log / "old.log").write_text("old")
    new_log.mkdir(parents=True)
    (new_log / "new.log").write_text("new")
    old_etc.mkdir(parents=True)
    (old_etc / "other-patcher.json").write_text("{}")
    m.LEGACY_DIRS = ((old_lib, new_lib), (old_log, new_log), (old_etc, new_etc))
    m.SETTINGS_DIRS = ()  # the Settings names: tested separately below
    m.SETTINGS_CRON = t / "cron/cockpit-settings"
    m.SETTINGS_RUNNER = str(t / "no-such-runner")
    (t / "cron").mkdir()
    m.LEGACY_CRON, m.CRON = t / "cron/cockpit-system", t / "cron/cockpit-updates"
    m.LEGACY_CRON.write_text("# Managed by Cockpit System. Package updates only.\nSHELL=/bin/sh\n"
                             "PATH=/usr/sbin:/usr/bin:/sbin:/bin\nMAILTO=\"\"\n"
                             "30 3 * * * root /usr/local/sbin/cockpit-system-runner scheduled\n")
    m.osinfo = lambda: {"id": "ubuntu", "version": "24.04", "name": "Ubuntu", "host": "x"}
    m.OVERRIDES = t / "cockpit"
    m.OVERRIDES.mkdir()
    (m.OVERRIDES / "tool.override.json").write_text('{"conditions": [{"path-exists": "/nonexistent/disabled-by-cockpit-system"}]}')
    (m.OVERRIDES / "other.override.json").write_text('{"menu": {"index": {"order": 5}}}')
    assert m.page_disabled("tool"), "old marker still counts as disabled"
    result = m.migrate()
    assert not result["problems"], result
    assert not old_lib.exists() and (new_lib / "page-overrides/x.override.json").exists()
    assert not old_log.exists() and (new_log / "old.log").read_text() == "old" and (new_log / "new.log").read_text() == "new"
    assert not old_etc.exists() and (new_etc / "other-patcher.json").exists()
    assert not m.LEGACY_CRON.exists() and m.schedule_info() == {"enabled": True, "time": "03:30"}
    assert "disabled-by-cockpit-updates" in (m.OVERRIDES / "tool.override.json").read_text()
    assert (m.OVERRIDES / "other.override.json").read_text() == '{"menu": {"index": {"order": 5}}}'
    assert m.migrate() == {"done": [], "problems": []}, "running it again changes nothing"
    # A schedule changed by hand is left alone.
    m.CRON.unlink()
    m.LEGACY_CRON.write_text("0 1 * * * root something-else\n")
    assert m.migrate()["problems"] and m.LEGACY_CRON.exists() and not m.CRON.exists()
print("Migration from Cockpit System tests passed.")

# Scheduled tasks and webhooks moved to the Scheduled Tasks plugin; the old units hand over to its helper.
assert m.SCHEDULED_TASKS_RUNNER == "/usr/local/sbin/cockpit-scheduled-tasks-runner"

# Moving over from the Settings names (before Updates 0.12.0): folders, notifications, the daily schedule,
# Disable overrides and the old helper.
with tempfile.TemporaryDirectory(prefix="cockpit-updates-rename-") as folder:
    t = Path(folder)
    old = {k: t / f"{k}/cockpit-settings" for k in ("lib", "log", "etc")}
    new = {k: t / f"{k}/cockpit-updates" for k in ("lib", "log", "etc")}
    for path in old.values():
        path.mkdir(parents=True)
    (old["etc"] / "notify.json").write_text('{"enabled": true}')
    (old["log"] / "20261201T000000Z-aaaaaaaa.json").write_text("{}")
    (old["lib"] / "notify-state.json").write_text("{}")
    m.SETTINGS_DIRS = tuple((old[k], new[k]) for k in ("lib", "log", "etc"))
    m.LEGACY_DIRS = ()
    (t / "cron").mkdir()
    m.LEGACY_CRON = t / "cron/cockpit-system"
    m.CRON, m.SETTINGS_CRON = t / "cron/cockpit-updates", t / "cron/cockpit-settings"
    m.SETTINGS_CRON.write_text("# Managed by Cockpit Settings. Package updates only.\nSHELL=/bin/sh\n"
                               "PATH=/usr/sbin:/usr/bin:/sbin:/bin\nMAILTO=\"\"\n"
                               "15 4 * * * root /usr/local/sbin/cockpit-settings-runner scheduled\n")
    old_runner = t / "cockpit-settings-runner"
    old_runner.write_text("#!/bin/sh\n")
    m.SETTINGS_RUNNER = str(old_runner)
    m.OVERRIDES = t / "cockpit"
    m.OVERRIDES.mkdir()
    (m.OVERRIDES / "tool.override.json").write_text('{"conditions": [{"path-exists": "/nonexistent/disabled-by-cockpit-settings"}]}')
    m.osinfo = lambda: {"id": "ubuntu", "version": "24.04", "name": "Ubuntu", "host": "x"}
    assert m.page_disabled("tool"), "the Settings marker still counts as disabled"
    result = m.migrate()
    assert not result["problems"], result
    assert not any(p.exists() for p in old.values()) and (new["etc"] / "notify.json").read_text() == '{"enabled": true}'
    assert (new["log"] / "20261201T000000Z-aaaaaaaa.json").exists() and (new["lib"] / "notify-state.json").exists()
    assert not m.SETTINGS_CRON.exists() and m.schedule_info() == {"enabled": True, "time": "04:15"}
    assert "/usr/local/sbin/cockpit-updates-runner scheduled" in m.CRON.read_text()
    assert "disabled-by-cockpit-updates" in (m.OVERRIDES / "tool.override.json").read_text()
    assert not old_runner.exists()
    assert m.migrate()["done"] == [], "a second run changes nothing"
print("Migration from Settings (folders, notifications, schedule, overrides, old helper) tests passed.")

# The restart window: a timer at the chosen time; restarting only when updates need it and nothing is running.
with tempfile.TemporaryDirectory(prefix="cockpit-updates-restart-") as folder:
    t = Path(folder)
    m.UNIT_DIR, m.REBOOT_FLAG, m.LOGS = t / "units", t / "reboot-required", t / "logs"
    m.UNIT_DIR.mkdir()
    calls = []
    real_run = m.subprocess.run
    m.subprocess.run = lambda args, **kw: calls.append(list(args)) or m.subprocess.CompletedProcess(args, 0, "", "")
    try:
        try:
            m.restart_window("enable", "25:00")
            raise AssertionError("accepted a bad time")
        except RuntimeError:
            pass
        assert m.restart_window("enable", "04:30") == {"enabled": True, "time": "04:30"}
        assert "OnCalendar=*-*-* 04:30:00" in (m.UNIT_DIR / "cockpit-updates-restart.timer").read_text()
        assert "restart-if-needed" in (m.UNIT_DIR / "cockpit-updates-restart.service").read_text()
        assert m.restart_if_needed() == {"restarted": False, "reason": "no restart needed"}
        assert ["systemctl", "reboot"] not in calls
        m.REBOOT_FLAG.write_text("*** System restart required ***\n")
        m.take_lock = lambda: (_ for _ in ()).throw(RuntimeError("busy"))
        assert m.restart_if_needed()["reason"] == "busy" and ["systemctl", "reboot"] not in calls, "never while a package operation runs"
        m.take_lock = lambda: os.open(os.devnull, os.O_RDONLY)
        assert m.restart_if_needed() == {"restarted": True} and ["systemctl", "reboot"] in calls
        actions = sorted(json.loads(p.read_text())["action"] for p in m.LOGS.glob("*.json"))
        assert actions.count("restart") == 2 and "restart-window" in actions, actions
        assert m.restart_window("disable") == {"enabled": False, "time": ""} and not (m.UNIT_DIR / "cockpit-updates-restart.timer").exists()
    finally:
        m.subprocess.run = real_run
print("Security updates and restart window tests passed.")

# Apps: the release lookup, the checksum check, status and versions.
import hashlib as _hl, io as _io, tempfile as _tf, json as _json
release = {"tag_name": "4.10.1.0", "assets": [
    {"name": "emby-server-deb_4.10.1.0_arm64.deb", "browser_download_url": "https://github.com/x/emby-server-deb_4.10.1.0_arm64.deb"},
    {"name": "emby-server-deb_4.10.1.0_amd64.deb", "browser_download_url": "https://github.com/MediaBrowser/Emby.Releases/releases/download/4.10.1.0/emby-server-deb_4.10.1.0_amd64.deb",
     "digest": "sha256:" + "ab" * 32}]}
m.https_get = lambda url, limit=0, accept="": _json.dumps(release).encode()
assert m.latest_release(m.APPS["emby"], "amd64") == ("4.10.1.0", release["assets"][1]["browser_download_url"], "ab" * 32)
release = {"tag_name": "v2.1.0.5000", "assets": [{"name": "Prowlarr.master.2.1.0.5000.linux-core-x64.tar.gz", "browser_download_url": "https://github.com/p/P.tar.gz"},
                                                {"name": "Prowlarr.master.2.1.0.5000.linux-musl-core-x64.tar.gz", "browser_download_url": "https://github.com/p/M.tar.gz"}]}
assert m.latest_release(m.APPS["prowlarr"], "amd64") == ("2.1.0.5000", "https://github.com/p/P.tar.gz", None), "no digest: none to check"
release = {"tag_name": "v4.0.15.2941", "assets": [{"name": "Sonarr.main.4.0.15.2941.linux-x64.tar.gz", "browser_download_url": "https://github.com/s/S.tar.gz", "digest": "sha256:" + "cd" * 32}]}
assert m.latest_release(m.APPS["sonarr"], "amd64")[0] == "4.0.15.2941"
try:
    m.latest_release(m.APPS["sonarr"], "armhf")
    raise AssertionError("no armhf file")
except RuntimeError as e:
    assert "no file for armhf" in str(e)
release = {"tag_name": "x", "assets": [{"name": "Radarr.master.5.20.0.1.linux-core-x64.tar.gz", "browser_download_url": "https://evil.example/R.tar.gz"}]}
try:
    m.latest_release(m.APPS["radarr"], "amd64")
    raise AssertionError("files only from GitHub")
except RuntimeError:
    pass
assert m.version_tuple("4.10.1.0") > m.version_tuple("4.9.5.0") and m.version_tuple("5.0.0.1") > m.version_tuple("4.99")
# The download is checked against GitHub's SHA-256, and refused when it differs.
with _tf.TemporaryDirectory() as cache:
    m.APPS_CACHE = Path(cache)
    payload = b"release file"
    class Response(_io.BytesIO):
        def geturl(self): return "https://objects.githubusercontent.com/x"
        def __enter__(self): return self
        def __exit__(self, *a): return False
    real_open = m.urllib.request.urlopen
    m.urllib.request.urlopen = lambda request, timeout=0: Response(payload)
    log = _io.StringIO()
    good = m.download("https://github.com/a/b/file.tar.gz", _hl.sha256(payload).hexdigest(), log)
    assert good.read_bytes() == payload and "checked against GitHub's" in log.getvalue()
    try:
        m.download("https://github.com/a/b/file.tar.gz", "00" * 32, log)
        raise AssertionError("accepted a wrong checksum")
    except RuntimeError as e:
        assert "doesn't match" in str(e) and not (Path(cache) / "file.tar.gz").exists()
    m.urllib.request.urlopen = real_open
# Status: installed versions, updates and notes, without asking GitHub when the newest versions were checked recently.
with _tf.TemporaryDirectory() as state:
    m.STATE = Path(state)
    (m.STATE / "apps-latest.json").write_text(_json.dumps({"checked": __import__("time").time(), "apps": {
        "emby": {"version": "4.10.1.0"}, "qbittorrent": {"version": "5.1.2-1"}, "prowlarr": {"version": "2.1.0.5000"},
        "sonarr": {"error": "rate limited"}, "radarr": {"version": "5.20.0.1"}}}))
    m.deb_arch = lambda: "amd64"
    m.latest_release = lambda app, arch: (_ for _ in ()).throw(AssertionError("asked GitHub although the check is recent"))
    m.deb_version = lambda package: {"emby-server": "4.9.5.0", "qbittorrent-nox": "5.1.2-1"}.get(package)
    m.installed_version = (lambda real: lambda app_id, app: "2.1.0.5000" if app_id == "prowlarr" else None if app["kind"] == "servarr" else real(app_id, app))(m.installed_version)
    m.capture = (lambda real: lambda args, timeout=180, limit=65536: (0, "lxc\n") if args[0] == "systemd-detect-virt"
                 else (0, "active\n") if args[:2] == ["systemctl", "is-active"] else (0, "enabled\n") if args[:2] == ["systemctl", "is-enabled"] else real(args, timeout, limit))(m.capture)
    info = {a["id"]: a for a in m.apps_info()["apps"]}
    assert info["emby"]["installed"] and info["emby"]["update"] and info["emby"]["latest"] == "4.10.1.0"
    assert any("Proxmox" in n for n in info["emby"]["notes"]) == (not Path("/dev/dri").exists())
    assert info["qbittorrent"]["installed"] and not info["qbittorrent"]["update"], "same Ubuntu package version"
    assert info["prowlarr"]["installed"] and not info["prowlarr"]["update"] and info["prowlarr"]["service"]["active"]
    assert not info["sonarr"]["installed"] and info["sonarr"]["latestError"] == "rate limited" and info["radarr"]["service"] is None
for bad in ("../x", "Emby", "nope"):
    try:
        m.app_job("install", bad, _io.StringIO())
        raise AssertionError(f"accepted {bad}")
    except RuntimeError:
        pass
print("Apps: release lookup, checksum check, status and versions tests passed.")

# Preflight: on the newest release there is nothing to upgrade to, which is not a blocker.
assert "27.04" in m.newest_release_note("26.10", "normal") and "28.04 LTS" in m.newest_release_note("26.10", "lts")
print("Preflight newest-release note tests passed.")

# OpenCode: the version comes from the release tag; older CPUs get the baseline build; armhf has none.
import importlib.machinery as _im
o = _im.SourceFileLoader("cockpit_updates_opencode", str(Path(__file__).resolve().parents[1] / "cockpit-updates-runner")).load_module()
rel = {"tag_name": "v1.14.2", "assets": [
    {"name": "opencode-linux-x64.tar.gz", "browser_download_url": "https://github.com/anomalyco/opencode/releases/download/v1.14.2/opencode-linux-x64.tar.gz", "digest": "sha256:" + "ef" * 32},
    {"name": "opencode-linux-x64-baseline.tar.gz", "browser_download_url": "https://github.com/anomalyco/opencode/releases/download/v1.14.2/opencode-linux-x64-baseline.tar.gz"},
    {"name": "opencode-linux-x64-musl.tar.gz", "browser_download_url": "https://github.com/a/musl.tar.gz"},
    {"name": "opencode-linux-arm64.tar.gz", "browser_download_url": "https://github.com/a/arm64.tar.gz"}]}
o.https_get = lambda url, limit=0, accept="": json.dumps(rel).encode()
o.cpu_has_avx2 = lambda: True
assert o.latest_release(o.APPS["opencode"], "amd64") == ("1.14.2", rel["assets"][0]["browser_download_url"], "ef" * 32)
o.cpu_has_avx2 = lambda: False
assert o.latest_release(o.APPS["opencode"], "amd64")[1].endswith("x64-baseline.tar.gz")
assert o.latest_release(o.APPS["opencode"], "arm64")[1] == "https://github.com/a/arm64.tar.gz"
try:
    o.latest_release(o.APPS["opencode"], "armhf")
    raise AssertionError("armhf accepted")
except RuntimeError as e:
    assert "no build for armhf" in str(e)
rel["tag_name"] = "nightly"
try:
    o.latest_release(o.APPS["opencode"], "arm64")
    raise AssertionError("odd tag accepted")
except RuntimeError as e:
    assert "unexpected version" in str(e)
print("Apps: OpenCode release lookup (tag version, baseline build, no armhf) tests passed.")

# Run as a program with a loose umask (0), the helper first sets 022, so what it writes as root (unit files, cron
# files, logs) is never writable by other accounts. An unknown operation changes nothing.
import subprocess
probe = ("import os, runpy, sys\n"
         "sys.argv = ['cockpit-updates-runner', 'no-such-operation']\n"
         "try:\n    runpy.run_path(%r, run_name='__main__')\n"
         "except SystemExit:\n    pass\n"
         "print(oct(os.umask(0)))\n") % str(Path(__file__).resolve().parents[1] / "cockpit-updates-runner")
done = subprocess.run([sys.executable, "-I", "-c", probe], capture_output=True, text=True, preexec_fn=lambda: os.umask(0))
assert done.stdout.strip() == "0o22" and ("Invalid operation" in done.stderr or "Administrative access" in done.stderr), (done.stdout, done.stderr)
print("Helper umask test passed.")

# Automatic security updates: turning on installs unattended-upgrades and writes APT's periodic settings; off keeps it installed.
with tempfile.TemporaryDirectory() as folder:
    import subprocess as sp
    saved = (m.AUTO_UPGRADES, m.capture, m.write_record, m.osinfo, m.subprocess.run, m.systemctl)
    m.AUTO_UPGRADES = Path(folder) / "20auto-upgrades"
    state = {"installed": False}
    installs, records = [], []
    m.capture = lambda argv, *a, **k: (0, ("install ok installed" if state["installed"] else "")) if argv[0] == "dpkg-query" else \
        (0, "VALUE='%s'\n" % (m.AUTO_UPGRADES.read_text().split('Unattended-Upgrade "')[1][0] if argv[3] == "APT::Periodic::Unattended-Upgrade" and m.AUTO_UPGRADES.exists() else ""))
    m.write_record = lambda *a: records.append(a)
    m.osinfo = lambda: {"id": "ubuntu"}
    m.systemctl = lambda *a: "active"
    m.subprocess.run = lambda argv, **k: (installs.append(argv), state.update(installed=True), sp.CompletedProcess(argv, 0, "", ""))[2]
    on = m.security_updates("enable")
    assert on["installed"] and on["enabled"] and installs and installs[0][-1] == "unattended-upgrades", (on, installs)
    assert 'APT::Periodic::Unattended-Upgrade "1";' in m.AUTO_UPGRADES.read_text() and records[-1][0] == "security-updates"
    off = m.security_updates("disable")
    assert off["installed"] and not off["enabled"] and len(installs) == 1, "off never removes the package"
    for bad in ("on", "../x"):
        try:
            m.security_updates(bad)
        except RuntimeError:
            pass
        else:
            raise AssertionError(bad)
    m.AUTO_UPGRADES, m.capture, m.write_record, m.osinfo, m.subprocess.run, m.systemctl = saved
print("Automatic security updates: on (installing unattended-upgrades), off, refused actions tests passed.")
