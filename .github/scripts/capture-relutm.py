"""Capture authenticated app screens on the test-only Android emulator."""

import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path


def adb(*args, capture=False, check=True):
    return subprocess.run(
        ["adb", *args],
        stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=check,
    )


def hierarchy():
    if adb("shell", "uiautomator", "dump", "/sdcard/relutm.xml", check=False).returncode:
        return []
    data = adb("exec-out", "cat", "/sdcard/relutm.xml", capture=True, check=False).stdout
    try:
        return list(ET.fromstring(data).iter("node"))
    except ET.ParseError:
        return []


def find(predicate, description, timeout=35):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for node in hierarchy():
            if predicate(node.attrib):
                return node.attrib
        time.sleep(0.7)
    raise RuntimeError(f"Expected visible reluTM element: {description}")


def named(label, widget=None):
    return find(
        lambda attributes: (
            attributes.get("text") == label or attributes.get("content-desc") == label
        )
        and (widget is None or attributes.get("class", "").endswith(widget)),
        label,
    )


def tap(attributes):
    left, top, right, bottom = map(int, re.findall(r"\d+", attributes["bounds"]))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def fill(label, value):
    field_label = lambda node: node.get("class", "").endswith("EditText") and node.get("content-desc") == label
    tap(find(field_label, label))
    find(lambda node: field_label(node) and node.get("focused") == "true", f"focused {label}")
    if value.isascii() and value.isdigit():
        adb("shell", "input", "keyevent", *(f"KEYCODE_{digit}" for digit in value))
    else:
        adb("shell", "input", "text", value)
    if label != "Passwort *":
        find(lambda node: field_label(node) and node.get("text") == value, f"filled {label}")
    keyboard = adb("shell", "dumpsys", "input_method", capture=True).stdout
    if b"mInputShown=true" in keyboard or b"mIsInputViewShown=true" in keyboard:
        adb("shell", "input", "keyevent", "4")


def report_login_state():
    for fields in hierarchy():
        label = fields.get("text", "")
        if label.startswith(("Bitte ", "Anmeldung ", "Sie sind ", "Ihr Zugang ", "Network ", "Das Passwort ", "Ungültige ", "HTTP ")):
            print(f"Sign-in message: {label[:180]}")


def save(name):
    image = adb("exec-out", "screencap", "-p", capture=True).stdout
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError("The Android emulator did not return a PNG")
    Path("capture", name).write_bytes(image)


def main():
    Path("capture").mkdir(exist_ok=True)
    adb("shell", "wm", "size", "1080x1920")
    adb("shell", "wm", "density", "440")
    adb("shell", "settings", "put", "system", "system_locales", "de-DE")
    adb("install", "/tmp/relutm.apk")
    adb("shell", "monkey", "-p", "com.reluvoai.team", "-c", "android.intent.category.LAUNCHER", "1")
    fill("Firmencode *", "RV-XYXYFBAA")
    fill("Personal-ID *", "1000014")
    fill("Passwort *", os.environ["DEMO_PASSWORD"])
    tap(find(
        lambda node: node.get("clickable") == "true"
        and "Anmelden" in (node.get("text"), node.get("content-desc")),
        "Anmelden",
    ))
    try:
        find(lambda node: "Hallo, Demo" in node.get("text", "") or "Hallo, Demo" in node.get("content-desc", ""), "signed-in overview")
    except RuntimeError:
        report_login_state()
        raise
    time.sleep(1.0)
    save("reluTM-01-Uebersicht.png")
    tap(named("Menü öffnen"))
    tap(find(lambda node: node.get("text") == "Arbeitszeit" or node.get("content-desc") == "Arbeitszeit", "Arbeitszeit"))
    find(
        lambda node: "Projekt auswählen" in node.get("text", "")
        or node.get("text", "").startswith("Büroorganisation"),
        "loaded timesheet",
    )
    time.sleep(1.0)
    save("reluTM-02-Arbeitszeit.png")


if __name__ == "__main__":
    main()
