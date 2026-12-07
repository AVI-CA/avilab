#!/usr/bin/env bash
# IndexNow submit helper for AviLab (GitHub Pages project site).
# Supports DRY_RUN=1 for local tests (no API calls).
set -euo pipefail

HOST="avi-ca.github.io"
SITE_BASE="https://avi-ca.github.io/avilab"
API_URL="${INDEXNOW_API_URL:-https://api.indexnow.org/indexnow}"
DRY_RUN="${DRY_RUN:-0}"
BEFORE_SHA="${BEFORE_SHA:-}"
AFTER_SHA="${AFTER_SHA:-}"
REPO_ROOT="${REPO_ROOT:-.}"

log() { printf '%s\n' "$*" >&2; }

die() { log "ERROR: $*"; exit 1; }

find_key_file() {
  local f name
  shopt -s nullglob
  for f in "$REPO_ROOT"/*.txt; do
    name=$(basename "$f")
    case "$name" in
      robots.txt|CNAME|*.example) continue ;;
    esac
    if [[ "$name" =~ ^[A-Za-z0-9-]{8,128}\.txt$ ]]; then
      # Prefer hex-looking IndexNow keys (exclude short non-key txt if any)
      if [[ "$name" =~ ^[A-Fa-f0-9]{8,128}\.txt$ ]]; then
        printf '%s\n' "$f"
        return 0
      fi
    fi
  done
  return 1
}

# Map a repo-relative HTML path to a canonical public URL.
# Prints nothing if the path is not an indexable page.
path_to_url() {
  local path="$1"
  path="${path#./}"

  case "$path" in
    404.html|uk/404.html) return 0 ;;
    google*.html) return 0 ;;
    */google*.html) return 0 ;;
  esac

  # Only HTML pages
  [[ "$path" == *.html ]] || return 0

  # Ignore anything under assets or other non-content dirs
  case "$path" in
    assets/*|.github/*) return 0 ;;
  esac

  case "$path" in
    index.html)
      printf '%s/\n' "$SITE_BASE"
      ;;
    uk/index.html)
      printf '%s/uk/\n' "$SITE_BASE"
      ;;
    */index.html)
      printf '%s/%s/\n' "$SITE_BASE" "${path%/index.html}"
      ;;
    *.html)
      # legal pages etc. at root or under uk/
      printf '%s/%s\n' "$SITE_BASE" "$path"
      ;;
  esac
}

is_indexable_html_path() {
  local path="$1" url
  url=$(path_to_url "$path")
  [[ -n "$url" ]]
}

collect_urls_from_diff() {
  local before="$1" after="$2"
  local status path old new url
  local -a urls=()

  if [[ -z "$before" || "$before" =~ ^0+$ ]]; then
    # First push / unknown parent: do not flood IndexNow with entire site.
    log "No usable before SHA; skipping IndexNow URL collection."
    return 0
  fi

  while IFS=$'\t' read -r status p1 p2; do
    [[ -n "${status:-}" ]] || continue
    case "$status" in
      A|M|C)
        url=$(path_to_url "$p1")
        [[ -n "$url" ]] && urls+=("$url")
        ;;
      D)
        url=$(path_to_url "$p1")
        [[ -n "$url" ]] && urls+=("$url")
        ;;
      R*)
        # old path p1, new path p2 — notify both if they map to different URLs
        url=$(path_to_url "$p1")
        [[ -n "$url" ]] && urls+=("$url")
        url=$(path_to_url "$p2")
        [[ -n "$url" ]] && urls+=("$url")
        ;;
    esac
  done < <(git -C "$REPO_ROOT" diff --name-status "$before" "$after")

  # Deduplicate while preserving order (bash 3.2-safe)
  local -a unique=()
  local u x dup
  for u in "${urls[@]+"${urls[@]}"}"; do
    [[ -n "$u" ]] || continue
    dup=0
    for x in "${unique[@]+"${unique[@]}"}"; do
      if [[ "$x" == "$u" ]]; then dup=1; break; fi
    done
    if [[ "$dup" -eq 0 ]]; then
      unique+=("$u")
    fi
  done

  printf '%s\n' "${unique[@]+"${unique[@]}"}"
}

wait_for_pages_key() {
  local key_location="$1" expected_key="$2"
  local max_attempts="${PAGES_WAIT_ATTEMPTS:-12}"
  local sleep_secs="${PAGES_WAIT_SECONDS:-20}"
  local attempt body code

  log "Waiting for GitHub Pages key file (up to $((max_attempts * sleep_secs))s)..."
  for ((attempt=1; attempt<=max_attempts; attempt++)); do
    code=$(curl -sS -o /tmp/indexnow_key_body.txt -w '%{http_code}' -L --max-time 30 "$key_location" || true)
    if [[ "$code" == "200" ]]; then
      body=$(tr -d '\r\n' </tmp/indexnow_key_body.txt)
      if [[ "$body" == "$expected_key" ]]; then
        log "GitHub Pages key file is live (attempt $attempt)."
        rm -f /tmp/indexnow_key_body.txt
        return 0
      fi
      log "Key file HTTP 200 but content mismatch (attempt $attempt)."
    else
      log "Key file not ready yet (HTTP ${code:-000}, attempt $attempt/$max_attempts)."
    fi
    if (( attempt < max_attempts )); then
      sleep "$sleep_secs"
    fi
  done
  rm -f /tmp/indexnow_key_body.txt
  return 1
}

# Wait until every URL in the submit list returns HTTP 200 on GitHub Pages.
# Bounded retries; fails closed (caller must not POST IndexNow on failure).
wait_for_pages_urls() {
  local max_attempts="${PAGES_URL_WAIT_ATTEMPTS:-${PAGES_WAIT_ATTEMPTS:-12}}"
  local sleep_secs="${PAGES_URL_WAIT_SECONDS:-${PAGES_WAIT_SECONDS:-20}}"
  local -a urls=("$@")
  local attempt code u
  local -a still=()
  local -a pending=()

  if [[ ${#urls[@]} -eq 0 ]]; then
    return 0
  fi

  log "Waiting for ${#urls[@]} changed URL(s) on GitHub Pages (up to $((max_attempts * sleep_secs))s)..."
  still=("${urls[@]}")

  for ((attempt=1; attempt<=max_attempts; attempt++)); do
    pending=()
    for u in "${still[@]}"; do
      code=$(curl -sS -o /dev/null -w '%{http_code}' -L --max-time 30 "$u" || true)
      if [[ "$code" != "200" ]]; then
        pending+=("$u")
        log "URL not ready (HTTP ${code:-000}): $u (attempt $attempt/$max_attempts)"
      fi
    done

    if [[ ${#pending[@]} -eq 0 ]]; then
      log "All changed URLs return HTTP 200 (attempt $attempt)."
      return 0
    fi

    still=("${pending[@]}")
    if (( attempt < max_attempts )); then
      sleep "$sleep_secs"
    fi
  done

  log "ERROR: These URLs were not published in time:"
  for u in "${still[@]}"; do
    log "  - $u"
  done
  return 1
}

build_payload() {
  local key="$1" key_location="$2"
  shift 2
  local -a urls=("$@")
  local json urls_json first=1 u
  urls_json="["
  for u in "${urls[@]}"; do
    if (( first )); then first=0; else urls_json+=","; fi
    # Escape JSON string specials (URLs should be clean HTTPS)
    u=${u//\\/\\\\}
    u=${u//\"/\\\"}
    urls_json+="\"$u\""
  done
  urls_json+="]"
  printf '{"host":"%s","key":"%s","keyLocation":"%s","urlList":%s}\n' \
    "$HOST" "$key" "$key_location" "$urls_json"
}

submit_indexnow() {
  local payload="$1"
  local max_attempts="${API_RETRY_ATTEMPTS:-4}"
  local sleep_secs="${API_RETRY_SECONDS:-15}"
  local attempt code body

  if [[ "$DRY_RUN" == "1" ]]; then
    log "DRY_RUN=1 — skipping IndexNow API POST."
    # Show URL count and URLs only (payload contains key — do not print payload)
    return 0
  fi

  for ((attempt=1; attempt<=max_attempts; attempt++)); do
    body_file=$(mktemp)
    code=$(curl -sS -o "$body_file" -w '%{http_code}' \
      -X POST "$API_URL" \
      -H 'Content-Type: application/json; charset=utf-8' \
      --data-binary @"$payload" \
      --max-time 60 || true)

    case "$code" in
      200|202)
        log "IndexNow accepted (HTTP $code) on attempt $attempt."
        rm -f "$body_file"
        return 0
        ;;
      400|403|422)
        log "IndexNow rejected (HTTP $code). Response follows:"
        head -c 500 "$body_file" >&2 || true
        printf '\n' >&2
        rm -f "$body_file"
        return 1
        ;;
      429|500|502|503|504|"")
        log "IndexNow temporary failure (HTTP ${code:-curl-error}) on attempt $attempt/$max_attempts."
        rm -f "$body_file"
        if (( attempt < max_attempts )); then
          sleep "$sleep_secs"
          continue
        fi
        return 1
        ;;
      *)
        log "IndexNow unexpected HTTP $code."
        head -c 500 "$body_file" >&2 || true
        printf '\n' >&2
        rm -f "$body_file"
        return 1
        ;;
    esac
  done
  return 1
}

# --- self-test helpers (no network API) ---
run_self_tests() {
  local fail=0 url path expected count=0
  log "Running local IndexNow mapping tests..."

  while IFS='|' read -r path expected; do
    [[ -n "$path" ]] || continue
    count=$((count + 1))
    url=$(path_to_url "$path")
    if [[ "$url" != "$expected" ]]; then
      log "FAIL map $path -> '$url' (expected '$expected')"
      fail=1
    fi
  done <<EOF
index.html|$SITE_BASE/
uk/index.html|$SITE_BASE/uk/
car-wallet/index.html|$SITE_BASE/car-wallet/
uk/car-wallet/index.html|$SITE_BASE/uk/car-wallet/
sea-battle/index.html|$SITE_BASE/sea-battle/
uk/sea-battle/index.html|$SITE_BASE/uk/sea-battle/
supka/index.html|$SITE_BASE/supka/
uk/supka/index.html|$SITE_BASE/uk/supka/
tank-84/index.html|$SITE_BASE/tank-84/
uk/tank-84/index.html|$SITE_BASE/uk/tank-84/
tank-84/guide/index.html|$SITE_BASE/tank-84/guide/
uk/tank-84/guide/index.html|$SITE_BASE/uk/tank-84/guide/
ohsteps/index.html|$SITE_BASE/ohsteps/
uk/ohsteps/index.html|$SITE_BASE/uk/ohsteps/
privacy.html|$SITE_BASE/privacy.html
uk/privacy.html|$SITE_BASE/uk/privacy.html
terms.html|$SITE_BASE/terms.html
uk/terms.html|$SITE_BASE/uk/terms.html
EOF

  if [[ "$count" -ne 18 ]]; then
    log "FAIL expected 18 sitemap mappings, got $count"
    fail=1
  fi

  local key_name="" key_file=""
  if key_file=$(find_key_file 2>/dev/null); then
    key_name=$(basename "$key_file")
  fi
  for path in 404.html uk/404.html styles.css script.js assets/brand/og.jpg google6aa0f1d95cb11071.html $key_name; do
    [[ -n "$path" ]] || continue
    url=$(path_to_url "$path")
    if [[ -n "$url" ]]; then
      log "FAIL non-indexable $path mapped to $url"
      fail=1
    fi
  done

  # Dedup test (order-preserving, no associative arrays — macOS bash 3.2 safe)
  local -a raw=("$SITE_BASE/sea-battle/" "$SITE_BASE/sea-battle/" "$SITE_BASE/")
  local -a unique=()
  local u dup
  for u in "${raw[@]}"; do
    dup=0
    for x in "${unique[@]+"${unique[@]}"}"; do
      if [[ "$x" == "$u" ]]; then dup=1; break; fi
    done
    if [[ "$dup" -eq 0 ]]; then
      unique+=("$u")
    fi
  done
  if [[ ${#unique[@]} -ne 2 ]]; then
    log "FAIL dedup expected 2 got ${#unique[@]}"
    fail=1
  fi

  # Single HTML change simulation (nested + root)
  url=$(path_to_url "sea-battle/index.html")
  if [[ "$url" != "$SITE_BASE/sea-battle/" ]]; then
    log "FAIL single-page simulation"
    fail=1
  fi
  url=$(path_to_url "index.html")
  if [[ "$url" != "$SITE_BASE/" ]]; then
    log "FAIL root index.html mapping"
    fail=1
  fi
  url=$(path_to_url "styles.css")
  if [[ -n "$url" ]]; then
    log "FAIL css should not map"
    fail=1
  fi

  # Bounded URL publication gate: live page OK, missing page fails without infinite wait.
  local prev_url_attempts="${PAGES_URL_WAIT_ATTEMPTS-}"
  local prev_url_seconds="${PAGES_URL_WAIT_SECONDS-}"
  export PAGES_URL_WAIT_ATTEMPTS=2
  export PAGES_URL_WAIT_SECONDS=1
  if ! wait_for_pages_urls "$SITE_BASE/sea-battle/"; then
    log "FAIL gate should accept live sea-battle URL"
    fail=1
  fi
  if wait_for_pages_urls "$SITE_BASE/this-page-does-not-exist-indexnow-gate-test/"; then
    log "FAIL gate should reject unpublished URL"
    fail=1
  else
    log "Gate correctly rejected unpublished URL (API must not be called)."
  fi
  if [[ -n "$prev_url_attempts" ]]; then export PAGES_URL_WAIT_ATTEMPTS="$prev_url_attempts"; else unset PAGES_URL_WAIT_ATTEMPTS; fi
  if [[ -n "$prev_url_seconds" ]]; then export PAGES_URL_WAIT_SECONDS="$prev_url_seconds"; else unset PAGES_URL_WAIT_SECONDS; fi

  # Retry budget is finite (sanity)
  if [[ "${API_RETRY_ATTEMPTS:-4}" -gt 20 || "${PAGES_WAIT_ATTEMPTS:-12}" -gt 50 || "${PAGES_URL_WAIT_ATTEMPTS:-12}" -gt 50 ]]; then
    log "FAIL retry budgets look unbounded"
    fail=1
  fi

  if (( fail )); then
    die "Self-tests failed."
  fi
  log "Self-tests passed (18 URL mappings, exclusions, dedup, single-page vs CSS, Pages URL gate)."
}

main() {
  if [[ "${1:-}" == "--self-test" ]]; then
    run_self_tests
    exit 0
  fi

  local key_file key key_location
  key_file=$(find_key_file) || die "IndexNow key file not found in repo root."
  key=$(tr -d '\r\n' <"$key_file")
  [[ -n "$key" ]] || die "IndexNow key file is empty."
  key_location="$SITE_BASE/$(basename "$key_file")"

  # Mask key in GitHub Actions logs if available
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    printf '::add-mask::%s\n' "$key"
  fi

  local -a urls=()
  local u
  while IFS= read -r u; do
    [[ -n "$u" ]] && urls+=("$u")
  done < <(collect_urls_from_diff "$BEFORE_SHA" "$AFTER_SHA")

  if [[ ${#urls[@]} -eq 0 ]]; then
    log "No indexable HTML URL changes detected — nothing to submit."
    exit 0
  fi

  log "Indexable URLs to notify (${#urls[@]}):"
  for u in "${urls[@]}"; do
    log "  - $u"
  done

  # Publication gate (fail closed — never POST if Pages is not ready).
  # DRY_RUN still exercises the gate unless SKIP_PAGES_WAIT=1 (unit tests only).
  if [[ "${SKIP_PAGES_WAIT:-0}" == "1" ]]; then
    log "SKIP_PAGES_WAIT=1 — skipping Pages readiness wait (test mode)."
  else
    wait_for_pages_key "$key_location" "$key" \
      || die "GitHub Pages key file not available in time; IndexNow API not called."
    wait_for_pages_urls "${urls[@]}" \
      || die "One or more changed URLs are not published yet; IndexNow API not called."
  fi

  local payload_file
  payload_file=$(mktemp)
  build_payload "$key" "$key_location" "${urls[@]}" >"$payload_file"

  if submit_indexnow "$payload_file"; then
    rm -f "$payload_file"
    log "IndexNow submit completed successfully for ${#urls[@]} URL(s)."
    exit 0
  else
    rm -f "$payload_file"
    die "IndexNow submit failed; not reporting success."
  fi
}

main "$@"
