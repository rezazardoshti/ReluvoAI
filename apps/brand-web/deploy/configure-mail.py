#!/usr/bin/env python3
"""Provision only the website SMTP credential from the active VPS mail profile."""

import os
import re
import subprocess
from pathlib import Path

directory = Path("/etc/reluvoai/brand")
directory.mkdir(mode=0o700, parents=True, exist_ok=True)
if directory.is_symlink() or directory.stat().st_uid != 0:
    raise SystemExit("Unerwartetes Konfigurationsverzeichnis")
directory.chmod(0o700)

environment_path = directory / "mail.env"
credential_path = directory / "smtp-password"
if environment_path.is_file() and credential_path.is_file():
    raise SystemExit(0)

pid = subprocess.check_output(
    ["systemctl", "show", "reluvo-team-api", "-p", "MainPID", "--value"], text=True
).strip()
if not pid.isdecimal() or int(pid) < 2:
    raise SystemExit("Die Mailkonfiguration des Dienstes ist nicht erreichbar")

with open("/proc/" + pid + "/environ", "rb") as source:
    environment = dict(
        item.split(b"=", 1) for item in source.read().split(b"\0") if b"=" in item
    )
sender = environment.get(b"RECOVERY_MAIL_FROM", b"").strip()
host = environment.get(b"SMTP_HOST", b"smtp.ionos.de").strip()
password = environment.get(b"SMTP_PASSWORD") or environment.get(b"IONOS_SMTP_PASSWORD")
if (
    sender != b"info@reluvoai.com"
    or host not in (b"smtp.ionos.de", b"smtp.ionos.com")
    or not password
):
    raise SystemExit("Das erwartete IONOS-Postfach ist nicht eingerichtet")

os.umask(0o077)
if not credential_path.exists():
    with credential_path.open("xb") as target:
        target.write(password)
if not environment_path.exists():
    with environment_path.open("xb") as target:
        target.write(b"RELUVOSITE_SMTP_HOST=" + host + b"\nRELUVOSITE_SMTP_USER=" + sender + b"\n")
print("Separates SMTP-Profil der Hauptseite eingerichtet.")
