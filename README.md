# Settings

Settings (called System before version 0.2.7) is a local Cockpit plugin for Debian and Ubuntu package patching and for managing the other Cockpit plugins. It is independent of Cloud Sync and Storage Console, but uses their layout and colors.

## What it does

- Refresh APT package indexes, preview available package upgrades, and run `apt-get upgrade` as separate actions.
- Show the number and names of available upgrades on the page using a read-only APT simulation against cached package indexes. Held-back or phased packages are reported separately. Refresh indexes explicitly to check for newer repository data.
- Show whether the next Ubuntu release is offered by the official release upgrader, or whether Debian's official stable major version is newer. This is informational and does not replace a release-upgrade preflight.
- Optionally schedule a daily index refresh and package upgrade using only `/etc/cron.d/cockpit-settings`. The schedule is disabled until explicitly enabled and uses the server's local time. It does not alter shared cron or other schedules.
- Run operations through a root-owned helper, serialize this plugin's jobs, capture logs, and clear its completed logs and history after confirmation. Logs may contain sensitive repository URLs and are readable only by administrators.
- Show warnings when `apt-daily-upgrade.timer` is active, or when another site patch job described in `/etc/cockpit-settings/other-patcher.json` is active. That optional file names the job and its systemd timer and service, for example `{"name": "Nightly patch script", "timer": "nightly-patch.timer", "service": "nightly-patch.service", "lock": "/run/lock/nightly-patch.lock"}`. When a `lock` is given, Settings jobs also take that lock, so one job may wait or fail while the other runs. The Settings plugin does not disable or change the other job, which may have its own reboot policy.
- For Ubuntu, run an explicit preflight and then offer a separately confirmed one-click upgrade to the **next** release offered by `do-release-upgrade`. Debian package updates are supported, but one-click Debian distribution release upgrades are not implemented; they need the official interactive release procedure and review of APT sources. A kernel package upgrade is a routine APT upgrade, not necessarily a distribution release upgrade.
- Select **Generate and download system extract** on the Overview page to save a private timestamped `.tar.gz` under `~/system-extracts/` as the logged-in account and start a browser download of the same file. **Download again** retries without generating another archive. Use **Saved extracts** to download earlier archives. Extract each archive to a separate directory and compare `configuration.json` with `diff -u`. The file includes package versions and selection, service enablement, mount targets/types, network addresses and routes, selected kernel settings, and available container limits. The archive also includes resource summaries and a bounded folder listing. It does not collect raw service configuration, repository credentials, mount options, or file data; migrate those separately where needed.

- The sidebar opens on **Overview**, followed by **Updates** (Package Updates, Release Upgrade, Automatic Updates, Logs) and **System** (Scheduled tasks, Plugins, Settings), as in Storage Console and Cloud Sync.
- **Plugins** lists the Cockpit plugins from this collection (Storage Console, Cloud Sync, Settings, Media Manager and Tailscale): the version Cockpit loads for you, and the newest version on GitHub, which is the latest release or the main branch when that is newer. With administrative access, **Install**, **Update** and **Remove** act on one plugin and **Update all** on every plugin, showing the installer's output, and each run's output is kept in **Logs**; they run `install-all.sh` (below), which the installer keeps root-owned at `/usr/local/sbin/cockpit-plugins-update`. The page checks GitHub for newer versions each time it opens, and Update all appears only when there is something to update. Below the plugins, **Cockpit pages** lists every page in Cockpit's menu and where it comes from. **Disable** hides a page from Cockpit for every account without deleting anything, using a Cockpit override file in `/etc/cockpit` (an existing override is kept and restored); **Enable** brings it back. **Remove** deletes a page: pages from an Ubuntu package are removed with apt after showing what apt will remove. Cockpit's own pages (from the cockpit-system, cockpit-ws or cockpit-bridge) are marked **Built-in**: they can be disabled but not removed separately, and Overview and Settings always stay enabled. Listing plugins and checking versions needs no administrative access; listing and removing pages does.

## Scheduled tasks

**System → Scheduled tasks** lists every systemd timer and cron job on the server in one table: what it runs, its schedule in plain words, its next and last run, and how the last run went. It also lists timers that accounts keep in their own systemd (`systemctl --user`, such as rootless Podman's), for accounts that are logged in or set to linger, and the scripts that `/etc/cron.daily`, weekly and monthly run. Jobs that belong to a plugin (Settings' automatic updates, Cloud Sync's sync jobs, Media Manager's YouTube and TV Shows timers) are labelled with a link to the plugin's own page, where they are changed. Filters show tasks created here, plugins', accounts' and the system's own, failed ones, and paused or switched-off ones, and a search box finds a task by name, command or account. Times are shown in the server's time zone, which the schedules use. It needs administrative access.

- **Run now** starts a task once, and **Stop** ends a running one. For a cron job, Run now runs the command with cron's environment through `systemd-run`, so its output can be shown.
- **Pause** and **Resume** stop and restart a task's schedule without deleting it. A timer is disabled and stopped (and remembered as paused). A cron job in an account's crontab is commented out with `#cockpit-paused#`. Timers that a package ships switched off are shown as **Off** and can be turned on. Cron jobs in `/etc/crontab` and `/etc/cron.d` are listed and can be run, but are paused by their own package or plugin (editing a package's file makes its next upgrade ask about the change).
- **History** lists the last 10 runs with when each started, how long it took, how it went (succeeded, failed, timed out or stopped) and its exit code, and shows the output of any of them from the system journal. Cron keeps no output of its own, so for cron jobs only runs started here have a history.
- **New task** makes a systemd timer: a name, a description, the account it runs as, shell commands, and how often (every few minutes or hours, daily, chosen weekdays, monthly, or any systemd calendar expression), with a preview of the next runs. **Start from** fills the form with an example to adapt: back up a folder with rsync, delete old files, update Docker Compose containers, or restart a service. **Catch up** runs a task missed while the server was off. **More options**: **Stop after** ends a run that takes too long (`RuntimeMaxSec`), **Random delay** spreads start times (`RandomizedDelaySec`), a **working folder**, and **environment variables**. The command is kept in `/etc/cockpit-settings/tasks/NAME.sh`, the units as `/etc/systemd/system/cockpit-task-NAME.service` and `.timer`, and output goes to the system journal. These tasks don't need Settings to run, and keep running if Settings is removed.
- **Edit** and **Delete** work on tasks created here and on jobs in an account's crontab (`crontab -l -u ACCOUNT`); a crontab job's schedule is checked before it is saved. Packages' and plugins' tasks can't be edited or deleted here.
- **Failure alerts** (optional, off until turned on): every 10 minutes a timer (`cockpit-settings-task-watch.timer`) checks for tasks whose last run failed or timed out since the last check and sends one message for each by HTTPS POST to an address you give, for example an [ntfy](https://ntfy.sh) topic, which the ntfy phone app shows as a notification. An access token, if given, is sent as a Bearer token and kept in `/etc/cockpit-settings/task-alerts.json`, readable only by root. **Save and send a test** checks the address. The **Overview** page shows how many tasks failed, with a link to them.
- Every change made here (created, changed, run, stopped, paused, resumed, deleted, alerts turned on or off) is recorded in **Logs** with the account that made it.

## Safety and limitations

**Settings → Cockpit web access** can redirect TCP 80 and 443 on local addresses to Cockpit's standard port 9090. Cockpit handles HTTP-to-HTTPS and presents its existing certificate. The option starts disabled, requires nftables, and refuses to enable if a service is already listening on either port. Its systemd service owns a separate firewall table; a firewall reload that flushes all tables can remove the redirect. In that case, use **Restore redirect** from port 9090.

Routine upgrades use `apt-get upgrade --with-new-pkgs --no-remove`, noninteractive package prompts and configuration-file preservation options. They do not intentionally request a reboot; package scripts may still restart services. Held-back packages can remain, and a package may request a reboot.

Ubuntu release preflight refreshes package indexes, checks `dpkg --audit`, simulates routine upgrades, checks held packages and root free space, and asks the official release upgrader for the next release. The result expires after 30 minutes and is checked again immediately before upgrade. A 5 GiB free-space threshold is only a minimum, not a guarantee. It does not verify backups, predict release-upgrade package removals, validate third-party repositories, or guarantee success.

The Ubuntu release action uses `DistUpgradeViewNonInteractive`, which automatically accepts prompts. It may remove packages, disable third-party repositories, restart services, or reboot. It is **never scheduled**. Before starting, the user must acknowledge the risks, affirm that a restorable backup or snapshot has been verified, and type the target release. The tool cannot verify the backup. Multiple sequential release upgrades may be needed to reach a later version; unsupported development releases are not requested.

Clearing logs deletes only this plugin's completed log files and its history records. It refuses to run while a Settings plugin operation holds its lock. It does not clear APT, dpkg or other plugins' logs.

## Install or update everything

One command installs or updates all five plugins (Media Manager, Storage Console, Cloud Sync, Settings and Tailscale) from their latest releases on Debian or Ubuntu. Replace `yourname` with the account you sign in to Cockpit with:

```sh
curl -fsSL https://raw.githubusercontent.com/rzv1dk/cockpit-settings/main/install-all.sh | sudo sh -s -- --user yourname
```

Run the same command again whenever you want to update. For each plugin it compares what Cockpit actually loads for your account with the latest release and with the code on the main branch, and installs whichever is newest; anything already current is left alone and nothing is downgraded. Release downloads are checked against the SHA-256 checksum published with them; code from the main branch has no release checksum, and is used only when it is newer than the latest release or no release has installable files. A failed checksum never falls back to the code, and a plugin that fails doesn't stop the others.

Media Manager and Storage Console are installed for the whole system (Storage Console as a `.deb` where apt is used). Cockpit prefers plugins in your own `~/.local/share/cockpit`, so an older copy there would hide the new version; the command moves such copies to `NAME-backups` beside them. Cloud Sync and Settings are installed for your account, keeping the previous three copies in `~/.local/share/cockpit/NAME-backups`. Settings, jobs, media and logs are never touched. At the end it lists the version and folder Cockpit now loads for each plugin. Each run's output is also kept in `/var/log/cockpit-settings`, readable only by root, so it appears in Settings' **Logs** beside package updates, where it can be viewed and cleared.

Options go after `--user yourname`: `--only media-manager,cloud-sync` or `--skip storage-console` to choose plugins, and `--no-deps` to skip installing packages with apt. `--remove media-manager` (or a comma-separated list) removes plugins instead, deleting their program files: Media Manager and Storage Console first with their own uninstallers. Settings, jobs, schedules, media and logs are kept. After installing, open Cloud Sync once with administrative access so it can install its job runner.

## Local installation

Install, update and remove Settings like the other plugins: from **Plugins**, or with `install-all.sh` above. To install Settings on its own:

```sh
curl -fsSL https://github.com/rzv1dk/cockpit-settings/releases/latest/download/install.sh | sh
```

The plugin is installed per user at `~/.local/share/cockpit/cockpit-settings/`; its root-owned helper is `/usr/local/sbin/cockpit-settings-runner`. The helper stores logs and history in `/var/log/cockpit-settings`, preflight state in `/var/lib/cockpit-settings`, and operation locks in `/run/cockpit-settings`. All privileged actions require Cockpit administrative access. System extracts are written to the Cockpit user's own `~/system-extracts/` directory, owned by that user and readable only by them.

The helper and interface do not perform upgrades or enable a schedule merely by being installed or opened. APT actions and schedule changes require an explicit button confirmation.

The page performs a read-only APT simulation and an official network release-availability check when opened, then periodically refreshes those checks. These checks do not install packages or perform a distribution upgrade. The preflight separately refreshes APT indexes when explicitly requested.

If the interface and helper versions ever differ, a warning blocks package actions until Settings is updated again from Plugins. The installer keeps the previous three interface copies in `~/.local/share/cockpit/cockpit-settings-backups`.

## Tests

The tests are in `tests/`. `python3 tests/runner.test.py` and `node tests/settings.test.js` use temporary directories and mocked commands. They do not install packages, modify real cron entries, perform release upgrades, create accounts or write extracts into a real user profile. They don't replace real-browser, cross-distribution or real release-upgrade testing.

`sudo python3 tests/install-all.test.py` runs `install-all.sh` against local test releases with a temporary account, including checksum, archive and planted-link refusals. `sudo python3 tests/pages.test.py` lists and removes Cockpit pages for real, including two tiny test packages it installs and removes with dpkg and apt. Both must run as root in a disposable environment.

GitHub Actions runs all of them on every push to `main` and on pull requests; a release is built only from a version tag.

## Verifying a release

Every release file published from now on is signed by GitHub Actions with a build provenance attestation, which records the repository, workflow and commit that built it. Unlike `SHA256SUMS`, the signature is not stored in this repository, so it also shows the file came from this repository's own release workflow. With the [GitHub CLI](https://cli.github.com/):

```sh
gh attestation verify cockpit-settings-vX.Y.Z.tar.gz --repo rzv1dk/cockpit-settings
```

Releases published before this change carry only their checksums.

## License

Apache License 2.0. The stylesheet shares the palette and layout from the author's Cloud Sync and Storage Console plugins.

## Renamed from System

Before version 0.2.7 this plugin was called System, in the `rzv1dk/cockpit-system` repository (GitHub forwards the old address). Installing or updating Settings moves everything over by itself: the daily update schedule, logs and history, the standard web ports redirect and pages turned off with Disable. Then it deletes the old System copy and helper. The installer still accepts `system` as the plugin's name.
