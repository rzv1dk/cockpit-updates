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
m = importlib.machinery.SourceFileLoader("cockpit_settings_test", str(Path(__file__).resolve().parents[1] / "cockpit-settings-runner")).load_module()

with tempfile.TemporaryDirectory(prefix="cockpit-settings-test-") as folder:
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
            return 0, f"New release '{offered[0]}' available.\n"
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
                   "1 upgraded, 1 newly installed, 0 to remove and 2 not upgraded.\n")
    m.capture = updates_capture
    summary = m.updates_info()
    assert summary["upgraded"] == 1 and summary["new"] == 1 and summary["held"] == 2
    assert [p["name"] for p in summary["packages"]] == ["example", "new-dependency"]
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
    m.plugin_list = lambda home: "cockpit-settings\t0.1.2\n"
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
        assert manifest["user"] == "tester" and manifest["generator"] == "cockpit-settings " + m.VERSION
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
with tempfile.TemporaryDirectory(prefix="cockpit-settings-migrate-") as folder:
    t = Path(folder)
    old_lib, old_log, old_etc = t / "var/lib/cockpit-system", t / "var/log/cockpit-system", t / "etc/cockpit-system"
    new_lib, new_log, new_etc = t / "var/lib/cockpit-settings", t / "var/log/cockpit-settings", t / "etc/cockpit-settings"
    (old_lib / "page-overrides").mkdir(parents=True)
    (old_lib / "page-overrides/x.override.json").write_text("{}")
    old_log.mkdir(parents=True)
    (old_log / "old.log").write_text("old")
    new_log.mkdir(parents=True)
    (new_log / "new.log").write_text("new")
    old_etc.mkdir(parents=True)
    (old_etc / "other-patcher.json").write_text("{}")
    m.LEGACY_DIRS = ((old_lib, new_lib), (old_log, new_log), (old_etc, new_etc))
    (t / "cron").mkdir()
    m.LEGACY_CRON, m.CRON = t / "cron/cockpit-system", t / "cron/cockpit-settings"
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
    assert "disabled-by-cockpit-settings" in (m.OVERRIDES / "tool.override.json").read_text()
    assert (m.OVERRIDES / "other.override.json").read_text() == '{"menu": {"index": {"order": 5}}}'
    assert m.migrate() == {"done": [], "problems": []}, "running it again changes nothing"
    # A schedule changed by hand is left alone.
    m.CRON.unlink()
    m.LEGACY_CRON.write_text("0 1 * * * root something-else\n")
    assert m.migrate()["problems"] and m.LEGACY_CRON.exists() and not m.CRON.exists()
print("Migration from Cockpit System tests passed.")

# Scheduled tasks: the cron reader and the schedule helpers (no real crontab or systemd).
from datetime import datetime
def stamps(expr, after, count=1):
    return [t.strftime("%a %Y-%m-%d %H:%M") for t in m.cron_next(expr, datetime.strptime(after, "%Y-%m-%d %H:%M"), count)]
assert stamps("*/5 * * * *", "2026-12-15 10:02", 2) == ["Tue 2026-12-15 10:05", "Tue 2026-12-15 10:10"]
assert stamps("0 9 * * mon-fri", "2026-12-18 10:00") == ["Mon 2026-12-21 09:00"], "skips the weekend"
assert stamps("@monthly", "2026-12-15 10:00") == ["Fri 2027-01-01 00:00"]
assert stamps("30 2 1 * sun", "2026-12-15 10:00") == ["Sun 2026-12-20 02:30"], "day or weekday when both are set"
assert stamps("0 0 29 2 *", "2026-12-15 10:00") == ["Tue 2028-02-29 00:00"]
for bad in ("61 * * * *", "* * *", "0 25 * * *", "@sometimes", "*/0 * * * *"):
    try:
        m.cron_parse(bad)
    except (ValueError, RuntimeError):
        pass
    else:
        raise AssertionError(f"{bad} should be refused")
assert m.cron_describe("*/5 * * * *") == "Every 5 minutes"
assert m.cron_describe("30 6 * * *") == "Daily at 06:30"
assert m.calendar_describe("*-*-* 06,18:00:00") == "Daily at 06:00, 18:00"
assert m.calendar_describe("Mon,Fri *-*-* 07:15:00") == "Weekly on Mon, Fri at 07:15"
assert m.calendar_describe("*-*-* 00/6:05:00") == "Every 6 hours at :05"
assert m.calendar_for({"kind": "minutes", "every": 15}) == "*:0/15"
assert m.calendar_for({"kind": "daily", "time": "02:30"}) == "*-*-* 02:30:00"
assert m.calendar_for({"kind": "weekly", "time": "07:15", "days": ["Mon", "Fri"]}) == "Mon,Fri *-*-* 07:15:00"
assert m.calendar_for({"kind": "monthly", "day": 28, "time": "01:00"}) == "*-*-28 01:00:00"
for bad in ({"kind": "minutes", "every": 7}, {"kind": "daily", "time": "25:00"}, {"kind": "weekly", "time": "07:15", "days": []},
            {"kind": "monthly", "day": 31, "time": "01:00"}, {"kind": "custom", "calendar": "x\nOnBootSec=1"}, {"kind": "nope"}):
    try:
        m.calendar_for(bad)
    except (ValueError, RuntimeError):
        pass
    else:
        raise AssertionError(f"{bad} should be refused")
crontab = '''MAILTO=""
# Say hello
*/5 * * * * echo hello
#cockpit-paused# 0 1 * * * backup.sh

# m h dom mon dow command
# An example of a longer explanation
17 * * * * cd / && run-parts --report /etc/cron.hourly
'''
jobs = m.cron_lines(crontab, "crontab", "tester")
assert [j["comment"] for j in jobs] == ["Say hello", "", ""], jobs
assert [j["paused"] for j in jobs] == [False, True, False]
assert jobs[0]["env"] == {"MAILTO": ""} and jobs[0]["user"] == "tester"
assert m.cron_name(jobs[2]) == "Hourly scripts in /etc/cron.hourly" and m.cron_name(jobs[1]) == "backup.sh"
assert len({j["id"] for j in jobs}) == 3
system = m.cron_lines("# Nightly photos\n15 3 * * * root /usr/bin/true\n", "/etc/cron.d/cloud-sync", None)
assert system[0]["user"] == "root" and system[0]["comment"] == "Nightly photos"
props = "Id=x.timer\nTimersMonotonic={ OnUnitActiveUSec=1d ; next_elapse=0 }\nTimersMonotonic={ OnBootUSec=15min ; next_elapse=0 }\n"
m.tool = lambda argv, text=None, timeout=60: SimpleNamespace(returncode=0, stdout=props, stderr="")
assert m.calendar_text(m.unit_properties(["x.timer"], ["Id", "TimersMonotonic"])["x.timer"]["TimersMonotonic"])[1] == [("OnUnitActiveUSec", "1d"), ("OnBootUSec", "15min")]
print("Scheduled tasks tests passed.")

# Run history from journal entries; options read back from a task's units; alert settings checked.
E = lambda at, inv, **f: (at, inv, {"MESSAGE": "", **f})
entries = [E(100, "a" * 32, MESSAGE="Starting x...", JOB_TYPE="start"), E(101, "a" * 32, MESSAGE="hello"),
           E(102, "a" * 32, MESSAGE="Finished x.", JOB_TYPE="start", JOB_RESULT="done"),
           E(200, "b" * 32, MESSAGE="Starting x...", JOB_TYPE="start"),
           E(205, "b" * 32, MESSAGE="x: Main process exited, code=exited, status=3/NOTIMPLEMENTED", EXIT_CODE="exited", EXIT_STATUS="3"),
           E(205, "b" * 32, MESSAGE="x: Failed with result 'exit-code'."),
           E(300, "c" * 32, MESSAGE="Starting x..."), E(310, "c" * 32, MESSAGE="x: Main process exited, code=killed, status=15/TERM",
                                                         EXIT_CODE="killed", EXIT_STATUS="15"),
           E(310, "c" * 32, MESSAGE="Stopped x."),
           E(400, "d" * 32, MESSAGE="x: Failed with result 'timeout'."),
           E(500, "e" * 32, MESSAGE="Starting x...")]
runs = m.run_history(entries)
assert [(r["result"], r["exit"]) for r in runs] == [("running", None), ("timeout", None), ("stopped", None), ("failed", "3"), ("success", None)], runs
assert runs[-1]["lines"] == 1 and runs[3]["end"] - runs[3]["start"] == 5
with tempfile.TemporaryDirectory() as units:
    m.TASK_UNITS = Path(units)
    (m.TASK_UNITS / "cockpit-task-x.service").write_text('[Service]\nWorkingDirectory=/srv/x\nEnvironment="A=1 \\"q\\" 50%%"\nRuntimeMaxSec=60min\n')
    (m.TASK_UNITS / "cockpit-task-x.timer").write_text("[Timer]\nRandomizedDelaySec=5min\n")
    assert m.task_options("x") == {"timeLimit": 60, "randomDelay": 5, "workdir": "/srv/x", "env": ['A=1 "q" 50%']}, m.task_options("x")
    assert m.task_options("missing")["timeLimit"] == 0
    m.TASK_ALERTS = Path(units) / "alerts.json"
    m.has_systemd = lambda: False
    m.log_change = lambda *a: None
    for bad in ({"enabled": True, "url": "http://example.com/t"}, {"enabled": True, "url": "https://"}, {"enabled": True, "url": "https://x.test/t", "token": "a b"}):
        try:
            m.save_alerts(bad)
        except RuntimeError:
            pass
        else:
            raise AssertionError(f"{bad} should be refused")
    assert m.save_alerts({"enabled": True, "url": "https://ntfy.example/topic", "token": "tk"}) == {"enabled": True, "url": "https://ntfy.example/topic", "hasToken": True}
    assert oct(m.TASK_ALERTS.stat().st_mode & 0o777) == "0o600", "the token file is private"
    assert m.save_alerts({"enabled": True, "url": "https://ntfy.example/topic"})["hasToken"], "a blank token keeps the saved one"
print("Run history, task options and alert settings tests passed.")

# Webhooks: where the listener may accept calls, the services it starts, and the links it shows.
m.network_choices = lambda: [{"interface": "lo", "addresses": ["127.0.0.1"], "up": True},
                             {"interface": "tailscale0", "addresses": ["100.64.0.5", "fd7a::5"], "up": True}]
assert m.valid_binds(["iface:tailscale0", "addr:127.0.0.1", "iface:tailscale0"]) == ["addr:127.0.0.1", "iface:tailscale0"]
assert m.valid_binds(["all", "iface:lo"]) == ["all"]
for bad in ([], ["iface:eth9"], ["addr:10.0.0.1"], ["tailscale0"], "all"):
    try:
        m.valid_binds(bad)
    except RuntimeError:
        pass
    else:
        raise AssertionError(f"{bad} should be refused")
assert m.bind_addresses(["iface:tailscale0"]) == ["100.64.0.5", "fd7a::5"] and m.bind_addresses(["all"]) is None
urls = m.hook_urls({"tls": True, "port": 9091, "binds": ["iface:tailscale0"]}, "T" * 43)
assert urls == ["https://100.64.0.5:9091/hook/" + "T" * 43, "https://[fd7a::5]:9091/hook/" + "T" * 43], urls
text = m.hook_unit_text("x", {"kind": "command", "description": "Deploy", "user": "tester", "timeLimit": 15}, Path("/etc/cockpit-settings/webhooks/x.sh"))
assert "User=tester" in text and "RuntimeMaxSec=15min" in text and "ExecStart=/bin/sh /etc/cockpit-settings/webhooks/x.sh" in text
text = m.hook_unit_text("y", {"kind": "task", "description": "Trim", "task": "usertimer:tester:podman-auto-update.timer"}, None)
assert "ExecStart=/usr/bin/systemctl --user -M tester@ start podman-auto-update.service" in text and "User=" not in text
text = m.hook_unit_text("z", {"kind": "task", "description": "Trim", "task": "timer:fstrim.timer"}, None)
assert "ExecStart=/usr/bin/systemctl start fstrim.service" in text
print("Webhook binding, link and unit tests passed.")

# Firewall: ufw rules read back, security rules expanded into ufw commands, and the lockout check.
rule = m.ufw_rule_parse("ufw allow in on eth0 from 10.0.0.0/8 port 1000:2000 to any port 9090 proto tcp comment 'nsg:Web'")
assert (rule["action"], rule["iface"], rule["from"], rule["fromPort"], rule["port"], rule["proto"], rule["comment"]) == \
    ("allow", "eth0", "10.0.0.0/8", "1000:2000", "9090", "tcp", "nsg:Web"), rule
assert m.ufw_rule_parse("ufw allow 22/tcp")["port"] == "22" and m.ufw_rule_parse("ufw allow OpenSSH")["app"] == "OpenSSH"
assert m.ufw_rule_parse("ufw route allow in on wg0 out on eth0")["route"] and m.ufw_rule_parse("echo hi") is None
m.ufw_defaults = lambda: {"incoming": "deny", "outgoing": "allow", "routed": "deny", "ipv6": True, "logging": "low"}
m.local_networks = lambda: ["192.0.2.0/24"]
web = {"name": "Web", "priority": 100, "direction": "inbound", "action": "allow", "protocol": "any", "iface": "", "enabled": True,
       "source": {"kind": "tag", "tag": "Tailscale"}, "sourcePorts": "*", "destination": {"kind": "ip", "addresses": ["192.0.2.10"]},
       "destinationPorts": "80,8000-8100"}
commands = m.nsg_expand(web) if Path("/proc/sys/net/ipv6").exists() else []
if commands:
    assert commands == [["allow", "in", "from", "100.64.0.0/10", "to", "192.0.2.10", "port", "80,8000:8100", "proto", "tcp", "comment", "nsg:Web"],
                        ["allow", "in", "from", "100.64.0.0/10", "to", "192.0.2.10", "port", "80,8000:8100", "proto", "udp", "comment", "nsg:Web"]], commands
rules = [{"name": "SSH", "priority": 100, "direction": "inbound", "action": "allow", "protocol": "tcp", "iface": "",
          "source": {"kind": "any"}, "sourcePorts": "*", "destination": {"kind": "any"}, "destinationPorts": "22"}]
d = m.ufw_defaults()
assert m.nsg_lockout(rules, d, 9090), "default deny with no Cockpit rule locks out"
cockpit = {**rules[0], "name": "Cockpit", "priority": 200, "destinationPorts": "9090", "source": {"kind": "tag", "tag": "Tailscale"}}
assert not m.nsg_lockout(rules + [cockpit], d, 9090)
assert m.nsg_lockout(rules + [{**cockpit, "enabled": False}], d, 9090), "a disabled rule doesn't count"
deny_all = {**rules[0], "name": "DenyAll", "priority": 150, "action": "deny", "protocol": "any", "destinationPorts": "*"}
assert m.nsg_lockout(rules + [deny_all, cockpit], d, 9090), "a deny for everyone before the allow locks out"
assert not m.nsg_lockout([], {**d, "incoming": "allow"}, 9090)
for bad in ({"destinationPorts": "70000"}, {"destinationPorts": "90-80"}, {"priority": 99}, {"name": "bad name"},
            {"source": {"kind": "tag", "tag": "Internet"}}, {"action": "maybe"}):
    try:
        m.nsg_rule_clean({**rules[0], "name": "X", "priority": 300, **bad}, rules)
    except RuntimeError:
        pass
    else:
        raise AssertionError(f"{bad} should be refused")
print("Firewall rule parsing, expansion and lockout tests passed.")
