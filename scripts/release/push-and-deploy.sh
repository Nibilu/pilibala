#!/usr/bin/env bash
# Pilibala release pipeline — LOCAL orchestrator (pair with deploy-server.sh).
#
# Modes:
#   --dry-run                  read-only preflight, local + server (no changes)
#   --push-only [--tag vX]     push clip_fork (+ tag), then read-only preflights
#   --verify-only [--tag vX --sha <sha>]   re-run post-deploy verification only
#   --poll-only [--skip-restart]           re-attach to a running server phase A
#   (default) [--tag vX] [--skip-restart]  push → phase A → phase B → verify
#
# Flags:
#   --sha <sha>        deploy this commit (default: HEAD after push)
#   --force-tag        move an existing remote tag (last resort; never default)
#   --allow-dirty      proceed despite uncommitted non-noise changes (discourage)
#   --phase-a-timeout  seconds to wait for the server build (default 420)
#
# Agent usage note: a full release can outlive a single tool call. Run the
# default mode; if the build is still running when the call ends, re-enter with
# --poll-only (state lives in /home/ubuntu/deploy-release.log on the server).
#
# Pitfalls encoded (2026-12-18 v0.1.5 deploy): forced-refspec fetch (rewritten
# history), branch switch off rollback branches, skip-worktree clear/apply,
# temp swap, rust 1.97.1 pin, cookie-only auth checks (never mix Bearer),
# no `rm` inside ssh one-liners (approval gates), python-subprocess-friendly
# per-call timeouts.
set -uo pipefail

SERVER="${PILIBALA_DEPLOY_SERVER:-ubuntu@43.130.241.73}"
BRANCH="${PILIBALA_DEPLOY_BRANCH:-clip_fork}"
REMOTE="${PILIBALA_DEPLOY_REMOTE:-origin}"
S_LOG="/home/ubuntu/deploy-release.log"
S_SCRIPT="/home/ubuntu/deploy-release.sh"

MODE="full"; TAG=""; SHA=""; SKIP_RESTART=0; FORCE_TAG=0; ALLOW_DIRTY=0; A_TIMEOUT=420
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) MODE="dry" ; shift ;;
    --push-only) MODE="push" ; shift ;;
    --verify-only) MODE="verify" ; shift ;;
    --poll-only) MODE="poll" ; shift ;;
    --tag) TAG="${2:-}" ; shift 2 ;;
    --sha) SHA="${2:-}" ; shift 2 ;;
    --skip-restart) SKIP_RESTART=1 ; shift ;;
    --force-tag) FORCE_TAG=1 ; shift ;;
    --allow-dirty) ALLOW_DIRTY=1 ; shift ;;
    --phase-a-timeout) A_TIMEOUT="${2:-420}" ; shift 2 ;;
    *) echo "unknown arg: $1" >&2 ; exit 2 ;;
  esac
done

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "FATAL: not in a git repo" >&2 ; exit 2 ; }
cd "$ROOT"
SSH_OPTS=(-o ConnectTimeout=15 -o BatchMode=yes)
s() { ssh -n "${SSH_OPTS[@]}" "$SERVER" "$@" ; }
say() { echo "[release $(date +%H:%M:%S)] $*"; }
die() { say "FATAL: $*" >&2 ; exit 1 ; }

# ---------- local preflight ---------------------------------------------------
cur_branch="$(git branch --show-current)"
[ "$cur_branch" = "$BRANCH" ] || say "WARN: local branch is '$cur_branch', not '$BRANCH'"
say "local HEAD $(git rev-parse --short=7 HEAD) ($(git log --oneline -1 | cut -c1-90))"
dirty="$(git status --porcelain | grep -vE 'node_modules|\.claude/settings\.local\.json' || true)"
if [ -n "$dirty" ]; then
  if [ "$ALLOW_DIRTY" = "1" ]; then
    say "WARN: uncommitted non-noise changes (--allow-dirty):"; echo "$dirty" | sed 's/^/    /'
  else
    die "uncommitted non-noise changes — commit or stash first (or --allow-dirty): $(echo "$dirty" | head -3 | tr '\n' ' ')"
  fi
fi
unpushed="$(git rev-list --count "$REMOTE/$BRANCH..$BRANCH" 2>/dev/null || echo '?')"
say "unpushed commits on $BRANCH: $unpushed"

if [ "$MODE" = "verify" ]; then
  [ -n "$SHA" ] || SHA="$(git rev-parse HEAD)"
  say "verify-only against $SERVER"
  scp -q "${SSH_OPTS[@]}" scripts/release/verify-deployment.py "$SERVER:/home/ubuntu/verify-deployment.py" || die "scp failed"
  s "python3 /home/ubuntu/verify-deployment.py --commit $SHA ${TAG:+--tag $TAG}" || die "verification FAILED"
  say "verification PASSED"
  exit 0
fi

# ---------- server read-only preflight ----------------------------------------
say "server preflight:"
s 'node --version; pnpm --version; free -m | awk "NR==2{print \"mem_avail_MB\", \$7}"; df -h /home | tail -1; systemctl is-active pilibala; git -C /home/ubuntu/paperclip branch --show-current; git -C /home/ubuntu/paperclip rev-parse --short HEAD; echo "dirty_files $(git -C /home/ubuntu/paperclip status --porcelain | wc -l)"' \
  || die "server unreachable"

[ "$MODE" = "dry" ] && { say "dry-run complete (no changes made)"; exit 0 ; }

# ---------- push --------------------------------------------------------------
if [ "$MODE" != "poll" ]; then
  say "pushing $BRANCH to $REMOTE ..."
  git push "$REMOTE" "$BRANCH" || die "push failed"
  if [ -n "$TAG" ]; then
    git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || die "tag $TAG does not exist locally — create it (annotated, with release notes) first"
    tag_target="$(git rev-parse "${TAG}^{commit}")"
    head_target="$(git rev-parse HEAD)"
    [ "$SHA" = "" ] && SHA="$head_target"
    [ "$tag_target" = "$SHA" ] || die "tag $TAG points at ${tag_target:0:9}, not $SHA — move the tag first"
    remote_tag="$(git ls-remote "$REMOTE" "refs/tags/$TAG" | cut -f1)"
    if [ -n "$remote_tag" ]; then
      # annotated tags: compare the peeled commit, not the tag object
      remote_peel="$(git ls-remote "$REMOTE" "refs/tags/$TAG^{}" | cut -f1)"
      if [ "$remote_peel" != "$SHA" ]; then
        [ "$FORCE_TAG" = "1" ] || die "remote tag $TAG already exists at a different commit — use --force-tag only if nothing consumed it"
        git push -f "$REMOTE" "refs/tags/$TAG" || die "tag force-push failed"
      else
        git push "$REMOTE" "refs/tags/$TAG" || die "tag push failed"
      fi
    else
      git push "$REMOTE" "refs/tags/$TAG" || die "tag push failed"
    fi
    say "tag $TAG pushed"
  fi
  [ -n "$SHA" ] || SHA="$(git rev-parse HEAD)"
  say "pushed; deploying $SHA${TAG:+ (tag $TAG)}"
fi
[ -n "$SHA" ] || die "no sha resolved — pass --sha or run a push first"

# ---------- launch phase A on the server --------------------------------------
if [ "$MODE" = "full" ] || [ "$MODE" = "push" ]; then
  [ "$MODE" = "full" ] || { say "push-only complete (deploy not requested)"; exit 0 ; }
  scp -q "${SSH_OPTS[@]}" scripts/release/deploy-server.sh "$SERVER:$S_SCRIPT" || die "scp failed"
  say "launching phase A detached (log: $S_LOG)"
  s "echo \"[release $(date +%F\ %H:%M:%S)] ==== RUN sha=$SHA tag=${TAG:-none} ====\" >> $S_LOG; \
     setsid bash $S_SCRIPT --sha $SHA ${TAG:+--tag $TAG} --phase A </dev/null >/dev/null 2>&1 & echo launched"
fi

# ---------- poll phase A ------------------------------------------------------
say "polling phase A (timeout ${A_TIMEOUT}s) ..."
deadline=$(( $(date +%s) + A_TIMEOUT ))
while :; do
  sleep 15
  tail_out="$(s "tail -n 4 $S_LOG 2>/dev/null" || true)"
  case "$tail_out" in
    *"PHASE A OK"*) say "phase A OK"; break ;;
    *"FATAL"*) echo "$tail_out" >&2 ; die "phase A failed — inspect: ssh $SERVER tail -40 $S_LOG" ;;
  esac
  [ "$(date +%s)" -ge "$deadline" ] && {
    say "still building after ${A_TIMEOUT}s — re-enter with: $0 --poll-only ${TAG:+--tag $TAG} --sha $SHA"
    exit 3
  }
done

# ---------- phase B -----------------------------------------------------------
if [ "$SKIP_RESTART" = "1" ]; then
  say "phase A done; restart skipped (--skip-restart). Restart later with:"
  say "  ssh $SERVER 'bash $S_SCRIPT --sha $SHA --phase B'"
else
  say "restarting service (phase B) ..."
  s "bash $S_SCRIPT --sha $SHA --phase B" || die "phase B failed — inspect: ssh $SERVER tail -40 $S_LOG"
  say "phase B OK"
fi

# ---------- verify ------------------------------------------------------------
scp -q "${SSH_OPTS[@]}" scripts/release/verify-deployment.py "$SERVER:/home/ubuntu/verify-deployment.py" || die "scp failed"
s "python3 /home/ubuntu/verify-deployment.py --commit $SHA ${TAG:+--tag $TAG}" || die "verification FAILED"
say "verification PASSED — release $SHA${TAG:+ ($TAG)} is live"
