#!/usr/bin/env node
/**
 * ADE v2.1 Thin Coordinator Runtime
 * Integrates risk classification, shape mapping, resource locks, native Orca execution,
 * evidence ledger, bounded remediation, and consolidated reporting.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ADE_DIR = path.join(process.cwd(), 'scripts', 'ade');
const POLICY_SCRIPT = path.join(ADE_DIR, 'ade-policy.sh');
const LEDGER_SCRIPT = path.join(ADE_DIR, 'ade-ledger.js');

const RUNTIME_TMP_DIR = path.join(process.cwd(), '.orca', 'tmp');
const RUNTIME_REPORTS_DIR = path.join(process.cwd(), '.orca', 'reports');

function ensureDirectories() {
  if (!fs.existsSync(RUNTIME_TMP_DIR)) fs.mkdirSync(RUNTIME_TMP_DIR, { recursive: true });
  if (!fs.existsSync(RUNTIME_REPORTS_DIR)) fs.mkdirSync(RUNTIME_REPORTS_DIR, { recursive: true });
}

function runCmd(cmd, options = {}) {
  return execSync(cmd, { encoding: 'utf8', ...options }).trim();
}

function parseObjective(objText) {
  const risk = runCmd(`"${POLICY_SCRIPT}" classify-risk "${objText.replace(/"/g, '\\"')}"`);
  const shape = runCmd(`"${POLICY_SCRIPT}" classify-shape "${objText.replace(/"/g, '\\"')}"`);
  return { risk, shape };
}

function checkTargetSecurity(targetRef) {
  return runCmd(`"${POLICY_SCRIPT}" assert-target "${targetRef}"`);
}

function acquireLock(lockName, holderId) {
  return runCmd(`"${POLICY_SCRIPT}" acquire-lock "${lockName}" "${holderId}"`);
}

function releaseLock(lockName, holderId) {
  return runCmd(`"${POLICY_SCRIPT}" release-lock "${lockName}" "${holderId}"`);
}

function buildExecutionGraph(objective, risk, shape) {
  const graph = {
    objective,
    risk_mode: risk,
    workflow_shape: shape,
    tasks: [],
    concurrency_policy: {
      max_writers: 3,
      adaptive_qa: true,
      current_writer_cap: 3
    },
    human_gates_required: []
  };

  // Determine human gates based on risk mode
  if (risk === 'CRITICAL') {
    graph.human_gates_required.push(
      'METHODOLOGY_OR_SCHEMA_DECISION',
      'PRE_WRITE_DB_APPROVAL',
      'COMMIT_MERGE_APPROVAL'
    );
  } else if (risk === 'STANDARD') {
    graph.human_gates_required.push('COMMIT_MERGE_APPROVAL');
  }

  // Construct tasks based on shape
  switch (shape) {
    case 'VERIFICATION_ONLY':
      graph.tasks.push(
        {
          task_id: 'TASK-QA-STATIC-TSC',
          role: 'QA',
          objective: 'Run npx tsc --noEmit static typecheck verification',
          dependencies: [],
          owned_files_or_scope: ['tsconfig.json', 'src/**/*.ts', 'src/**/*.tsx'],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['TSC_PASS'],
          resource_locks: []
        },
        {
          task_id: 'TASK-QA-STATIC-LINT',
          role: 'QA',
          objective: 'Run scoped ESLint verification on changed/relevant files',
          dependencies: [],
          owned_files_or_scope: ['src/**/*.ts', 'src/**/*.tsx'],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['ESLINT_PASS'],
          resource_locks: []
        }
      );
      break;

    case 'DEFECT_FIX':
      graph.tasks.push(
        {
          task_id: 'TASK-REMEDY-01',
          role: 'Remediation Engineer',
          objective: 'Diagnose and implement scoped remediation based on defect packet',
          dependencies: [],
          owned_files_or_scope: [],
          risk_level: risk,
          workspace_mode: 'current',
          required_evidence: ['REMEDY_APPLIED'],
          resource_locks: ['GIT_WRITE']
        },
        {
          task_id: 'TASK-QA-RECHECK',
          role: 'QA',
          objective: 'Targeted regression verification of remediated scope',
          dependencies: ['TASK-REMEDY-01'],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['REGRESSION_PASS'],
          resource_locks: []
        },
        {
          task_id: 'TASK-REVIEWER-AUDIT',
          role: 'Reviewer',
          objective: 'Independent audit of defect resolution and scope integrity',
          dependencies: ['TASK-QA-RECHECK'],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['REVIEW_APPROVE'],
          resource_locks: []
        }
      );
      break;

    case 'ANALYSIS_ONLY':
      graph.tasks.push(
        {
          task_id: 'TASK-ARCH-PLAN',
          role: 'Architect',
          objective: 'Analyze requirement, inspect architecture, and deliver plan',
          dependencies: [],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['PLAN_DELIVERED'],
          resource_locks: []
        },
        {
          task_id: 'TASK-REV-AUDIT-PLAN',
          role: 'Reviewer',
          objective: 'Independent review of architecture plan',
          dependencies: ['TASK-ARCH-PLAN'],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['PLAN_APPROVED'],
          resource_locks: []
        }
      );
      break;

    default: // IMPLEMENTATION
      graph.tasks.push(
        {
          task_id: 'TASK-ARCH-SPEC',
          role: 'Architect',
          objective: 'Define detailed technical specifications and execution graph',
          dependencies: [],
          owned_files_or_scope: [],
          risk_level: risk,
          workspace_mode: 'current',
          required_evidence: ['SPEC_APPROVED'],
          resource_locks: []
        },
        {
          task_id: 'TASK-BUILD-IMPL',
          role: 'Builder',
          objective: 'Implement changes based on Architect specification',
          dependencies: ['TASK-ARCH-SPEC'],
          owned_files_or_scope: [],
          risk_level: risk,
          workspace_mode: risk === 'CRITICAL' ? 'new-child' : 'current',
          required_evidence: ['BUILD_PASS'],
          resource_locks: ['GIT_WRITE']
        },
        {
          task_id: 'TASK-QA-VERIFY',
          role: 'QA',
          objective: 'Execute relevant verification suite and validate acceptance criteria',
          dependencies: ['TASK-BUILD-IMPL'],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['QA_PASS'],
          resource_locks: []
        },
        {
          task_id: 'TASK-REV-GATE',
          role: 'Reviewer',
          objective: 'Perform final independent audit of code, evidence, and security boundaries',
          dependencies: ['TASK-QA-VERIFY'],
          owned_files_or_scope: [],
          risk_level: 'LOW',
          workspace_mode: 'current',
          required_evidence: ['FINAL_APPROVE'],
          resource_locks: []
        }
      );
      break;
  }

  return graph;
}

const args = process.argv.slice(2);
const action = args[0] || 'help';

ensureDirectories();

switch (action) {
  case 'plan': {
    // Generates execution graph JSON from objective text without executing
    const objText = args.slice(1).join(' ');
    if (!objText) {
      console.error('ERROR: Objective text required.');
      process.exit(1);
    }
    const { risk, shape } = parseObjective(objText);
    const graph = buildExecutionGraph(objText, risk, shape);
    console.log(JSON.stringify(graph, null, 2));
    break;
  }

  case 'self-test': {
    // Tests internal coordinator logic without creating real worker processes
    console.log('Running ADE v2.1 Coordinator Runtime Self-Test...');
    
    // 1. Classifier test
    const testObj1 = 'Implement safe to spend calculation and migration';
    const c1 = parseObjective(testObj1);
    if (c1.risk !== 'CRITICAL' || c1.shape !== 'IMPLEMENTATION') {
      throw new Error(`Classifier failed on testObj1: ${JSON.stringify(c1)}`);
    }
    console.log('✔ Risk & Shape Classifier: PASS');

    // 2. Lock tests
    const testHolder = `TEST-${Date.now()}`;
    acquireLock('GIT_WRITE', testHolder);
    let lockFailedAsExpected = false;
    try {
      acquireLock('GIT_WRITE', 'OTHER_HOLDER');
    } catch {
      lockFailedAsExpected = true;
    }
    if (!lockFailedAsExpected) throw new Error('Lock contention test failed');
    releaseLock('GIT_WRITE', testHolder);

    let sharedBlockedAsExpected = false;
    try {
      acquireLock('SHARED_TEAM_DB_WRITE', testHolder);
    } catch {
      sharedBlockedAsExpected = true;
    }
    if (!sharedBlockedAsExpected) throw new Error('SHARED_TEAM_DB_WRITE deny-by-default failed');
    console.log('✔ Logical Resource Locks & Security Deny: PASS');

    // 3. Target assertion
    checkTargetSecurity('https://xlzwbptcxwneaecwqfzh.supabase.co');
    let teamTargetBlocked = false;
    try {
      checkTargetSecurity('https://ophepwhbraswwuizyssv.supabase.co');
    } catch {
      teamTargetBlocked = true;
    }
    if (!teamTargetBlocked) throw new Error('Shared team database target check failed to abort');
    console.log('✔ Target Security Guards: PASS');

    // 4. Graph generation test
    const graph = buildExecutionGraph(testObj1, c1.risk, c1.shape);
    if (!graph.tasks.length || graph.concurrency_policy.max_writers !== 3) {
      throw new Error('Graph generation failed');
    }
    console.log('✔ Execution Graph Generation: PASS');

    // 5. Verification-only shape test
    const vObj = 'Verifikasi integritas static TypeScript dan scoped lint Finora secara non-destruktif';
    const vc = parseObjective(vObj);
    const vGraph = buildExecutionGraph(vObj, vc.risk, vc.shape);
    if (vGraph.workflow_shape !== 'VERIFICATION_ONLY' || vGraph.tasks.some(t => t.role === 'Builder')) {
      throw new Error('Verification-only shape should not include Builder tasks');
    }
    console.log('✔ Verification-Only Shape Isolation: PASS');

    console.log('--- ALL COORDINATOR SELF-TESTS PASSED ---');
    break;
  }

  default:
    console.log(`ADE v2.1 Coordinator Runtime. Actions: plan <objective>, self-test`);
    break;
}
