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
    logs = root / "var/log/cockpit-settings"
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
print("Notifications: settings, private token, takeover of task alerts, per-event sending, and watch (journal failures, failed updates, storage problems, firewall off, each once) tests passed.")
