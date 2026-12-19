# Shared kit

The files every plugin in this collection carries, so they look and behave the same:

- `cockpit-kit.js`: the styled confirm dialog, toasts, the administrative-access lock screen and its watcher.
- `plugin-update.js`: the Overview's version check against GitHub and its one-click update.

This folder is the master copy. Each plugin keeps an identical copy next to its own scripts and a copy of
`kit.sha256`. Its release workflow fails if its copy was changed without updating `kit.sha256`, and warns when
the master copy here is newer. To change the kit, change it here, run `sha256sum cockpit-kit.js plugin-update.js cockpit-kit.css cockpit-layout.css > kit.sha256`,
then copy all five files into each plugin.
