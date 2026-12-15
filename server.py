#!/usr/bin/env python3
"""
Heartzig Band dashboard - the little "dev server".

What it does, in plain English:
  1. Shows the app (everything in the "public" folder) at http://localhost:8000
  2. Saves your data (tasks, money, etc.) into data/heartzig-data.json
  3. Keeps one backup copy per day in data/backups/
  4. Powers the "Update" button: it checks GitHub for a newer version of the
     app, downloads it, keeps a copy of the old version in code-backups/,
     and swaps in the new files. It never touches the data folder.

Start it:   python3 server.py
Stop it:    press Control + C in the Terminal window

It only uses things that come with Python, so there is nothing else to install.
It only listens on your own Mac (127.0.0.1), so nobody else on the Wi-Fi can open it.
"""

import datetime
import functools
import http.server
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(HERE, "public")
DATA_DIR = os.path.join(HERE, "data")
DATA_FILE = os.path.join(DATA_DIR, "heartzig-data.json")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")
VERSION_FILE = os.path.join(HERE, "version.json")
UPDATE_CONFIG = os.path.join(HERE, "update.json")
CODE_BACKUP_DIR = os.path.join(HERE, "code-backups")
MAX_BODY = 5 * 1024 * 1024  # 5 MB is plenty for band data
MAX_DOWNLOAD = 30 * 1024 * 1024
ALLOWED_HOSTS = {"localhost", "127.0.0.1"}

# The only things an update may replace. "data" is never on this list.
CODE_FILES = ["server.py", "README.md", "version.json", "update.json", ".gitignore"]
CODE_DIRS = ["public"]

SERVER = None  # set in main(), used to restart after an update


# ---------------------------------------------------------------- data

def read_data():
    if not os.path.exists(DATA_FILE):
        return {}
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def write_data(obj):
    os.makedirs(BACKUP_DIR, exist_ok=True)
    # One backup per day: before the first save of the day, copy the current file.
    today = datetime.date.today().isoformat()
    backup = os.path.join(BACKUP_DIR, "heartzig-data-" + today + ".json")
    if os.path.exists(DATA_FILE) and not os.path.exists(backup):
        shutil.copyfile(DATA_FILE, backup)
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
    os.replace(tmp, DATA_FILE)  # swap in all at once, so a crash never leaves half a file


# ---------------------------------------------------------------- updates

def read_json_file(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def local_version():
    return read_json_file(VERSION_FILE, {"version": "0"})


def update_source():
    cfg = read_json_file(UPDATE_CONFIG, {})
    repo = str(cfg.get("repo") or "").strip()
    branch = str(cfg.get("branch") or "main").strip()
    if not repo or repo.count("/") != 1:
        return None
    return repo, branch


def version_tuple(v):
    parts = []
    for p in str(v).split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts)


def download(url, limit, agent="heartzig-dashboard-updater"):
    """Fetch a URL. Uses Python first, then the Mac's own curl as a backup."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": agent})
        with urllib.request.urlopen(req, timeout=20) as res:
            body = res.read(limit + 1)
    except Exception:
        try:
            body = subprocess.run(
                ["curl", "-fsSL", "--max-time", "60", "-A", agent, url],
                check=True, capture_output=True,
            ).stdout
        except Exception:
            raise RuntimeError("Couldn't reach GitHub. Check the internet and try again later.")
    if len(body) > limit:
        raise RuntimeError("The download was bigger than expected, so it was skipped.")
    return body


def latest_commit(repo, branch):
    """Ask github.com which commit is newest on the branch right now.

    This page is never served from a saved copy, so a new version shows up
    the moment it's on GitHub. Returns None if it can't tell.
    """
    url = "https://github.com/%s.git/info/refs?service=git-upload-pack" % repo
    try:
        text = download(url, 200000, agent="git/2.40 heartzig-dashboard-updater").decode("utf-8", "replace")
    except RuntimeError:
        return None
    want = "refs/heads/" + branch
    for line in text.split("\n"):
        line = line.split("\x00")[0].strip()
        if line.endswith(" " + want):
            sha = line[:-len(want) - 1][-40:]
            if len(sha) == 40 and all(c in "0123456789abcdef" for c in sha):
                return sha
    return None


def check_for_update():
    src = update_source()
    current = local_version()
    if not src:
        return {"configured": False, "current": current.get("version")}
    repo, branch = src
    commit = latest_commit(repo, branch)
    ref = commit or branch
    url = "https://github.com/%s/raw/%s/version.json?t=%d" % (repo, ref, int(time.time()))
    try:
        latest = json.loads(download(url, 100000).decode("utf-8"))
        if not isinstance(latest, dict):
            raise ValueError("not an object")
    except ValueError:
        raise RuntimeError("GitHub sent back something unexpected. Try again later.")
    newer = version_tuple(latest.get("version")) > version_tuple(current.get("version"))
    return {
        "configured": True,
        "current": current.get("version"),
        "latest": latest.get("version"),
        "notes": latest.get("notes", ""),
        "available": newer,
        "commit": commit,
    }


def safe_members(zf):
    """Return (inside-zip name, relative path) for code files only, skipping anything odd."""
    names = [n for n in zf.namelist() if not n.endswith("/")]
    if not names:
        raise RuntimeError("The download was empty.")
    top = names[0].split("/")[0]
    out = []
    for n in names:
        if not n.startswith(top + "/"):
            continue
        rel = n[len(top) + 1:]
        parts = rel.split("/")
        if not rel or rel.startswith("/") or ".." in parts or "\\" in rel:
            continue
        if parts[0] in CODE_DIRS or (len(parts) == 1 and parts[0] in CODE_FILES):
            out.append((n, rel))
    if not any(rel == "server.py" for _, rel in out) or not any(rel.startswith("public/") for _, rel in out):
        raise RuntimeError("The download didn't look like the Heartzig app, so nothing was changed.")
    return out


def backup_code():
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    dest = os.path.join(CODE_BACKUP_DIR, "before-update-" + stamp)
    os.makedirs(dest, exist_ok=True)
    for name in CODE_FILES:
        if os.path.exists(os.path.join(HERE, name)):
            shutil.copy2(os.path.join(HERE, name), os.path.join(dest, name))
    for name in CODE_DIRS:
        if os.path.isdir(os.path.join(HERE, name)):
            shutil.copytree(os.path.join(HERE, name), os.path.join(dest, name))
    # Keep only the 5 newest backups.
    olds = sorted(d for d in os.listdir(CODE_BACKUP_DIR) if d.startswith("before-update-"))
    for d in olds[:-5]:
        shutil.rmtree(os.path.join(CODE_BACKUP_DIR, d), ignore_errors=True)
    return dest


def apply_update():
    info = check_for_update()
    if not info.get("configured"):
        raise RuntimeError("Updates aren't set up yet.")
    if not info.get("available"):
        return {"updated": False, "current": info.get("current")}
    repo, branch = update_source()
    if info.get("commit"):
        url = "https://github.com/%s/archive/%s.zip" % (repo, info["commit"])
    else:
        url = "https://github.com/%s/archive/refs/heads/%s.zip" % (repo, branch)
    blob = download(url, MAX_DOWNLOAD)
    try:
        zf = zipfile.ZipFile(io.BytesIO(blob))
    except zipfile.BadZipFile:
        raise RuntimeError("The download was damaged. Try again later.")
    members = safe_members(zf)

    # 1. Unpack into a temporary folder next to the app.
    staging = tempfile.mkdtemp(prefix=".update-", dir=HERE)
    try:
        for name, rel in members:
            target = os.path.join(staging, *rel.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with zf.open(name) as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)

        # 2. Keep a copy of the current version in code-backups/.
        backup_code()

        # 3. Swap in the new files. The data folder is never touched.
        for name in CODE_DIRS:
            new_dir = os.path.join(staging, name)
            if os.path.isdir(new_dir):
                old_dir = os.path.join(HERE, name)
                trash = os.path.join(staging, ".old-" + name)
                if os.path.isdir(old_dir):
                    os.replace(old_dir, trash)
                os.replace(new_dir, old_dir)
        for name in CODE_FILES:
            new_file = os.path.join(staging, name)
            if os.path.isfile(new_file):
                os.replace(new_file, os.path.join(HERE, name))
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return {"updated": True, "current": local_version().get("version")}


def restart_soon():
    """Start this server again so a new server.py takes effect."""
    def go():
        time.sleep(0.8)
        try:
            if SERVER is not None:
                SERVER.server_close()
        finally:
            args = [a for a in sys.argv if a != "--no-open"] + ["--no-open"]
            os.execv(sys.executable, [sys.executable] + args)
    threading.Thread(target=go, daemon=True).start()


# ---------------------------------------------------------------- web server

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Always load the newest version of your files when you refresh.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _host_ok(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        return host in ALLOWED_HOSTS

    def _send_json(self, status, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json_request_ok(self):
        # Only the app itself can ask for changes: same computer, sent as JSON.
        return self._host_ok() and (self.headers.get("Content-Type") or "").startswith("application/json")

    def do_GET(self):
        if not self._host_ok():
            return self._send_json(403, {"error": "Open the app at http://localhost"})
        path = self.path.split("?")[0]
        if path == "/api/data":
            try:
                return self._send_json(200, read_data())
            except (OSError, ValueError) as e:
                return self._send_json(500, {"error": "Could not read the data file: " + str(e)})
        if path == "/api/version":
            return self._send_json(200, local_version())
        if path == "/api/update/check":
            try:
                return self._send_json(200, check_for_update())
            except RuntimeError as e:
                print("  Update check didn't work: " + str(e), flush=True)
                return self._send_json(502, {"error": str(e)})
        return super().do_GET()

    def do_PUT(self):
        if self.path.split("?")[0] != "/api/data" or not self._host_ok():
            return self._send_json(404, {"error": "Not found"})
        if not self._json_request_ok():
            return self._send_json(415, {"error": "Expected JSON"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._send_json(413, {"error": "Data is empty or too big"})
        try:
            obj = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(obj, dict):
                raise ValueError("Expected an object")
            write_data(obj)
        except (OSError, ValueError) as e:
            return self._send_json(400, {"error": "Could not save: " + str(e)})
        return self._send_json(200, {"ok": True})

    def do_POST(self):
        if self.path.split("?")[0] != "/api/update/apply" or not self._host_ok():
            return self._send_json(404, {"error": "Not found"})
        if not self._json_request_ok():
            return self._send_json(415, {"error": "Expected JSON"})
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(min(length, 10000))
        try:
            result = apply_update()
        except RuntimeError as e:
            print("  Update didn't work: " + str(e), flush=True)
            return self._send_json(502, {"error": str(e)})
        except OSError as e:
            return self._send_json(500, {"error": "The update couldn't be saved: " + str(e)})
        self._send_json(200, result)
        if result.get("updated"):
            print("  Updated to version %s. Restarting…" % result.get("current"))
            restart_soon()

    def log_request(self, code="-", size="-"):
        # Keep the Terminal quiet except for problems.
        try:
            if int(code) >= 400:
                sys.stderr.write("  ! %s -> %s\n" % (self.requestline, int(code)))
        except (TypeError, ValueError):
            pass

    def log_error(self, fmt, *args):
        pass


def find_free_port(start):
    for port in range(start, start + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            # Allow reusing a port the app just let go of (when you restart quickly).
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise SystemExit("Could not find a free port. Close other servers and try again.")


def main():
    global SERVER
    port = find_free_port(int(os.environ.get("PORT", "8000")))
    handler = functools.partial(Handler, directory=PUBLIC_DIR)
    SERVER = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = "http://localhost:%d" % port
    print("")
    print("  Heartzig dashboard is running (version %s)." % local_version().get("version"))
    print("  Open this in Safari:  " + url)
    print("  Your data is saved in: " + DATA_FILE)
    print("  To stop it, press Control + C")
    print("")
    if sys.platform == "darwin" and "--no-open" not in sys.argv:
        try:
            subprocess.Popen(["open", "-a", "Safari", url])
        except OSError:
            pass
    try:
        SERVER.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped. See you next time.\n")
    finally:
        SERVER.server_close()


if __name__ == "__main__":
    main()
