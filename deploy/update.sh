#!/usr/bin/env bash
# Azuriranje servera na najnoviju verziju koda s GitHuba.
#
# Upotreba (kao root):
#   ~/update.sh                      # backend + frontend s trenutne grane
#   ~/update.sh --backend            # samo backend
#   ~/update.sh --frontend           # samo frontend
#   ~/update.sh --branch main        # prebaci na granu main pa azuriraj
#   ~/update.sh --pipeline           # uz to i Python ovisnosti pipelinea
#
# Ako novi backend ne krene, automatski se vraca prethodna verzija.

set -euo pipefail

REPO="$HOME/Diplomski-projekt"
BACKEND_DIR="/opt/datacheck-backend"
FRONTEND_DIR="/var/www/datacheck"
SERVICE="datacheck-backend"
HEALTH_URL="http://127.0.0.1:5201/api/package"

DO_BACKEND=0; DO_FRONTEND=0; DO_PIPELINE=0; BRANCH=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --backend)  DO_BACKEND=1 ;;
    --frontend) DO_FRONTEND=1 ;;
    --pipeline) DO_PIPELINE=1 ;;
    --branch)   BRANCH="${2:?--branch treba ime grane}"; shift ;;
    -h|--help)  sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Nepoznata opcija: $1 (vidi --help)"; exit 1 ;;
  esac
  shift
done
if [[ $DO_BACKEND -eq 0 && $DO_FRONTEND -eq 0 ]]; then DO_BACKEND=1; DO_FRONTEND=1; fi

START=$(date +%s)
log()  { echo -e "\e[1;34m[$(date +%H:%M:%S)]\e[0m $*"; }
ok()   { echo -e "\e[1;32m[$(date +%H:%M:%S)] OK\e[0m $*"; }
fail() { echo -e "\e[1;31m[$(date +%H:%M:%S)] GRESKA\e[0m $*"; exit 1; }

[[ $EUID -eq 0 ]] || fail "pokreni kao root (sudo ~/update.sh)"
[[ -d "$REPO/.git" ]] || fail "repo ne postoji u $REPO"

# ---------- 1. kod ----------
cd "$REPO"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  git status --short --untracked-files=no
  fail "u repou na serveru postoje lokalne izmjene - spremi ih (git stash) ili odbaci (git checkout -- .) pa ponovi"
fi
log "Dohvacam promjene s GitHuba..."
git fetch --prune
if [[ -n "$BRANCH" ]]; then
  git checkout "$BRANCH"
fi
OLD_COMMIT=$(git rev-parse --short HEAD)
git pull --ff-only
NEW_COMMIT=$(git rev-parse --short HEAD)
ok "grana $(git branch --show-current): $OLD_COMMIT -> $NEW_COMMIT"
git log --oneline "$OLD_COMMIT..$NEW_COMMIT" | head -15 || true

# ---------- 2. backend ----------
if [[ $DO_BACKEND -eq 1 ]]; then
  log "Backend: dotnet publish..."
  rm -rf "$BACKEND_DIR.new"
  dotnet publish "$REPO/backend" -c Release -o "$BACKEND_DIR.new" --nologo -v quiet \
    || fail "build backenda nije uspio - stara verzija i dalje radi"

  log "Backend: zamjena verzije i restart..."
  systemctl stop "$SERVICE"
  rm -rf "$BACKEND_DIR.old"
  [[ -d "$BACKEND_DIR" ]] && mv "$BACKEND_DIR" "$BACKEND_DIR.old"
  mv "$BACKEND_DIR.new" "$BACKEND_DIR"
  systemctl start "$SERVICE"

  healthy=0
  for i in $(seq 1 20); do
    if curl -fsS -o /dev/null --max-time 5 "$HEALTH_URL"; then healthy=1; break; fi
    sleep 2
  done
  if [[ $healthy -eq 1 ]]; then
    ok "backend radi ($HEALTH_URL)"
  else
    journalctl -u "$SERVICE" -n 25 --no-pager || true
    if [[ -d "$BACKEND_DIR.old" ]]; then
      log "Novi backend ne odgovara - vracam prethodnu verziju..."
      systemctl stop "$SERVICE"
      rm -rf "$BACKEND_DIR.failed"; mv "$BACKEND_DIR" "$BACKEND_DIR.failed"
      mv "$BACKEND_DIR.old" "$BACKEND_DIR"
      systemctl start "$SERVICE"
      fail "novi backend nije krenuo; vracena prethodna verzija (neuspjela je u $BACKEND_DIR.failed)"
    fi
    fail "backend ne odgovara, a prethodne verzije nema"
  fi
fi

# ---------- 3. frontend ----------
if [[ $DO_FRONTEND -eq 1 ]]; then
  log "Frontend: npm ci + build (traje nekoliko minuta)..."
  cd "$REPO/frontend"
  export NODE_OPTIONS="--max-old-space-size=1536"
  npm ci --no-audit --no-fund --loglevel=error || fail "npm ci nije uspio - stara verzija frontenda i dalje radi"
  npm run build || fail "build frontenda nije uspio - stara verzija i dalje radi"

  OUT="dist/frontend/browser"
  [[ -f "$OUT/index.html" ]] || OUT="dist/frontend"
  [[ -f "$OUT/index.html" ]] || fail "ne nalazim index.html u dist/ - provjeri 'ls dist/frontend'"

  log "Frontend: zamjena datoteka..."
  rm -rf "$FRONTEND_DIR.new" "$FRONTEND_DIR.old"
  cp -r "$OUT" "$FRONTEND_DIR.new"
  [[ -d "$FRONTEND_DIR" ]] && mv "$FRONTEND_DIR" "$FRONTEND_DIR.old"
  mv "$FRONTEND_DIR.new" "$FRONTEND_DIR"
  nginx -t -q && systemctl reload nginx
  rm -rf "$FRONTEND_DIR.old"
  ok "frontend azuriran ($FRONTEND_DIR)"
fi

# ---------- 4. pipeline (opcionalno) ----------
if [[ $DO_PIPELINE -eq 1 ]]; then
  if [[ -f "$REPO/pipeline/requirements.txt" ]]; then
    log "Pipeline: Python ovisnosti..."
    [[ -d "$REPO/.venv" ]] || python3 -m venv "$REPO/.venv"
    "$REPO/.venv/bin/pip" install -q -r "$REPO/pipeline/requirements.txt"
    ok "pipeline ovisnosti instalirane"
  else
    log "Pipeline: na ovoj grani nema pipeline/requirements.txt, preskacem"
  fi
fi

ok "Gotovo za $(( $(date +%s) - START ))s - https://datacheck.space"
