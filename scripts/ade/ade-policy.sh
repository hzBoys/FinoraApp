#!/bin/sh
set -eu

# ADE v2.1 Policy & Lock Manager (POSIX compliant)
# Validates target parameters, manages logical locks, and enforces security policies.

FINORA_DEV_REF="xlzwbptcxwneaecwqfzh"
FORBIDDEN_SHARED_REF="ophepwhbraswwuizyssv"

ADE_TMP_DIR="${ADE_TMP_DIR:-.orca/tmp}"
mkdir -p "$ADE_TMP_DIR"

command_name="${1:-help}"

case "$command_name" in
  classify-risk)
    # Args: <objective_text>
    obj="${2:-}"
    # Critical risk triggers: financial methodology, calculation engine, schema/migration, auth, rls, security
    if echo "$obj" | grep -iqE "(financial|metodologi|kalkulasi|calculation|safe-to-spend|formula|schema|migration|migrasi|auth|login|register|rls|security|secret|database|db)"; then
      echo "CRITICAL"
    elif echo "$obj" | grep -iqE "(feature|fitur|controller|modal|screen|component|layar|komponen)"; then
      echo "STANDARD"
    else
      echo "FAST"
    fi
    ;;

  classify-shape)
    # Args: <objective_text>
    obj="${2:-}"
    if echo "$obj" | grep -iqE "(verify|verification|verifikasi|audit|check|test|lint|tsc)"; then
      echo "VERIFICATION_ONLY"
    elif echo "$obj" | grep -iqE "(fix|bug|remedy|remediasi|error|defect)"; then
      echo "DEFECT_FIX"
    elif echo "$obj" | grep -iqE "(design|plan|arsitektur|architecture|spec)"; then
      echo "ANALYSIS_ONLY"
    else
      echo "IMPLEMENTATION"
    fi
    ;;

  assert-target)
    # Args: <ref_or_url>
    target="${2:-}"
    if echo "$target" | grep -q "$FORBIDDEN_SHARED_REF"; then
      echo "SECURITY_ABORT: Target $FORBIDDEN_SHARED_REF is strictly FORBIDDEN (shared/team database)" >&2
      exit 2
    fi
    if ! echo "$target" | grep -q "$FINORA_DEV_REF"; then
      echo "SECURITY_ABORT: Target must be Finora-Dev ($FINORA_DEV_REF)" >&2
      exit 3
    fi
    echo "TARGET_VALIDATED: Finora-Dev ($FINORA_DEV_REF)"
    ;;

  acquire-lock)
    # Args: <lock_name> <holder_id>
    lock_name="${2:-}"
    holder_id="${3:-}"
    lock_file="$ADE_TMP_DIR/lock_${lock_name}.lock"
    
    if [ "$lock_name" = "SHARED_TEAM_DB_WRITE" ]; then
      echo "SECURITY_ABORT: SHARED_TEAM_DB_WRITE lock is DENIED_BY_DEFAULT" >&2
      exit 4
    fi

    if [ -f "$lock_file" ]; then
      current_holder=$(cat "$lock_file")
      if [ "$current_holder" != "$holder_id" ]; then
        echo "LOCK_BUSY: $lock_name held by $current_holder" >&2
        exit 1
      fi
    fi
    echo "$holder_id" > "$lock_file"
    echo "LOCK_ACQUIRED: $lock_name by $holder_id"
    ;;

  release-lock)
    # Args: <lock_name> <holder_id>
    lock_name="${2:-}"
    holder_id="${3:-}"
    lock_file="$ADE_TMP_DIR/lock_${lock_name}.lock"
    if [ -f "$lock_file" ]; then
      current_holder=$(cat "$lock_file")
      if [ "$current_holder" = "$holder_id" ]; then
        rm -f "$lock_file"
        echo "LOCK_RELEASED: $lock_name"
      fi
    fi
    ;;

  fingerprint)
    # Computes SHA-256 fingerprint of current diff + scoped files state
    # Args: <file_path_1> [file_path_2...]
    shift 1
    files="$*"
    if [ -z "$files" ]; then
      files="HEAD"
    fi
    # Use git diff fingerprint + stat hash
    (git diff HEAD -- $files 2>/dev/null || true; git status --porcelain=v1 -- $files 2>/dev/null || true) | shasum -a 256 | awk '{print $1}'
    ;;

  *)
    echo "Usage: $0 {classify-risk|classify-shape|assert-target|acquire-lock|release-lock|fingerprint}"
    exit 1
    ;;
esac
