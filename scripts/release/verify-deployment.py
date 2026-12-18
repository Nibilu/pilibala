#!/usr/bin/env python3
"""Post-deployment verification for Pilibala production (runs ON the server).

Checks (all read-only except one authenticated sign-in):
  1. services active: pilibala, caddy, postgresql
  2. journal: no fatal/error-level lines since the service (re)start
  3. /api/health 200 and commit == expected
  4. served UI asset exists on disk (index.html <-> server/ui-dist/assets)
  5. runtime serverVersion == release tag (if --tag given), via the built
     server/dist/version.js module — NOT /api/openapi.json (hardcoded "1.0.0")
  6. external https URL reaches the app (200)
  7. real business probe: cookie-only sign-in -> /api/companies -> first
     company's issues list

Auth pitfalls encoded (2026-12-18 v0.1.5 deploy):
  - NEVER send `Authorization: Bearer` alongside the session cookie: better-auth
    takes the bearer branch, fails, and does NOT fall back to the cookie -> 401.
  - The `__Secure-...session_token` cookie is not sent over plain HTTP by
    python's cookiejar -> always verify over HTTPS.

Secrets (admin password, session token) are never printed.

Usage:
  verify-deployment.py --commit <sha> [--tag vX.Y.Z]
                       [--base https://pilibala.in] [--skip-auth]
Exit 0 = all checks passed; 1 = at least one FAILED.
"""
import argparse
import http.cookiejar
import json
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

REPO = "/home/ubuntu/paperclip"
CREDS = "/home/ubuntu/pilibala-admin-credentials.txt"
results: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: str = "") -> bool:
    mark = "PASS" if ok else "FAIL"
    line = f"[{mark}] {label}" + (f" — {detail}" if detail else "")
    print(line)
    results.append((ok, label))
    return ok


def run(cmd: list[str], timeout: int = 60) -> tuple[int, str]:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout + r.stderr).strip()
    except subprocess.TimeoutExpired:
        return 1, "TIMEOUT"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--commit", required=True)
    ap.add_argument("--tag", default="")
    ap.add_argument("--base", default="https://pilibala.in")
    ap.add_argument("--skip-auth", action="store_true")
    args = ap.parse_args()

    # 1) services ---------------------------------------------------------------
    rc, out = run(["systemctl", "is-active", "pilibala", "caddy", "postgresql"])
    states = out.split()
    check(all(s == "active" for s in states), "services active", " ".join(states))

    # 2) journal errors since the last (re)start --------------------------------
    _, since = run(["systemctl", "show", "pilibala", "-p", "ExecMainStartTimestamp",
                    "--value"])
    since = since.strip() or "-10 min"
    _, errs = run(["journalctl", "-u", "pilibala", "--since", since, "--no-pager"])
    bad = [l for l in errs.splitlines()
           if '"level":50' in l or '"level":60' in l or "FATAL" in l]
    check(not bad, "journal clean since restart", f"{len(bad)} error lines"
          + (f": {bad[0][:160]}" if bad else ""))

    # 3) local health + commit --------------------------------------------------
    rc, out = run(["curl", "-s", "--max-time", "10", "http://127.0.0.1:3100/api/health"])
    try:
        health = json.loads(out)
        commit_ok = health.get("commit") == args.commit
        check(health.get("status") == "ok" and commit_ok,
              "/api/health ok + commit match", f"commit={health.get('commit', '?')[:9]}")
    except Exception as e:  # noqa: BLE001
        check(False, "/api/health ok + commit match", f"parse error {e}")

    # 4) served UI asset exists on disk -----------------------------------------
    _, idx = run(["curl", "-s", "--max-time", "10", "http://127.0.0.1:3100/"])
    asset = ""
    for tok in idx.split('"'):
        if tok.startswith("/assets/index-") and tok.endswith(".js"):
            asset = tok
            break
    asset_ok = False
    if asset:
        asset_ok = pathlib.Path(REPO, "server/ui-dist", asset.lstrip("/")).is_file()
    check(bool(asset and asset_ok), "served UI asset exists on disk", asset or "none found")

    # 5) runtime version ---------------------------------------------------------
    if args.tag:
        expected = args.tag.lstrip("v")
        code = (f"import('./dist/version.js')"
                f".then(m=>console.log(m.serverVersion)).catch(e=>console.log('ERR',e.message))")
        # run inside server/ so package resolution matches the app
        rc, ver = run(["bash", "-lc",
                       f"cd {REPO}/server && node --input-type=module -e \"{code}\""])
        ver = ver.strip().splitlines()[-1] if ver.strip() else "?"
        check(ver == expected, "runtime serverVersion", f"got '{ver}', want '{expected}'")

    # 6) external reachability ---------------------------------------------------
    rc, out = run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}",
                   "--max-time", "20", f"{args.base}/api/health"])
    check(rc == 0 and out == "200", "external https reachability", f"{args.base} -> {out}")

    if args.skip_auth:
        ok = all(r for r, _ in results)
        print("RESULT:", "PASS" if ok else "FAIL", f"({sum(r for r, _ in results)}/{len(results)} checks)")
        return 0 if ok else 1

    # 7) real business probe (cookie-only auth over https) -----------------------
    email = password = None
    for line in pathlib.Path(CREDS).read_text().splitlines():
        s = line.strip().lower()
        if s.startswith("email:"):
            email = line.split(":", 1)[1].strip()
        elif s.startswith("password:"):
            password = line.split(":", 1)[1].strip()
    if not (email and password):
        check(False, "business probe", "admin credentials file unreadable")
    else:
        jar = http.cookiejar.CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

        def call(method: str, path: str, body=None):
            data = json.dumps(body).encode() if body is not None else None
            req = urllib.request.Request(args.base + path, data=data, method=method)
            req.add_header("Content-Type", "application/json")
            req.add_header("Origin", args.base)
            try:
                with opener.open(req, timeout=30) as r:
                    return r.status, r.read().decode(errors="replace")
            except urllib.error.HTTPError as e:
                return e.code, e.read().decode(errors="replace")
            except Exception as e:  # noqa: BLE001
                return 0, f"EXC {type(e).__name__}: {e}"

        st, raw = call("POST", "/api/auth/sign-in/email",
                       {"email": email, "password": password})
        check(st == 200, "sign-in (real business probe)", f"status {st}")
        st, raw = call("GET", "/api/companies")
        companies = []
        if st == 200:
            d = json.loads(raw)
            companies = d if isinstance(d, list) else (d.get("items") or d.get("companies") or [])
        check(st == 200 and bool(companies), "GET /api/companies",
              f"status {st}, {len(companies)} companies")
        if companies:
            cid = companies[0].get("id")
            st, raw = call("GET", f"/api/companies/{cid}/issues?limit=3")
            n = -1
            if st == 200:
                d = json.loads(raw)
                items = d if isinstance(d, list) else (d.get("items") or d.get("issues") or [])
                n = len(items)
            check(st == 200 and n >= 0, "GET company issues", f"status {st}, {n} issues")

    ok = all(r for r, _ in results)
    print("RESULT:", "PASS" if ok else "FAIL", f"({sum(r for r, _ in results)}/{len(results)} checks)")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
