#!/usr/bin/env bash
# Pilibala production deploy — SERVER side.
# Driven by scripts/release/push-and-deploy.sh (local orchestrator); can also be
# run by hand over ssh. NEVER restarts the service from inside phase A.
#
# Phases:
#   A  pre-deploy dump → temp swap → code jump (FORCED refspec: the fork history
#      was rewritten, plain fetch/pull is rejected) → low-memory build chain →
#      build-info verification → skip-worktree re-apply (keeps `git describe`
#      clean so the runtime version resolves to the plain release tag)
#   B  systemctl restart → smoke checks
#
# Usage:
#   deploy-server.sh --sha <sha> [--tag <vX.Y.Z>] --phase A
#   deploy-server.sh --sha <sha> --phase B
#
# Lessons baked in (2026-12-18 v0.1.5 deploy):
#   - server tree may sit on a diverged rollback branch → switch clip_fork first
#   - `git fetch origin clip_fork` is REJECTED (non-fast-forward) → '+' refspec
#   - clear skip-worktree markers BEFORE reset or the jump keeps stale files
#   - build regenerates tracked catalogs + cargo .rustc_info.json → re-apply
#     markers after the build (node_modules shims are no longer tracked)
#   - 8 GB temp swap BEFORE the build; the box has 7.6 GB RAM / 1.9 GB swap
#   - runner pins rust 1.97.1 via rust-toolchain.toml → pre-install it
set -uo pipefail

REPO="${PILIBALA_REPO:-/home/ubuntu/paperclip}"
LOG="${PILIBALA_DEPLOY_LOG:-/home/ubuntu/deploy-release.log}"
BRANCH="${PILIBALA_DEPLOY_BRANCH:-clip_fork}"
SHA="" ; TAG="" ; PHASE="A"
while [ $# -gt 0 ]; do
  case "$1" in
    --sha) SHA="${2:-}" ; shift 2 ;;
    --tag) TAG="${2:-}" ; shift 2 ;;
    --phase) PHASE="${2:-A}" ; shift 2 ;;
    *) echo "unknown arg: $1" >&2 ; exit 2 ;;
  esac
done
[ -n "$SHA" ] || { echo "FATAL: --sha required" >&2 ; exit 2 ; }
case "$PHASE" in A|B) ;; *) echo "FATAL: --phase must be A or B" >&2 ; exit 2 ;; esac

exec >> "$LOG" 2>&1
T="[deploy-release $(date +%H:%M:%S)]"
step() { echo "$T $*"; }

if [ "$PHASE" = "A" ]; then
  step "==== PHASE A START sha=$SHA tag=${TAG:-none} ===="
  cd "$REPO" || { step "FATAL: cd $REPO failed"; exit 1; }

  # -- preflight -------------------------------------------------------------
  step "node $(node --version 2>&1) pnpm $(pnpm --version 2>&1) branch $(git branch --show-current) head $(git rev-parse --short HEAD)"
  step "disk: $(df -h /home | tail -1 | awk '{print $4" free"}')  mem: $(free -m | awk 'NR==2{print $7" MB avail"}')"
  systemctl is-active pilibala >/dev/null || { step "FATAL: pilibala service not active"; exit 1; }

  # -- pre-deploy DB dump (independent of tree state; always first) -----------
  DUMP="/home/ubuntu/pilibala-data/instances/default/data/backups/pilibala-pre-${TAG:-deploy}-$(date +%Y%m%d-%H%M%S).sql.gz"
  step "DB dump -> $DUMP"
  sudo -n -u postgres pg_dump pilibala | gzip -c > "$DUMP" || { step "FATAL: pg_dump failed"; exit 1; }
  ls -la "$DUMP" >/dev/null || { step "FATAL: dump file missing"; exit 1; }

  # -- temporary 8G swap (tsc OOM guard) --------------------------------------
  if ! swapon --show 2>/dev/null | grep -q swapfile-tsc; then
    step "adding 8G temp swap"
    sudo -n fallocate -l 8G /swapfile-tsc && sudo -n chmod 600 /swapfile-tsc \
      && sudo -n mkswap /swapfile-tsc && sudo -n swapon /swapfile-tsc \
      || step "WARN: swap add failed (continuing with low-memory flags only)"
  fi

  # -- pin the rollback point at the CURRENT (pre-deploy) prod revision -------
  OLD=$(git rev-parse HEAD)
  git tag -f "rollback/pre-${TAG:-deploy}" "$OLD" || step "WARN: rollback tag failed"
  step "old HEAD $OLD (rollback tag rollback/pre-${TAG:-deploy})"

  # -- clear skip-worktree markers from the previous deploy -------------------
  #    (a past deploy marks build-regenerated tracked files; if not cleared,
  #     the reset below silently keeps stale content)
  git ls-files -v | awk '$1=="S"{print $2}' | xargs -r git update-index --no-skip-worktree

  # -- fetch target with FORCED refspecs (history was rewritten upstream) -----
  REFSPEC="+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  if [ -n "$TAG" ]; then
    git fetch origin "$REFSPEC" "+refs/tags/$TAG:refs/tags/$TAG" \
      || { step "FATAL: fetch failed"; exit 1; }
  else
    git fetch origin "$REFSPEC" || { step "FATAL: fetch failed"; exit 1; }
  fi
  git switch "$BRANCH" 2>/dev/null || git switch -c "$BRANCH" "origin/$BRANCH"
  git reset --hard "$SHA" || { step "FATAL: reset failed"; exit 1; }
  step "now at $(git rev-parse HEAD); dirty files: $(git status --porcelain | wc -l)"
  [ "$(git status --porcelain | wc -l)" -eq 0 ] || { step "FATAL: tree dirty after reset"; exit 1; }

  # -- rust toolchain for the runner's cargo build ----------------------------
  export PATH="$HOME/.cargo/bin:/usr/local/bin:/usr/bin:/bin"
  if command -v rustup >/dev/null 2>&1; then
    rustup toolchain list | grep -q '^1\.97\.1' \
      || rustup toolchain install 1.97.1 --profile minimal --component rustfmt \
      || step "WARN: rustup 1.97.1 install failed"
  fi

  # -- deps + build (LOW-MEMORY MODE REQUIRED) --------------------------------
  export PILIBALA_TSC_EMIT_ONLY=1 PILIBALA_TYPECHECK_LOW_MEMORY=1
  pnpm install --frozen-lockfile          || { step "FATAL: pnpm install"; exit 1; }
  step "install done"
  pnpm run preflight:workspace-links      || { step "FATAL: preflight:workspace-links"; exit 1; }
  step "preflight done"
  pnpm -r --workspace-concurrency=1 build || { step "FATAL: workspace build"; exit 1; }
  step "workspace build done"
  pnpm --filter @pilibalaai/server build:runtime || { step "FATAL: build:runtime"; exit 1; }
  step "build:runtime done"
  pnpm --filter @pilibalaai/ui build --outDir ../server/ui-dist --emptyOutDir || { step "FATAL: ui build"; exit 1; }
  step "ui build done"

  # -- pre-restart verification ----------------------------------------------
  [ -f server/dist-runtime/index.mjs ] || { step "FATAL: dist-runtime/index.mjs MISSING"; exit 1; }
  BI=$(cat server/dist/build-info.json 2>/dev/null || echo '{}')
  step "build-info: $BI"
  echo "$BI" | grep -q "$SHA" || { step "FATAL: build-info commit mismatch"; exit 1; }

  # -- keep `git describe` clean → runtime version == release tag -------------
  #    the build regenerates tracked catalogs + cargo .rustc_info.json; mark
  #    them skip-worktree instead of restoring (restoring would ship stale data)
  git ls-files -m -z | xargs -0 -r git update-index --skip-worktree
  DESC="$(git describe --tags --match 'v*' --long --dirty 2>/dev/null || echo n/a)"
  step "describe: $DESC"
  if [ -n "$TAG" ]; then
    case "$DESC" in
      "${TAG}-0-g"*dirty) step "FATAL: tree dirty after build ($DESC)"; exit 1 ;;
      "${TAG}-0-g"*)      step "version OK: describe is clean at tag" ;;
      *)                  step "FATAL: describe '$DESC' not at tag $TAG"; exit 1 ;;
    esac
  fi
  step "==== PHASE A OK — awaiting phase B (restart) ===="
  exit 0
fi

# ---- PHASE B: restart + smoke ------------------------------------------------
step "==== PHASE B START sha=$SHA ===="
sudo -n systemctl restart pilibala.service || { step "FATAL: restart failed"; exit 1; }
for i in $(seq 1 24); do
  sleep 5
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:3100/api/health || true)
  [ "$CODE" = "200" ] && break
done
step "health http_code=$CODE after restart"
[ "$CODE" = "200" ] || { step "FATAL: /api/health not 200"; exit 1; }
HC=$(curl -s http://127.0.0.1:3100/api/health | grep -o "\"commit\":\"[a-f0-9]*\"" | head -1)
step "health $HC"
echo "$HC" | grep -q "$SHA" || { step "FATAL: health commit mismatch"; exit 1; }
systemctl show pilibala -p ExecMainStartTimestamp -p NRestarts | tr '\n' ' ' >> "$LOG"; echo >> "$LOG"
step "==== PHASE B OK ===="
