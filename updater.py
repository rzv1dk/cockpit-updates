#!/usr/bin/python3 -I
"""Retired. Settings is now installed, updated and removed from its Plugins page, like the
other plugins. This file stays only because installers from before Settings 0.2.9 expect
to find it; nothing runs it."""
import json
import sys

print(json.dumps({"error": "Update Settings from its Plugins page."}))
sys.exit(1)
