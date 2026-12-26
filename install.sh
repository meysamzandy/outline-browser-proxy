#!/bin/sh
set -eu
cd -P -- "$(dirname -- "$0")"
case "$(uname -s):$(uname -m)" in
  Linux:x86_64) artifact=linux-amd64 ;;
  Linux:aarch64|Linux:arm64) artifact=linux-arm64 ;;
  *) printf '%s\n' 'این نسخه برای لینوکس است.' >&2; exit 1 ;;
esac

binary="$PWD/native/bin/outline-chrome-host-$artifact"
if [ ! -x "$binary" ]; then
  if ! command -v go >/dev/null 2>&1; then
    printf '%s\n' 'برای ساخت برنامهٔ محلی روی این سیستم، Go 1.26 یا جدیدتر لازم است.' >&2
    exit 1
  fi
  mkdir -p "$(dirname -- "$binary")"
  (cd native && CGO_ENABLED=0 go build -trimpath -o "$binary" .)
fi

python3 - "$binary" "$PWD" <<'PY'
import base64
import hashlib
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

name = "local.outline_chrome"
source, root = map(Path, sys.argv[1:])
store = root / "store-id.txt"
if store.is_file():
    extension_id = store.read_text().strip()
    if len(extension_id) != 32 or any(letter not in "abcdefghijklmnop" for letter in extension_id):
        raise SystemExit("The Chrome Web Store ID in this package is invalid.")
else:
    public_key = json.loads((root / "extension" / "manifest.json").read_text())["key"]
    encoded_id = hashlib.sha256(base64.b64decode(public_key)).hexdigest()[:32]
    extension_id = encoded_id.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))

home = Path.home()
config = Path(os.environ.get("CHROME_CONFIG_HOME") or os.environ.get("XDG_CONFIG_HOME") or home / ".config")
data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share")
host_dir = (data / "outline-chrome").resolve()
registration_dir = config / "google-chrome" / "NativeMessagingHosts"
host_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
registration_dir.mkdir(mode=0o700, parents=True, exist_ok=True)

binary = host_dir / "outline-chrome-host"
with tempfile.NamedTemporaryFile(dir=host_dir, delete=False) as staging:
    pending = Path(staging.name)
try:
    shutil.copyfile(source, pending)
    pending.chmod(0o700)
    pending.replace(binary)
finally:
    pending.unlink(missing_ok=True)

manifest = {
    "name": name,
    "description": "Outline transport for Google Chrome",
    "path": str(binary),
    "type": "stdio",
    "allowed_origins": [f"chrome-extension://{extension_id}/"],
}
with tempfile.NamedTemporaryFile(dir=registration_dir, mode="w", delete=False) as staging:
    pending = Path(staging.name)
    try:
        json.dump(manifest, staging, indent=2)
        staging.flush()
        pending.replace(registration_dir / f"{name}.json")
    finally:
        pending.unlink(missing_ok=True)

print("The Outline companion for Google Chrome is installed.")
print("برنامهٔ همراه Outline برای Google Chrome نصب شد.")
if store.is_file():
    print(f"Chrome Web Store: https://chromewebstore.google.com/detail/{extension_id}")
else:
    print(f"Load unpacked / بارگذاری از پوشه: {root / 'extension'}")
print(f"Extension ID / شناسهٔ اکستنشن: {extension_id}")
PY
