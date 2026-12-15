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

- The sidebar opens on **Overview**, followed by **Updates** (Package Updates, Release Upgrade, Automatic Updates, Logs) and **System** (Logs, Scheduled tasks, Webhooks, Firewall, Plugins, Settings), as in Storage Console and Cloud Sync.
- **Plugins** lists the Cockpit plugins from this collection (Storage Console, Cloud Sync, Settings, Media Manager and Tailscale): the version Cockpit loads for you, and the newest version on GitHub, which is the latest release or the main branch when that is newer. With administrative access, **Install**, **Update** and **Remove** act on one plugin and **Update all** on every plugin, showing the installer's output, and each run's output is kept in **Logs**; they run `install-all.sh` (below), which the installer keeps root-owned at `/usr/local/sbin/cockpit-plugins-update`. The page checks GitHub for newer versions each time it opens, and Update all appears only when there is something to update. Below the plugins, **Cockpit pages** lists every page in Cockpit's menu and where it comes from. **Disable** hides a page from Cockpit for every account without deleting anything, using a Cockpit override file in `/etc/cockpit` (an existing override is kept and restored); **Enable** brings it back. **Remove** deletes a page: pages from an Ubuntu package are removed with apt after showing what apt will remove. Cockpit's own pages (from the cockpit-system, cockpit-ws or cockpit-bridge) are marked **Built-in**: they can be disabled but not removed separately, and Overview and Settings always stay enabled. Listing plugins and checking versions needs no administrative access; listing and removing pages does.

## Logs

**System → Logs** puts the server's logs on one timeline, newest first: **changes made in Settings** (updates, plugins, scheduled tasks, webhooks, firewall, with who made them and the full log of each), the **system journal**, the **firewall** (connections ufw blocked, allowed or limited, when its logging is on), **sign-ins and sudo** (successful and failed SSH and console sign-ins, sudo commands), **packages** (apt installs, upgrades and removals, from `/var/log/apt/history.log`), and **scheduled task and webhook runs** (how each run ended, and each webhook call). Choose the source, the level (errors; warnings and errors; or everything; changes made in Settings are always listed), and the time (the last hour up to 30 days), and search the text. Click an entry for its full text and a link to the page it belongs to. **Clear Settings' logs** deletes only Settings' own log files and history.

## Scheduled tasks

**System → Scheduled tasks** lists every systemd timer and cron job on the server in one table: what it runs, its schedule in plain words, its next and last run, and how the last run went. It also lists timers that accounts keep in their own systemd (`systemctl --user`, such as rootless Podman's), for accounts that are logged in or set to linger, and the scripts that `/etc/cron.daily`, weekly and monthly run. Jobs that belong to a plugin (Settings' automatic updates, Cloud Sync's sync jobs, Media Manager's YouTube and TV Shows timers) are labelled with a link to the plugin's own page, where they are changed. Filters show tasks created here, plugins', accounts' and the system's own, failed ones, and disabled ones, and a search box finds a task by name, command or account. Times are shown in the server's time zone, which the schedules use. It needs administrative access.

- **Run now** starts a task once, and **Stop** ends a running one. For a cron job, Run now runs the command with cron's environment through `systemd-run`, so its output can be shown.
- **Disable** and **Enable** stop and restart a task's schedule without deleting it. A timer is disabled and stopped with systemctl. A cron job in an account's crontab is commented out with `#cockpit-paused#`. Timers that a package ships disabled show as **Disabled** too and can be enabled. Cron jobs in `/etc/crontab` and `/etc/cron.d` are listed and can be run, but are enabled and disabled by their own package or plugin (editing a package's file makes its next upgrade ask about the change).
- **History** lists the last 10 runs with when each started, how long it took, how it went (succeeded, failed, timed out or stopped) and its exit code, and shows the output of any of them from the system journal. Cron keeps no output of its own, so for cron jobs only runs started here have a history.
- **New task** makes a systemd timer: a name, a description, the account it runs as, shell commands, and how often (every few minutes or hours, daily, chosen weekdays, monthly, or any systemd calendar expression), with a preview of the next runs. **Start from** fills the form with an example to adapt: back up a folder with rsync, delete old files, update Docker Compose containers, or restart a service. **Catch up** runs a task missed while the server was off. **More options**: **Stop after** ends a run that takes too long (`RuntimeMaxSec`), **Random delay** spreads start times (`RandomizedDelaySec`), a **working folder**, and **environment variables**. The command is kept in `/etc/cockpit-settings/tasks/NAME.sh`, the units as `/etc/systemd/system/cockpit-task-NAME.service` and `.timer`, and output goes to the system journal. These tasks don't need Settings to run, and keep running if Settings is removed.
- **Edit** and **Delete** work on tasks created here and on jobs in an account's crontab (`crontab -l -u ACCOUNT`); a crontab job's schedule is checked before it is saved. A package's timer (apt, fstrim and the like) has **Schedule**, which changes when it runs through a systemd override in `/etc/systemd/system/UNIT.timer.d/cockpit-settings-schedule.conf`, so package upgrades keep the change; **Restore the package's schedule** removes it. Plugins' tasks are changed on the plugin's own page, and accounts' own timers by the account.
- **Failure alerts** (optional, off until turned on): every 10 minutes a timer (`cockpit-settings-task-watch.timer`) checks for tasks whose last run failed or timed out since the last check and sends one message for each by HTTPS POST to an address you give, for example an [ntfy](https://ntfy.sh) topic, which the ntfy phone app shows as a notification. An access token, if given, is sent as a Bearer token and kept in `/etc/cockpit-settings/task-alerts.json`, readable only by root. **Save and send a test** checks the address. The **Overview** page shows how many tasks failed, with a link to them.
- Every change made here (created, changed, run, stopped, enabled, disabled, deleted, alerts turned on or off) is recorded in **Logs** with the account that made it.

## Webhooks

**System → Webhooks** gives another system (Home Assistant, a CI pipeline, a NAS, a phone shortcut) a secret link that runs something on this server. Each webhook either runs its own commands as a chosen account, or starts one of the scheduled tasks (a systemd timer), and can have a time limit. It can be created, edited, enabled, disabled, run by hand, stopped and deleted, and **History** shows its recent calls (when, from which address, and the answer) and its runs with their output. **Copy link** copies the link with its secret; the list shows only the address and port. **Edit → Make a new secret link** replaces the secret, and the old link stops working.

- Call it with `curl -X POST LINK` (or GET, if the webhook allows it). It answers at once: `202 {"status": "started"}`, `409` if it is still running, `429` if called again within 2 seconds, `403` while disabled, and `404` for an unknown link (after a one-second pause, to slow guessing). The request body is ignored.
- The **Listener** is off until turned on. Choose the port (default 9091), HTTPS with Cockpit's own certificate or plain HTTP (for a private network such as Tailscale, or behind a reverse proxy), and where it accepts calls: all addresses, whole interfaces (such as `tailscale0`, which follows its addresses if they change) or single addresses. It warns when the ufw firewall blocks the port.
- The listener is a small service (`cockpit-settings-webhooks.service`) that only checks the secret and starts the webhook's own service (`cockpit-hook-NAME.service`). The work runs in that service, with its account, time limit and journal. Webhook settings and secrets are in `/etc/cockpit-settings/webhooks.json`, readable only by root. Every change is recorded in **Logs**, and removing Settings turns the listener off.
- Anyone who has a link can start that webhook, so keep links private, prefer a private network, and use HTTPS when calls cross a network you don't control.

## Firewall

**System → Firewall** manages ufw (Ubuntu's Uncomplicated Firewall) the way an Azure network security group works. It offers to install ufw if it's missing, and warns if firewalld is also running.

- **Inbound and outbound security rules**, each with a priority (100 to 4096; lower is checked first, and the first matching rule decides), a name, source (Any, IP addresses or CIDR ranges, or a service tag: Tailscale, private networks, or the server's local network), source ports, destination, destination ports (such as 443, 80,443 or 8000-8100), protocol (Any, TCP or UDP), action (Allow or Deny), an optional interface and a description. **Service** fills in common ports (SSH, HTTPS, Cockpit, Plex, Emby and more). Actions are Allow, Deny, Reject (refuse at once) and Limit (allow, but block an address after 6 connections in 30 seconds), and a rule can log new connections or all packets. Rules can be edited, deleted, and **enabled or disabled**: a disabled rule is kept but not applied.
- **Default rules** are shown below them, as in Azure: loopback, replies to allowed connections, ICMP, and rule 65500, the default for everything else (DenyAllInBound and AllowAllOutBound unless changed under Settings).
- Each security rule becomes one or more ufw rules labelled `nsg:NAME`, applied in priority order. ufw rules made elsewhere are kept and checked after them, and **Import as security rules** turns them into security rules keeping their action, logging and order (application profiles become their ports); routed (forwarding) rules stay as ufw rules and can be deleted there. A change only redoes the ufw rules from the first one that differs, so edits are quick even with many rules, and if ufw refuses a rule, the previous rules are put back. The rules are kept in `/etc/cockpit-settings/firewall.json`.
- **Lockout protection**: turning the firewall on offers to add rules that keep Cockpit's port and SSH reachable, and any change that would leave no inbound rule allowing Cockpit's port asks for confirmation first.
- **Export** downloads the rules and default settings as JSON. **Import** reads such a file from any server, or Azure NSG rules (`az network nsg rule list -o json`, an NSG's JSON or an ARM template), shows a preview, and adds to or replaces the rules. Azure's `Internet` and `*` become Any, `VirtualNetwork` becomes the local network tag, and rules ufw can't express (ICMP, Azure-only service tags, application security groups) are listed and left out.
- **Open ports on this server** lists the programs accepting connections and whether the firewall lets them in, with **Add inbound rule** for each. **Recently blocked** shows the last blocked connections from the kernel log. **Settings** sets the default inbound, outbound and routed policies and the logging level. Docker publishes container ports around ufw, so its rules don't cover them.
- Every change is recorded in **Logs**. Removing Settings leaves ufw and its rules as they are.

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
