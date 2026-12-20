#!/usr/bin/python3
"""cockpit-notify: settings, the token kept private, taking over Scheduled Tasks' alerts, and what the watch
timer reports (failed services from the journal, failed updates, storage problems, the firewall turned off),
each once. Runs against a temporary root; messages are captured instead of sent."""
import importlib.machinery
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    os.environ["COCKPIT_NOTIFY_ROOT"] = str(root)
    loader = importlib.machinery.SourceFileLoader("notify", str(repo / "cockpit-notify"))
    spec = importlib.util.spec_from_loader("notify", loader)
    n = importlib.util.module_from_spec(spec)
    loader.exec_module(n)
    sent = []
    n.post = lambda s, title, message, level="error": sent.append((title, message, level))
    journal = []
    real_run = subprocess.run

    def fake_run(args, **kw):
        if args[0] == "journalctl":
            return subprocess.CompletedProcess(args, 0, "\n".join(json.dumps(e) for e in journal), "")
        return subprocess.CompletedProcess(args, 0, "", "")
    n.subprocess.run = fake_run

    # Taking over Scheduled Tasks' alerts: only its events, and only once.
    old = root / "etc/cockpit-scheduled-tasks/task-alerts.json"
    old.parent.mkdir(parents=True)
    old.write_text(json.dumps({"enabled": True, "url": "https://ntfy.example/alerts", "token": "tk_secret"}))
    assert n.migrate() == {"done": ["Scheduled Tasks' failure alerts"]}
    assert n.migrate() == {"done": []}
    status = n.main(["status"])
    assert status["enabled"] and status["hasToken"] and "tk_secret" not in json.dumps(status), status
    assert status["events"]["tasks"] and not status["events"]["backups"]
    assert oct(n.CONFIG.stat().st_mode & 0o777) == "0o600"
    assert (root / "etc/systemd/system/cockpit-notify-watch.timer").exists()

    # Saving: HTTPS only, the token kept unless replaced, every event can be chosen.
    for bad in ({"enabled": True, "url": "http://ntfy.example/x"}, {"enabled": True, "url": "https://ntfy.example/x", "token": "two words"}):
        try:
            n.save(bad, "tester")
            raise AssertionError(f"accepted {bad}")
        except RuntimeError:
            pass
    n.save({"enabled": True, "url": "https://ntfy.example/alerts", "events": {k: True for k in n.EVENTS}}, "tester")
    assert n.settings()["token"] == "tk_secret" and all(n.settings()["events"].values())
    n.STATE.write_text(json.dumps({"since": int(time.time()) - 3600}))

    # send: only for events that are on.
    assert n.send("backups", "Backup failed") == {"sent": True} and sent[-1][0] == "Backup failed"
    n.save({"enabled": True, "url": "https://ntfy.example/alerts", "events": {"backups": False}}, "tester")
    assert n.send("backups", "Backup failed") == {"sent": False}
    n.save({"enabled": True, "url": "https://ntfy.example/alerts", "events": {"backups": True}}, "tester")
    sent.clear()

    # The watch timer: a failed task and backup from the journal, a failed update record, a storage problem, the firewall turned off.
    now = int(time.time())
    journal[:] = [{"UNIT": "cockpit-task-nightly-report.service", "MESSAGE": "cockpit-task-nightly-report.service: Failed with result 'exit-code'.",
                   "__REALTIME_TIMESTAMP": str((now - 60) * 1000000)},
                  {"UNIT": "cockpit-cloud-sync-job-photos.service", "JOB_RESULT": "failed", "MESSAGE": "Failed to start",
                   "__REALTIME_TIMESTAMP": str((now - 50) * 1000000)},
                  {"UNIT": "cockpit-task-nightly-report.service", "MESSAGE": "Finished.", "__REALTIME_TIMESTAMP": str((now - 40) * 1000000)}]
    logs = root / "var/log/cockpit-updates"
    logs.mkdir(parents=True, exist_ok=True)
    started = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(now - 30))
    (logs / "20261215T000000Z-aaaaaaaa.json").write_text(json.dumps({"action": "Install available updates", "status": "failed", "started": started, "error": "dpkg was interrupted"}))
    feed = root / "etc/cockpit-storage-console/health-feed.conf"
    feed.parent.mkdir(parents=True)
    feed.write_text("# Storage Console host health report file\n/srv/report/health.json\n")
    report = root / "srv/report/health.json"
    report.parent.mkdir(parents=True)
    report.write_text(json.dumps({"version": 1, "pools": [{"name": "tank", "state": "DEGRADED", "disks": [{"name": "d1", "state": "FAULTED", "smart": {"state": "FAILED"}}]}]}))
    ufw = root / "etc/ufw/ufw.conf"
    ufw.parent.mkdir(parents=True)
    ufw.write_text("ENABLED=yes\n")
    n.watch()
    titles = [t for t, _, _ in sent]
    assert any("Scheduled Tasks: nightly-report failed" in t for t in titles), titles
    assert any("Cloud Sync: photos failed" in t for t in titles), titles
    assert any("Updates: Install available updates failed" in t for t in titles), titles
    assert any(t.startswith("Storage problem") for t in titles) and "SMART" in next(m for t, m, _ in sent if t.startswith("Storage")), sent
    assert not any("Firewall" in t for t in titles), "the firewall was on: nothing to say"
    # The next check: the same storage problem and old failures aren't sent again; the firewall turning off is.
    sent.clear(); journal.clear()
    ufw.write_text("ENABLED=no\n")
    n.watch()
    assert [t for t, _, _ in sent] == [f"Firewall turned off on {os.uname().nodename}"], sent
    # Turned off: nothing is checked or sent.
    sent.clear()
    n.save({"enabled": False}, "tester")
    assert n.watch() == {"sent": 0} and not sent
    assert not (root / "etc/systemd/system/cockpit-notify-watch.timer").exists()
    # Changes are recorded in Updates' Logs.
    actions = [json.loads(p.read_text())["action"] for p in logs.glob("*.json")]
    assert "Notifications: turned off" in actions, actions
    # The newer checks: a backup that hasn't succeeded for N days, a full disk, a restart needed, a certificate expiring.
    sent.clear()
    n.save({"enabled": True, "url": "https://ntfy.example/alerts", "limits": {"backupDays": 2, "diskPercent": 80, "certDays": 30},
            "events": {k: k in ("stale-backups", "disk", "restart", "certificates") for k in n.EVENTS}}, "tester")
    for bad in ({"limits": {"diskPercent": 120}}, {"limits": {"backupDays": "3"}}):
        try:
            n.save({"enabled": True, "url": "https://ntfy.example/alerts", **bad}, "tester")
            raise AssertionError(f"accepted {bad}")
        except RuntimeError:
            pass
    assert n.main(["status"])["limits"] == {"backupDays": 2, "diskPercent": 80, "certDays": 30}
    jobs = root / "etc/cockpit-cloud-sync/jobs.json"
    jobs.parent.mkdir(parents=True)
    jobs.write_text(json.dumps({"jobs": [{"id": "photos", "name": "Photos", "enabled": True, "schedules": [{"type": "daily"}]},
                                         {"id": "docs", "name": "Docs", "enabled": True, "schedules": [{"type": "daily"}]},
                                         {"id": "manual", "name": "Manual only", "enabled": True, "schedules": []}]}))
    hist = root / "var/lib/cockpit-cloud-sync/history.tsv"
    hist.parent.mkdir(parents=True)
    now = int(time.time())
    hist.write_text(f"photos\t{now - 5 * 86400}\t{now - 5 * 86400}\tok\t0\tschedule\tts\t\n"
                    f"photos\t{now - 3600}\t{now - 3600}\tfailed\t1\tschedule\tts\t\n"
                    f"docs\t{now - 3600}\t{now - 3600}\tok\t0\tschedule\tts\t\n"
                    f"manual\t{now - 30 * 86400}\t{now - 30 * 86400}\tok\t0\tmanual\tts\t\n")
    n.full_disks = lambda p: [{"mount": "/", "used": 40}, {"mount": "/srv/data", "used": 91}]
    (root / "run").mkdir(exist_ok=True)
    (root / "run/reboot-required").write_text("*** System restart required ***\n")
    (root / "run/reboot-required.pkgs").write_text("linux-image-6.8.0-50\n")
    certs = root / "etc/letsencrypt/live/example.org"
    certs.mkdir(parents=True)
    import subprocess as sp
    real_run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(certs / "key.pem"), "-out", str(certs / "cert.pem"),
              "-days", "5", "-subj", "/CN=example.org"], capture_output=True, check=True)
    n.subprocess.run = real_run
    n.journal_failures = lambda patterns, since: []
    n.watch()
    titles = [t for t, _, _ in sent]
    assert any("Backup overdue" in t and "Photos" in t for t in titles) and not any("Docs" in t or "Manual" in t for t in titles), titles
    assert any("Disk space low" in t and "/srv/data" in t for t in titles) and not any(t.endswith(": /") for t in titles), titles
    assert any(t.startswith("Restart needed") for t in titles) and "linux-image" in next(m for t, m, _ in sent if t.startswith("Restart needed"))
    assert any(t.startswith("Certificate expiring") for t in titles) and "/etc/letsencrypt/live/example.org/cert.pem" in next(m for t, m, _ in sent if t.startswith("Certificate"))
    assert next(l for t, _, l in sent if t.startswith("Restart needed")) == "warning"
    # Each is reported once, not on every check.
    sent.clear()
    n.watch()
    assert sent == [], sent
    # Once things recover and go wrong again, they are reported again.
    (root / "run/reboot-required").unlink()
    n.watch()
    (root / "run/reboot-required").write_text("*** System restart required ***\n")
    n.watch()
    assert [t for t, _, _ in sent if t.startswith("Restart needed")], sent
    # Plugin updates: once a day, each new version once.
    sent.clear()
    n.save({"enabled": True, "url": "https://ntfy.example/alerts", "events": {k: k == "plugin-updates" for k in n.EVENTS}}, "tester")
    n.installed_plugins = lambda: {"Network": "1.5.0", "Webhooks": "1.4.0"}
    n.github_version = lambda repo, f: {"rzv1dk/cockpit-network": "1.6.0", "rzv1dk/cockpit-webhooks": "1.4.0"}.get(repo)
    st = json.loads(n.STATE.read_text()); st.pop("pluginsChecked", None); n.STATE.write_text(json.dumps(st))
    n.watch()
    assert [t for t, _, _ in sent] == [f"Update available: Network v1.6.0 on {n.host()}"], sent
    assert sent[0][2] == "info" and "v1.5.0 is installed" in sent[0][1]
    sent.clear()
    n.watch()
    assert sent == [], "not again within the day"
    st = json.loads(n.STATE.read_text()); st["pluginsChecked"] = 0; n.STATE.write_text(json.dumps(st))
    n.watch()
    assert sent == [], "the same version isn't told twice"
    n.github_version = lambda repo, f: "1.7.0" if repo == "rzv1dk/cockpit-network" else None
    st = json.loads(n.STATE.read_text()); st["pluginsChecked"] = 0; n.STATE.write_text(json.dumps(st))
    n.watch()
    assert [t for t, _, _ in sent] == [f"Update available: Network v1.7.0 on {n.host()}"], sent
    assert n.newer("1.10.0", "1.9.9") and not n.newer("1.4.0", "1.4.0")

    # The settings file holds the token: it is never readable by other accounts, not even while it is written,
    # whatever the umask; a readable copy left by earlier versions is removed.
    stale = n.CONFIG.with_name(n.CONFIG.name + ".new")
    stale.write_text(json.dumps({"token": "tk_old"}))
    stale.chmod(0o644)
    seen_modes = []  # each file's mode once its content is written: just before it is set to the final mode
    real_chmod = n.os.chmod
    def watching_chmod(target, mode, *a, **kw):
        seen_modes.append(os.stat(target).st_mode & 0o777)
        return real_chmod(target, mode, *a, **kw)
    n.os.chmod = watching_chmod
    old_umask = os.umask(0)
    try:
        n.save({"enabled": True, "url": "https://ntfy.example/alerts", "token": "tk_new"}, "tester")
    finally:
        os.umask(old_umask)
        n.os.chmod = real_chmod
    assert seen_modes and all(m == 0o600 for m in seen_modes), [oct(m) for m in seen_modes]
    assert oct(n.CONFIG.stat().st_mode & 0o777) == "0o600" and oct(n.STATE.stat().st_mode & 0o777) == "0o600"
    assert not stale.exists() and not list(n.CONFIG.parent.glob(f".{n.CONFIG.name}.*")), list(n.CONFIG.parent.iterdir())
    assert n.settings()["token"] == "tk_new"

    # The token goes only to the configured host: a redirect elsewhere drops it, one on the same host keeps it.
    import urllib.request
    def redirected(to):
        req = urllib.request.Request("https://ntfy.example/alerts", data=b"x", headers={"Authorization": "Bearer tk_new"}, method="POST")
        return n.HTTPSOnly().redirect_request(req, None, 302, "Found", {}, to)
    assert redirected("https://elsewhere.example/x").get_header("Authorization") is None
    assert redirected("https://ntfy.example/other").get_header("Authorization") == "Bearer tk_new"
    try:
        redirected("http://ntfy.example/x")
        raise AssertionError("followed a redirect to plain HTTP")
    except RuntimeError:
        pass
print("Notifications: settings, private token, takeover of task alerts, per-event sending, and watch (journal failures, failed updates, storage problems, firewall off, overdue backups, disk space, restart needed, expiring certificates, plugin updates, each once) tests passed.")

# Run as a program with a loose umask (0), the watch units it writes as root are not writable by other accounts.
with tempfile.TemporaryDirectory() as folder:
    request = json.dumps({"enabled": True, "url": "https://ntfy.example/alerts", "token": "tk_x"})
    done = subprocess.run([sys.executable, "-I", str(repo / "cockpit-notify"), "save"], input=request, capture_output=True, text=True,
                          env={"PATH": os.environ["PATH"], "COCKPIT_NOTIFY_ROOT": folder}, preexec_fn=lambda: os.umask(0))
    assert done.returncode == 0, done.stderr
    for unit in ("cockpit-notify-watch.service", "cockpit-notify-watch.timer"):
        mode = (Path(folder) / "etc/systemd/system" / unit).stat().st_mode & 0o777
        assert mode == 0o644, (unit, oct(mode))
    assert (Path(folder) / "etc/cockpit-updates/notify.json").stat().st_mode & 0o777 == 0o600
print("Notifications: units and settings written with a safe umask: tests passed.")
