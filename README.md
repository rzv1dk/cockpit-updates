# Updates

Updates (called Settings until 0.8.0, and System before 0.2.7; the repository and its server names were cockpit-settings until 0.12.0, which moves them over by itself and leaves a page that sends old /cockpit-settings links here) is a local Cockpit plugin for Debian and Ubuntu package patching and for managing the other Cockpit plugins. It is independent of Cloud Sync and Storage Console, but uses their layout and colors.

## Shared with the other plugins

- **Version and one-click update in the title bar.** Next to the version number, the title bar shows whether it is the newest on GitHub (the latest release, or the main branch when that is newer). When it isn't, **Update to vX.Y.Z** installs it, with the progress in a dialog, then **Reload to finish update**. The check is kept for an hour. One-click updates need [Updates](https://github.com/rzv1dk/cockpit-updates), which installs the collection's installer.
- **Keep logs.** Every change is recorded, with who made it, in `/var/log/cockpit-updates`. On the Logs page, choose how long records are kept (7 days to a year, or forever; 90 days unless changed): older ones are deleted automatically. **Clear logs** deletes them all now and keeps one record saying who cleared them.
- **Export and import settings** (Settings): the daily update schedule, the restart window and the notification settings, to keep or to load on another server. The notification access token isn't included.

## What it does

- Refresh APT package indexes, preview available package upgrades, and run `apt-get upgrade` as separate actions.
- Show the number and names of available upgrades on the page using a read-only APT simulation against cached package indexes. Held-back or phased packages are reported separately. Refresh indexes explicitly to check for newer repository data.
- Show whether the next Ubuntu release is offered by the official release upgrader, or whether Debian's official stable major version is newer. This is informational and does not replace a release-upgrade preflight.
- Optionally schedule a daily index refresh and package upgrade using only `/etc/cron.d/cockpit-updates`. The schedule is disabled until explicitly enabled and uses the server's local time. It does not alter shared cron or other schedules.
- **Automatic security updates** (Automatic Updates page): turn Ubuntu's unattended-upgrades on or off. Turning it on installs the package if needed and writes `/etc/apt/apt.conf.d/20auto-upgrades`; security updates then install every day by themselves, separately from the schedule above. Turning it off keeps the package installed. It never restarts the server unless its own Automatic-Reboot setting is on (the page says which). Security's automatic updates check links here.
- Run operations through a root-owned helper, serialize this plugin's jobs, capture logs, delete records older than the chosen time (90 days unless changed), and clear them all after confirmation. Logs may contain sensitive repository URLs and are readable only by administrators.
- Show warnings when `apt-daily-upgrade.timer` is active, or when another site patch job described in `/etc/cockpit-updates/other-patcher.json` is active. That optional file names the job and its systemd timer and service, for example `{"name": "Nightly patch script", "timer": "nightly-patch.timer", "service": "nightly-patch.service", "lock": "/run/lock/nightly-patch.lock"}`. When a `lock` is given, Updates jobs also take that lock, so one job may wait or fail while the other runs. Updates does not disable or change the other job, which may have its own reboot policy.
- For Ubuntu, run an explicit preflight and then offer a separately confirmed one-click upgrade to the **next** release offered by `do-release-upgrade`. Debian package updates are supported, but one-click Debian distribution release upgrades are not implemented; they need the official interactive release procedure and review of APT sources. A kernel package upgrade is a routine APT upgrade, not necessarily a distribution release upgrade.
- Select **Generate and download system extract** on the Overview page to save a private timestamped `.tar.gz` under `~/system-extracts/` as the logged-in account and start a browser download of the same file. **Download again** retries without generating another archive. Use **Saved extracts** to download earlier archives. Extract each archive to a separate directory and compare `configuration.json` with `diff -u`. The file includes package versions and selection, service enablement, mount targets/types, network addresses and routes, selected kernel settings, and available container limits. The archive also includes resource summaries and a bounded folder listing. It does not collect raw service configuration, repository credentials, mount options, or file data; migrate those separately where needed.

- The sidebar opens on **Overview**, followed by **Updates** (Package Updates, Release Upgrade, Automatic Updates, Logs) and **System** (Logs, Plugins, Settings), as in Storage Console and Cloud Sync.
- **Settings → Notifications** is one alert address for every plugin in this collection (off until turned on). Every 10 minutes `cockpit-notify-watch.timer` looks for failures since the last check and sends one message for each by HTTPS POST, for example to an [ntfy](https://ntfy.sh) topic: a failed scheduled task, webhook command, backup or sync job, Media Manager job, package update or release upgrade, a storage pool, disk or SMART problem in Storage Console's health report, and the firewall being turned off. Choose which of these to send. The address and optional access token are in `/etc/cockpit-updates/notify.json`, readable only by root; **Save and send a test** checks them. The first install takes over Scheduled Tasks' own failure alerts. Other tools can send through it too: `sudo cockpit-notify send backups "Title" "Message"`.
- Without administrative access, Updates shows a lock screen, except for **Plugins**, which only reads versions from GitHub.
- Every plugin in this collection shows its installed version on its **Overview**, beside the newest on GitHub (the latest release, or the main branch if it is newer; checked once an hour, or on **Check again**). When a newer one is there, **Update now** updates that plugin with this installer, shows the output, and offers **Reload Cockpit** to load it. Updates' own version is at the bottom of its Overview.
- **Plugins** lists the Cockpit plugins from this collection (Storage Console, Cloud Sync, Updates, Media Manager, Scheduled Tasks, Webhooks, Network and Security): the version Cockpit loads for you, and the newest version on GitHub, which is the latest release or the main branch when that is newer. With administrative access, **Install**, **Update** and **Remove** act on one plugin and **Update all** on every plugin, showing the installer's output, and each run's output is kept in **Logs**; they run `install-all.sh` (below), which the installer keeps root-owned at `/usr/local/sbin/cockpit-plugins-update`. The page checks GitHub for newer versions each time it opens, and Update all appears only when there is something to update. Below the plugins, **Cockpit pages** lists every page in Cockpit's menu and where it comes from. **Disable** hides a page from Cockpit for every account without deleting anything, using a Cockpit override file in `/etc/cockpit` (an existing override is kept and restored); **Enable** brings it back. **Remove** deletes a page: pages from an Ubuntu package are removed with apt after showing what apt will remove. Cockpit's own pages (from the cockpit-system, cockpit-ws or cockpit-bridge) are marked **Built-in**: they can be disabled but not removed separately, and Overview and Settings always stay enabled. Listing plugins and checking versions needs no administrative access; listing and removing pages does.

## Plugins

The Plugins page lists, in one table:

- this collection's plugins, from GitHub, with Install, Update, Update all and Remove;
- Cockpit's **Files** (`cockpit-files`, cockpit-project's file manager), from Ubuntu's packages, with Install, Update and Remove;
- any other Cockpit plugin installed from a package (for example `cockpit-podman` or `cockpit-machines`: a `cockpit*` package that adds pages to Cockpit), with Update when apt has a newer version.

Every install or update shows its output on the page and is kept in Logs. Plugins from Ubuntu's packages are kept up to date by Package Updates too. Reload Cockpit after installing or removing one.

## Apps

The Apps page installs, updates and removes common server apps with one click, each with what it needs and as a systemd service that starts with the server. It is meant for Ubuntu servers and Ubuntu LXC containers on Proxmox VE.

| App | Comes from | Port |
|---|---|---|
| Emby Server | Emby's GitHub releases (.deb) | 8096 |
| qBittorrent (qbittorrent-nox) | Ubuntu's packages | 8080 |
| Prowlarr | Prowlarr's GitHub releases | 9696 |
| Sonarr | Sonarr's GitHub releases | 8989 |
| Radarr | Radarr's GitHub releases | 7878 |
| OpenCode (AI coding agent, web interface) | OpenCode's GitHub releases | 4096 |

- Downloads from GitHub are checked against the SHA-256 GitHub publishes for the file, and only GitHub addresses are used.
- Each app runs under its own system account in the `media` group, so the apps can share download and library folders. Give that group access to those folders.
- Remove stops the service and removes the program. Settings and data in `/var/lib/<app>` (or the package's own folder) are kept, so installing again picks them up.
- Emby's hardware transcoding needs `/dev/dri`. In an LXC container on Proxmox, pass the GPU through to the container; the page says when it is missing.
- qBittorrent prints a temporary admin password the first time it starts; it is shown in the job's log.
- OpenCode runs `opencode serve` as its own account, working on code in `/var/lib/opencode/projects`. Its web interface needs a password: the username is `opencode`, and a random password is made at install, shown in the job's output and kept in `/etc/cockpit-updates/opencode.env` (readable by root only). It can edit files and run commands as that account, so give it access only to what it should work on. Sign in to an AI provider from its settings.
- Newest versions are checked at most every 6 hours, or straight away with Check for new versions.

## Logs

**System → Logs** puts the server's logs on one timeline, newest first: **changes made in Updates and the other plugins (Network, Security, Scheduled Tasks, Webhooks, Storage Console, Cloud Sync and Media Manager)** (updates, plugins, scheduled tasks, webhooks, firewall, port forwarding and proxies, with who made them and the full log of each), the **system journal**, the **firewall** (connections ufw blocked, allowed or limited, when its logging is on), **sign-ins and sudo** (successful and failed SSH and console sign-ins, sudo commands), **packages** (apt installs, upgrades and removals, from `/var/log/apt/history.log`), and **scheduled task and webhook runs** (how each run ended, and each webhook call). Choose the source, the level (errors; warnings and errors; or everything; changes are always listed), and the time (the last hour up to 30 days), and search the text. Click an entry for its full text and a link to the page it belongs to. **Clear Settings' logs** deletes only Settings' own log files and history.

## Scheduled tasks and webhooks

Scheduled tasks and failure alerts moved to the **Scheduled Tasks** plugin ([cockpit-scheduled-tasks](https://github.com/rzv1dk/cockpit-scheduled-tasks)) in 0.7.0, and webhooks to the **Webhooks** plugin ([cockpit-webhooks](https://github.com/rzv1dk/cockpit-webhooks)) in 0.7.1. Each has its own entry under System in Cockpit's menu, with its own Logs and Settings. Installing them moves tasks, webhooks, alert settings, the webhook listener and their history over unchanged; tasks keep running and webhook links keep working. Updating Settings with the installer brings them along when tasks or webhooks were set up here. The Overview still summarises tasks (failed and running), and Logs still shows their runs, webhook calls and their changes. Old links to Settings' Scheduled tasks and Webhooks pages point there.

## Firewall and web ports

The firewall, and using Cockpit on the standard web ports (80 and 443), moved to **Network** ([cockpit-network](https://github.com/rzv1dk/cockpit-network)) in 0.6.0, with network status and usage, port forwarding, proxies and Tailscale. Installing Network moves the firewall rules and an existing web ports redirect over unchanged. From Network 1.8.0 and Security 0.3.0, the firewall is managed in **Security** ([cockpit-security](https://github.com/rzv1dk/cockpit-security)), which moves Network's rules over unchanged; Network shows it read only, and keeps port forwarding, proxies and the web ports redirect. Old links to the Firewall page, the firewall-off alert and **Open Firewall** in Logs point to Security.

## Safety and limitations

- On the newest Ubuntu release, the release preflight says so and when the next release is usually out, rather than reporting a blocker.

Routine upgrades use `apt-get upgrade --with-new-pkgs --no-remove`, noninteractive package prompts and configuration-file preservation options. They do not intentionally request a reboot; package scripts may still restart services. Held-back packages can remain, and a package may request a reboot.

Ubuntu release preflight refreshes package indexes, checks `dpkg --audit`, simulates routine upgrades, checks held packages and root free space, and asks the official release upgrader for the next release. The result expires after 30 minutes and is checked again immediately before upgrade. A 5 GiB free-space threshold is only a minimum, not a guarantee. It does not verify backups, predict release-upgrade package removals, validate third-party repositories, or guarantee success.

The Ubuntu release action uses `DistUpgradeViewNonInteractive`, which automatically accepts prompts. It may remove packages, disable third-party repositories, restart services, or reboot. It is **never scheduled**. Before starting, the user must acknowledge the risks, affirm that a restorable backup or snapshot has been verified, and type the target release. The tool cannot verify the backup. Multiple sequential release upgrades may be needed to reach a later version; unsupported development releases are not requested.

Clearing logs deletes only this plugin's completed log files and its history records, and leaves one record saying who cleared them. It refuses to run while an Updates operation holds its lock. It does not clear APT, dpkg or other plugins' logs.

## Install or update everything

One command installs or updates all eight plugins (Media Manager, Storage Console, Cloud Sync, Webhooks, Scheduled Tasks, Network, Security and Updates) from their latest releases on Debian or Ubuntu. Replace `yourname` with the account you sign in to Cockpit with:

```sh
curl -fsSL https://raw.githubusercontent.com/rzv1dk/cockpit-updates/main/install-all.sh | sudo sh -s -- --user yourname
```

Run the same command again whenever you want to update. For each plugin it compares what Cockpit actually loads for your account with the latest release and with the code on the main branch, and installs whichever is newest; anything already current is left alone and nothing is downgraded. Release downloads are checked against the SHA-256 checksum published with them; code from the main branch has no release checksum, and is used only when it is newer than the latest release or no release has installable files. A failed checksum never falls back to the code, and a plugin that fails doesn't stop the others.

Media Manager and Storage Console are installed for the whole system (Storage Console as a `.deb` where apt is used). Cockpit prefers plugins in your own `~/.local/share/cockpit`, so an older copy there would hide the new version; the command moves such copies to `NAME-backups` beside them. Cloud Sync and Updates are installed for your account, keeping the previous three copies in `~/.local/share/cockpit/NAME-backups`. Settings, jobs, media and logs are never touched. At the end it lists the version and folder Cockpit now loads for each plugin. Each run's output is also kept in `/var/log/cockpit-updates`, readable only by root, so it appears in Updates' **Logs** beside package updates, where it can be viewed and cleared.

Options go after `--user yourname`: `--only media-manager,cloud-sync` or `--skip storage-console` to choose plugins, and `--no-deps` to skip installing packages with apt. `--remove media-manager` (or a comma-separated list) removes plugins instead, deleting their program files: Media Manager and Storage Console first with their own uninstallers. Settings, jobs, schedules, media and logs are kept. After installing, open Cloud Sync once with administrative access so it can install its job runner.

## Local installation

Install, update and remove Updates like the other plugins: from **Plugins**, or with `install-all.sh` above. To install Updates on its own:

```sh
curl -fsSL https://github.com/rzv1dk/cockpit-updates/releases/latest/download/install.sh | sh
```

The plugin is installed per user at `~/.local/share/cockpit/cockpit-updates/`; its root-owned helper is `/usr/local/sbin/cockpit-updates-runner`. The helper stores logs and history in `/var/log/cockpit-updates`, preflight state in `/var/lib/cockpit-updates`, and operation locks in `/run/cockpit-updates`. All privileged actions require Cockpit administrative access. System extracts are written to the Cockpit user's own `~/system-extracts/` directory, owned by that user and readable only by them.

The helper and interface do not perform upgrades or enable a schedule merely by being installed or opened. APT actions and schedule changes require an explicit button confirmation.

The page performs a read-only APT simulation and an official network release-availability check when opened, then periodically refreshes those checks. These checks do not install packages or perform a distribution upgrade. The preflight separately refreshes APT indexes when explicitly requested.

If the interface and helper versions ever differ, a warning blocks package actions until Updates is updated again from Plugins. The installer keeps the previous three interface copies in `~/.local/share/cockpit/cockpit-updates-backups`.

## Tests

The tests are in `tests/`. `python3 tests/runner.test.py` and `node tests/settings.test.js` use temporary directories and mocked commands. They do not install packages, modify real cron entries, perform release upgrades, create accounts or write extracts into a real user profile. They don't replace real-browser, cross-distribution or real release-upgrade testing.

`sudo python3 tests/install-all.test.py` runs `install-all.sh` against local test releases with a temporary account, including checksum, archive and planted-link refusals. `sudo python3 tests/pages.test.py` lists and removes Cockpit pages for real, including two tiny test packages it installs and removes with dpkg and apt. Both must run as root in a disposable environment.

GitHub Actions runs all of them on every push to `main` and on pull requests; a release is built when a push to `main` raises `VERSION` to a version with no tag yet (the workflow creates the `vX.Y.Z` tag itself), or from a version tag pushed by hand.

## Verifying a release

Every release file published from now on is signed by GitHub Actions with a build provenance attestation, which records the repository, workflow and commit that built it. Unlike `SHA256SUMS`, the signature is not stored in this repository, so it also shows the file came from this repository's own release workflow. With the [GitHub CLI](https://cli.github.com/):

```sh
gh attestation verify cockpit-updates-vX.Y.Z.tar.gz --repo rzv1dk/cockpit-updates
```

Releases published before this change carry only their checksums.

## License

Apache License 2.0. The stylesheet shares the palette and layout from the author's Cloud Sync and Storage Console plugins.

## Renamed from System

Before version 0.2.7 this plugin was called System, in the `rzv1dk/cockpit-system` repository, which has been retired. Installing or updating Settings moves everything over by itself: the daily update schedule, logs and history, the standard web ports redirect and pages turned off with Disable. Then it deletes the old System copy and helper. The installer still accepts `system` as the plugin's name.

## Shared kit

`kit/` is the master copy of the files every plugin in this collection carries: the styled confirm dialog, toasts and lock screen (`cockpit-kit.js`), and the Overview's version check and update (`plugin-update.js`). Each plugin's release workflow checks its copy against `kit.sha256` and warns when this master copy is newer.
