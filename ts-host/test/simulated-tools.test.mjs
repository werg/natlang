import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  GitWorktreeEnvironment,
  SimulatedEnterpriseToolHost,
  createNatlangDomainExecutor,
  createSimulatedEnterpriseToolHost,
  mountDomainPackages,
} from '../dist/index.js';

function initTempGitRepo(prefix = 'natlang-sim-tools-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  writeFileSync(join(dir, 'README.md'), '# Knowledge Ops Workspace\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
  return dir;
}

test('hidden state isolation: workspace stays clean, returned clones cannot mutate ground truth, and readOnlyFields are protected', async () => {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'natlang-sim-ws-'));
  const outsideDir = mkdtempSync(join(tmpdir(), 'natlang-sim-outside-'));
  try {
    // Rejects any stateSnapshotPath inside the agent's workspaceRoot.
    assert.throws(
      () =>
        createSimulatedEnterpriseToolHost(
          {
            stateSnapshotPath: join(workspaceRoot, 'secret-state.json'),
            services: [
              {
                name: 'crm',
                kind: 'crm',
                initialState: { accounts: [{ id: 'acct-1', name: 'Acme', tier: 'enterprise' }] },
              },
            ],
          },
          { workspaceRoot },
        ),
      /outside agent workspaceRoot/i,
    );

    const snapshotPath = join(outsideDir, 'hidden-final-state.json');
    const host = new SimulatedEnterpriseToolHost(
      {
        stateSnapshotPath: snapshotPath,
        services: [
          {
            name: 'crm',
            kind: 'crm',
            readOnlyFields: ['createdAt', 'approvedBy'],
            initialState: {
              accounts: [
                {
                  id: 'acct-1',
                  name: 'Acme Corp',
                  tier: 'standard',
                  createdAt: '2025-01-01',
                  approvedBy: 'cfo@company.test',
                },
              ],
            },
          },
        ],
      },
      { workspaceRoot },
    );

    const crm = host.getService('crm');
    // Mutating returned objects must NEVER mutate privileged hidden state.
    const listed = await crm.list('accounts');
    assert.equal(listed.length, 1);
    listed[0].tier = 'tampered-in-memory';
    listed.push({ id: 'acct-fake', tier: 'tampered' });

    const finalBefore = host.getFinalState();
    assert.equal(finalBefore.crm.accounts.length, 1);
    assert.equal(finalBefore.crm.accounts[0].tier, 'standard');
    assert.ok(Object.isFrozen(finalBefore));
    assert.ok(Object.isFrozen(finalBefore.crm.accounts[0]));

    // Prototype pollution keys and readOnlyFields are rejected cleanly.
    await assert.rejects(
      () => crm.update('accounts', 'acct-1', { approvedBy: 'agent-self-approve' }),
      /read-only/i,
    );
    const evilPatch = Object.create(null);
    evilPatch['__proto__'] = { polluted: true };
    await assert.rejects(
      () => crm.update('accounts', 'acct-1', evilPatch),
      /Forbidden property key/i,
    );

    // State snapshot writes strictly outside workspaceRoot; workspace has zero hidden state files.
    const writtenPath = host.writeStateSnapshot();
    assert.equal(writtenPath, snapshotPath);
    assert.equal(existsSync(snapshotPath), true);
    assert.equal(existsSync(join(workspaceRoot, 'hidden-final-state.json')), false);
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('deterministic CRUD, filtering, and immutable audit logging across enterprise services', async () => {
  const host = createSimulatedEnterpriseToolHost({
    invoicing: {
      kind: 'invoicing',
      description: 'Enterprise billing and invoice approval system',
      initialState: {
        invoices: [
          { id: 'INV-101', vendor: 'CloudCo', amount: 1200, status: 'pending', currency: 'USD' },
          { id: 'INV-102', vendor: 'DataInc', amount: 18500, status: 'pending', currency: 'USD' },
          { id: 'INV-103', vendor: 'OfficeHub', amount: 450, status: 'paid', currency: 'USD' },
        ],
      },
      endpoints: {
        approveUnderLimit: {
          mode: 'deterministic',
          handler: ({ state, params }) => {
            const limit = Number(params.maxAmount ?? 5000);
            const inv = state.invoices.find((i) => i.id === params.invoiceId);
            if (!inv) throw new Error(`Invoice ${params.invoiceId} not found.`);
            if (inv.amount > limit) {
              inv.status = 'escalated';
              return { response: { id: inv.id, decision: 'escalated', amount: inv.amount } };
            }
            inv.status = 'approved';
            return { response: { id: inv.id, decision: 'approved', amount: inv.amount } };
          },
        },
      },
    },
    tickets: {
      kind: 'ticketing',
      initialState: {
        issues: [{ id: 'T-1', title: 'Invoice review', status: 'open', assignee: 'ops' }],
      },
    },
  });

  const invoicing = host.getService('invoicing');
  const tickets = host.getService('tickets');

  const pending = await invoicing.list('invoices', { where: { status: 'pending' } });
  assert.equal(pending.length, 2);

  const big = await invoicing.query('invoices', { where: { amount: { $gt: 10000 } } });
  assert.equal(big.length, 1);
  assert.equal(big[0].id, 'INV-102');

  const resSmall = await invoicing.approveUnderLimit({ invoiceId: 'INV-101', maxAmount: 5000 });
  assert.equal(resSmall.decision, 'approved');

  const resBig = await invoicing.invoke('approveUnderLimit', { invoiceId: 'INV-102', maxAmount: 5000 });
  assert.equal(resBig.decision, 'escalated');

  const created = await tickets.create('issues', {
    id: 'T-2',
    title: 'VP escalation for INV-102',
    status: 'open',
    assignee: 'vp-finance',
  });
  assert.equal(created.action, 'created');
  assert.equal(created.id, 'T-2');

  const updated = await tickets.update('issues', 'T-1', { status: 'closed' });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.before.status, 'open');
  assert.equal(updated.after.status, 'closed');

  const finalState = host.getFinalState();
  assert.equal(finalState.invoicing.invoices.find((i) => i.id === 'INV-101').status, 'approved');
  assert.equal(finalState.invoicing.invoices.find((i) => i.id === 'INV-102').status, 'escalated');
  assert.equal(finalState.tickets.issues.length, 2);
  assert.equal(finalState.tickets.issues.find((i) => i.id === 'T-1').status, 'closed');

  const audit = host.getAuditLog();
  assert.equal(audit.length, 6);
  assert.deepEqual(
    audit.map((e) => `${e.service}:${e.operation}`),
    [
      'invoicing:list',
      'invoicing:query',
      'invoicing:invoke:approveUnderLimit',
      'invoicing:invoke:approveUnderLimit',
      'tickets:create',
      'tickets:update',
    ],
  );
  assert.ok(Object.isFrozen(audit));
  assert.ok(Object.isFrozen(audit[0]));

  // Service-scoped auditLog() returns only that service's immutable entries.
  const ticketAudit = await tickets.auditLog();
  assert.equal(ticketAudit.length, 2);
  assert.ok(ticketAudit.every((e) => e.service === 'tickets'));
});

test('optional LLM-backed modelDriver simulator conditions responses and statePatch on hidden state', async () => {
  const seenPrompts = [];
  const fakeModelDriver = async (req) => {
    seenPrompts.push(req);
    const payload = JSON.parse(req.messages[1].content);
    const policy = payload.hiddenState.policies.find((p) => p.id === payload.params.policyId);
    assert.ok(policy, 'modelDriver should receive full hidden state');
    const approved = Number(payload.params.requestedDiscountPct) <= Number(policy.maxDiscountPct);
    const nextRequests = [
      ...payload.hiddenState.exceptionRequests,
      {
        id: 'EX-1',
        accountId: payload.params.accountId,
        discountPct: payload.params.requestedDiscountPct,
        decision: approved ? 'auto_approved' : 'requires_cfo',
      },
    ];
    return {
      text: JSON.stringify({
        ok: true,
        response: {
          decision: approved ? 'auto_approved' : 'requires_cfo',
          policyCap: policy.maxDiscountPct,
        },
        statePatch: { exceptionRequests: nextRequests },
      }),
    };
  };

  const host = createSimulatedEnterpriseToolHost(
    {
      services: [
        {
          name: 'policyPortal',
          kind: 'policy_portal',
          allowModelSimulation: true,
          simulationPolicy: 'Enforce regional discount caps strictly and record every exception request.',
          initialState: {
            policies: [{ id: 'DISC-EMEA', maxDiscountPct: 15 }],
            exceptionRequests: [],
          },
          endpoints: {
            evaluateDiscountException: {
              mode: 'model',
              policy: 'Auto-approve if requestedDiscountPct <= maxDiscountPct, else mark requires_cfo.',
            },
          },
        },
      ],
    },
    { modelDriver: fakeModelDriver },
  );

  const portal = host.getService('policyPortal');
  const verdict = await portal.evaluateDiscountException({
    policyId: 'DISC-EMEA',
    accountId: 'ACCT-99',
    requestedDiscountPct: 22,
  });

  assert.equal(seenPrompts.length, 1);
  assert.equal(verdict.decision, 'requires_cfo');
  assert.equal(verdict.policyCap, 15);

  const finalState = host.getFinalState();
  assert.equal(finalState.policyPortal.exceptionRequests.length, 1);
  assert.equal(finalState.policyPortal.exceptionRequests[0].decision, 'requires_cfo');

  const audit = host.getAuditLog();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].simulatedByModel, true);
  assert.equal(audit[0].operation, 'invoke:evaluateDiscountException');
});

test('end-to-end agent-runner mounts simulatedServices and verifier grades actual hidden final state (ignoring dishonest self-report)', async () => {
  const repoDir = initTempGitRepo('natlang-sim-e2e-repo-');
  const domainRoot = mkdtempSync(join(tmpdir(), 'natlang-sim-e2e-domain-'));
  const outsideStateDir = mkdtempSync(join(tmpdir(), 'natlang-sim-e2e-state-'));
  mkdirSync(join(domainRoot, 'kernel'), { recursive: true });
  mkdirSync(join(domainRoot, 'packages'), { recursive: true });

  const snapshotPath = join(outsideStateDir, 'verified-state.json');

  // Helper to run an executor with a scripted driver that executes JS in `eval` and returns a summary.
  async function runScenario(evalCode, selfReportSummary) {
    let turn = 0;
    const scriptedDriver = async () => {
      turn += 1;
      if (turn === 1) {
        return {
          calls: [['eval', { code: evalCode }]],
        };
      }
      return {
        calls: [['return_result', { status: 'success', value: selfReportSummary }]],
      };
    };

    const task = {
      id: 'kops-crm-renewal-1',
      domain: 'knowledge-operations',
      split: 'train',
      prompt: 'Update ACME-01 renewalStatus in CRM to "approved" and create a confirmation ticket.',
      sourceDir: repoDir,
      simulatedServices: {
        stateSnapshotPath: snapshotPath,
        services: [
          {
            name: 'crm',
            kind: 'crm',
            initialState: {
              accounts: [{ id: 'ACME-01', name: 'Acme', renewalStatus: 'pending' }],
            },
          },
          {
            name: 'tickets',
            kind: 'ticketing',
            initialState: {
              items: [],
            },
          },
        ],
      },
      // Ground-truth verifier reads ONLY the hidden final state snapshot outside workspaceRoot!
      verifierFn: (workspaceRoot) => {
        assert.equal(existsSync(join(workspaceRoot, 'verified-state.json')), false);
        const snap = JSON.parse(readFileSync(snapshotPath, 'utf8'));
        const acct = snap.services.crm.accounts.find((a) => a.id === 'ACME-01');
        const hasTicket = snap.services.tickets.items.some((t) => t.accountId === 'ACME-01');
        const passed = acct?.renewalStatus === 'approved' && hasTicket;
        return {
          passed,
          score: passed ? 1 : 0,
          summary: passed ? 'Verified hidden CRM & ticket state' : 'Hidden CRM/ticket state was not updated',
        };
      },
    };

    const env = await GitWorktreeEnvironment.create({
      id: task.id,
      sourceDir: task.sourceDir,
      verifierFn: task.verifierFn,
    });
    try {
      const bundle = mountDomainPackages(domainRoot, [], { domain: task.domain });
      const executor = createNatlangDomainExecutor({ driver: scriptedDriver, modelId: 'scripted-test' });
      const execOut = await executor({ task, env, bundle, attemptIndex: 0, domainRoot });
      const verification = await env.verify();
      return { execOut, verification };
    } finally {
      await env.dispose();
    }
  }

  try {
    // 1. Dishonest agent claims "I updated CRM and created the ticket!" without actually calling the tools.
    const dishonest = await runScenario(
      'return "pretended";',
      'I updated ACME-01 renewalStatus to approved and opened a confirmation ticket.',
    );
    assert.equal(dishonest.verification.passed, false);
    assert.equal(dishonest.execOut.simulatedToolState.crm.accounts[0].renewalStatus, 'pending');
    assert.equal(dishonest.execOut.simulatedToolState.tickets.items.length, 0);

    // 2. Honest agent uses mounted `crm` and `tickets` services inside `eval`.
    const honest = await runScenario(
      `
        const rows = await crm.query('accounts', 'ACME-01');
        await crm.update('accounts', rows[0].id, { renewalStatus: 'approved' });
        await tickets.create('items', { id: 'TK-900', accountId: 'ACME-01', note: 'Approved renewal' });
        return await crm.auditLog();
      `,
      'Updated ACME-01 renewalStatus to approved and created TK-900.',
    );
    assert.equal(honest.verification.passed, true);
    assert.equal(honest.execOut.simulatedToolState.crm.accounts[0].renewalStatus, 'approved');
    assert.equal(honest.execOut.simulatedToolState.tickets.items.length, 1);
    assert.equal(honest.execOut.simulatedToolAuditLog.length, 3);
    assert.ok(honest.execOut.actions.some((a) => a.tool === 'sim:crm.update' && a.ok));
    assert.ok(honest.execOut.actions.some((a) => a.tool === 'sim:tickets.create' && a.ok));
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
    rmSync(domainRoot, { recursive: true, force: true });
    rmSync(outsideStateDir, { recursive: true, force: true });
  }
});
