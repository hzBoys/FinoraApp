#!/usr/bin/env node
/**
 * ADE v2.1 Evidence & Defect Ledger Engine (Pure JSON Store) - Hardened
 * Manages structured evidence records, deterministic file state hashing,
 * scoped invalidation verification, and defect packets.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ADE_REPORTS_DIR = process.env.ADE_REPORTS_DIR || path.join(process.cwd(), '.orca', 'reports');
const EVIDENCE_FILE = path.join(ADE_REPORTS_DIR, 'evidence_ledger.json');
const DEFECTS_FILE = path.join(ADE_REPORTS_DIR, 'defect_ledger.json');

function ensureStore() {
  if (!fs.existsSync(ADE_REPORTS_DIR)) {
    fs.mkdirSync(ADE_REPORTS_DIR, { recursive: true });
  }
  if (!fs.existsSync(EVIDENCE_FILE)) {
    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(DEFECTS_FILE)) {
    fs.writeFileSync(DEFECTS_FILE, JSON.stringify([], null, 2));
  }
}

function getDeterministicWorkspaceId() {
  try {
    const toplevel = execSync('git rev-parse --show-toplevel 2>/dev/null', { encoding: 'utf8' }).trim();
    return toplevel || process.cwd();
  } catch {
    return process.cwd();
  }
}

/**
 * Expands glob-like simple scope patterns (or direct files) into actual readable files,
 * ignoring .env, .env.local, and anything ignored by git.
 */
function resolveScopedFiles(scopeList = []) {
  const resolved = new Set();
  const cwd = process.cwd();

  for (const pattern of scopeList) {
    if (!pattern) continue;
    // Direct file
    const fullPath = path.isAbsolute(pattern) ? pattern : path.join(cwd, pattern);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      resolved.add(path.relative(cwd, fullPath));
      continue;
    }

    // Directory or glob-like search via git ls-files for tracked & untracked files
    try {
      const files = execSync(`git ls-files --cached --others --exclude-standard -- "${pattern}" 2>/dev/null`, {
        encoding: 'utf8',
      })
        .split(/\r?\n/)
        .map((f) => f.trim())
        .filter(Boolean);

      for (const f of files) {
        resolved.add(f);
      }
    } catch {
      // Fallback if git fails: if file exists, add
      if (fs.existsSync(fullPath)) resolved.add(pattern);
    }
  }

  // Sort deterministically and filter out ignored/secret paths explicitly
  return Array.from(resolved)
    .filter((f) => !f.includes('.env') && !f.startsWith('.orca/') && !f.startsWith('.ade/'))
    .sort();
}

/**
 * Computes deterministic SHA-256 hash across the exact content of all files in scope.
 */
function computeFileStateHash(scopedFiles = []) {
  const actualFiles = resolveScopedFiles(scopedFiles);
  if (actualFiles.length === 0) {
    return 'empty_or_nonexistent_scope_hash';
  }

  const hash = crypto.createHash('sha256');
  for (const file of actualFiles) {
    const fullPath = path.join(process.cwd(), file);
    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const content = fs.readFileSync(fullPath);
        hash.update(`${file}\0`);
        hash.update(content);
        hash.update('\0');
      } else {
        hash.update(`${file}:DELETED\0`);
      }
    } catch {
      hash.update(`${file}:UNREADABLE\0`);
    }
  }
  return hash.digest('hex');
}

/**
 * Computes git diff fingerprint strictly for files in scope.
 */
function computeDiffFingerprint(scopedFiles = []) {
  try {
    const actualFiles = resolveScopedFiles(scopedFiles);
    if (actualFiles.length === 0) return 'clean_zero_diff';
    const fileArgs = actualFiles.map((f) => `"${f}"`).join(' ');
    const diff = execSync(`git diff HEAD -- ${fileArgs} 2>/dev/null || true`, { encoding: 'utf8' });
    const status = execSync(`git status --porcelain=v1 -- ${fileArgs} 2>/dev/null || true`, { encoding: 'utf8' });
    return crypto.createHash('sha256').update(diff + '\n' + status).digest('hex');
  } catch {
    return 'unknown_diff_fingerprint';
  }
}

const args = process.argv.slice(2);
const command = args[0] || 'help';

ensureStore();

switch (command) {
  case 'record-evidence': {
    // Usage: node ade-ledger.js record-evidence <id> <producer> <target> <result> <method> <scope_csv> [workspace_id]
    const [_, id, producer, target, result, method, scopeCsv, customWorkspaceId] = args;
    const scope = (scopeCsv || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ledger = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));

    const baseRev = execSync('git rev-parse HEAD 2>/dev/null || echo unknown', { encoding: 'utf8' }).trim();
    const workspaceId = customWorkspaceId || getDeterministicWorkspaceId();
    const diffFingerprint = computeDiffFingerprint(scope);
    const fileStateHash = computeFileStateHash(scope);

    const record = {
      evidence_id: id || `EVID-${Date.now()}`,
      producer: producer || 'QA',
      target: target || 'core',
      method: method || 'manual',
      result: result || 'PASS',
      base_revision: baseRev,
      workspace_id: workspaceId,
      diff_fingerprint: diffFingerprint,
      file_state_hash: fileStateHash,
      scope,
      invalidation_state: 'VALID',
      recorded_at: new Date().toISOString(),
    };

    const existingIdx = ledger.findIndex((e) => e.evidence_id === record.evidence_id);
    if (existingIdx >= 0) {
      ledger[existingIdx] = record;
    } else {
      ledger.push(record);
    }

    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(ledger, null, 2));
    console.log(JSON.stringify({ status: 'SUCCESS', evidence: record }));
    break;
  }

  case 'verify-evidence': {
    // Usage: node ade-ledger.js verify-evidence <id>
    const id = args[1];
    const ledger = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));
    const record = ledger.find((e) => e.evidence_id === id);

    if (!record) {
      console.log(JSON.stringify({ status: 'NOT_FOUND', evidence_id: id }));
      process.exit(1);
    }

    const currentDiffFingerprint = computeDiffFingerprint(record.scope);
    const currentFileStateHash = computeFileStateHash(record.scope);
    const currentWorkspaceId = getDeterministicWorkspaceId();

    const isFingerprintMatch = record.diff_fingerprint === currentDiffFingerprint;
    const isStateHashMatch = record.file_state_hash === currentFileStateHash;
    const isWorkspaceMatch = !record.workspace_id || record.workspace_id === currentWorkspaceId;

    const isValid = isFingerprintMatch && isStateHashMatch && isWorkspaceMatch;

    const res = {
      evidence_id: id,
      result: record.result,
      target: record.target,
      recorded_fingerprint: record.diff_fingerprint,
      current_fingerprint: currentDiffFingerprint,
      recorded_file_state_hash: record.file_state_hash,
      current_file_state_hash: currentFileStateHash,
      recorded_workspace_id: record.workspace_id,
      current_workspace_id: currentWorkspaceId,
      invalidation_state: isValid ? 'VALID' : 'INVALIDATED',
      invalidation_reasons: [
        !isFingerprintMatch ? 'DIFF_FINGERPRINT_MISMATCH' : null,
        !isStateHashMatch ? 'FILE_STATE_HASH_MISMATCH' : null,
        !isWorkspaceMatch ? 'WORKSPACE_ID_MISMATCH' : null,
      ].filter(Boolean),
    };

    console.log(JSON.stringify(res, null, 2));
    if (!isValid) process.exit(2);
    break;
  }

  case 'record-defect': {
    const [_, id, severity, expected, actual, scopeCsv] = args;
    const defects = JSON.parse(fs.readFileSync(DEFECTS_FILE, 'utf8'));
    const packet = {
      defect_id: id || `DEFECT-${Date.now()}`,
      severity: severity || 'MAJOR',
      expected: expected || '',
      actual: actual || '',
      affected_files: (scopeCsv || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      attempt_count: 1,
      status: 'OPEN',
      created_at: new Date().toISOString(),
    };
    defects.push(packet);
    fs.writeFileSync(DEFECTS_FILE, JSON.stringify(defects, null, 2));
    console.log(JSON.stringify({ status: 'DEFECT_RECORDED', defect: packet }));
    break;
  }

  case 'list-evidence': {
    const ledger = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));
    console.log(JSON.stringify(ledger, null, 2));
    break;
  }

  default:
    console.log(
      `ADE v2.1 Hardened Ledger Engine. Commands: record-evidence, verify-evidence, record-defect, list-evidence`
    );
    break;
}
