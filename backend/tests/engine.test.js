const helpers = require('./helpers');
const mongoose = require('mongoose');
const Workflow = require('../models/Workflow');
const Execution = require('../models/Execution');
const { runExecution } = require('../engine').default;
const { withRetry } = require('../engine/retry');
const { canTransition } = require('../engine/stateMachine');

beforeAll(helpers.connect);
afterEach(helpers.clear);
afterAll(helpers.close);

const tenantId = new mongoose.Types.ObjectId();

// steps = [['payment', { failRate: 0 }], ...]  (Start/End khud jud jaate hain)
async function createWorkflow(steps) {
  const all = [['start'], ...steps, ['end']];
  const nodes = all.map(([type, config], i) => ({
    id: `n${i + 1}`,
    type,
    config: config || {},
    position: { x: i * 200, y: 0 },
  }));
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, source: nodes[i].id, target: n.id }));
  return Workflow.create({ tenantId, name: 'Engine Test', nodes, edges, status: 'published', version: 1 });
}

async function run(workflow, input = {}) {
  const exec = await Execution.create({ tenantId, workflowId: workflow._id, input });
  await runExecution(exec._id);
  return Execution.findById(exec._id);
}

describe('execution engine', () => {
  test('success: all steps run in order and execution COMPLETES', async () => {
    const wf = await createWorkflow([
      ['payment', { failRate: 0 }],
      ['inventory', { failRate: 0 }],
      ['email', { failRate: 0 }],
    ]);
    const exec = await run(wf);

    expect(exec.status).toBe('COMPLETED');
    expect(exec.inDeadLetter).toBe(false);
    expect(exec.steps.map((s) => s.type)).toEqual(['start', 'payment', 'inventory', 'email', 'end']);
    expect(exec.steps.every((s) => s.status === 'SUCCESS')).toBe(true);
    expect(exec.output).toBeTruthy();
  });

  test('retry: step fails twice, succeeds on the 3rd attempt', async () => {
    const wf = await createWorkflow([['payment', { failFirstAttempts: 2, failRate: 0, maxAttempts: 3 }]]);
    const exec = await run(wf);

    expect(exec.status).toBe('COMPLETED');
    const payment = exec.steps.find((s) => s.type === 'payment');
    expect(payment.attempts).toBe(3);
    expect(payment.status).toBe('SUCCESS');
  });

  test('compensation: failure rolls back completed steps in reverse order and goes to dead-letter', async () => {
    const wf = await createWorkflow([
      ['payment', { failRate: 0 }],
      ['inventory', { failRate: 0 }],
      ['email', { failRate: 1, maxAttempts: 3 }],
    ]);
    const exec = await run(wf);

    expect(exec.status).toBe('FAILED');
    expect(exec.inDeadLetter).toBe(true);
    expect(exec.deadLetterReason).toMatch(/failed after 3 attempt/);

    const byType = Object.fromEntries(exec.steps.map((s) => [s.type, s]));
    expect(byType.email.status).toBe('FAILED');
    expect(byType.email.attempts).toBe(3);
    expect(byType.inventory.status).toBe('COMPENSATED');
    expect(byType.payment.status).toBe('COMPENSATED');
    // Ulta order: inventory pehle, payment baad me
    expect(byType.inventory.compensatedAt.getTime()).toBeLessThanOrEqual(byType.payment.compensatedAt.getTime());
  });

  test('maxAttempts from node config is respected', async () => {
    const wf = await createWorkflow([['payment', { failRate: 1, maxAttempts: 2 }]]);
    const exec = await run(wf);
    expect(exec.status).toBe('FAILED');
    expect(exec.steps.find((s) => s.type === 'payment').attempts).toBe(2);
  });

  test('an execution is never run twice', async () => {
    const wf = await createWorkflow([['payment', { failRate: 0 }]]);
    const exec = await run(wf);
    const again = await runExecution(exec._id);
    expect(again.steps.length).toBe(exec.steps.length);
  });
});

describe('retry helper', () => {
  test('returns the result once fn succeeds', async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('nope');
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 1 }
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
  });

  test('throws the last error after maxAttempts', async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw new Error('always');
        },
        { maxAttempts: 3, baseDelayMs: 1 }
      )
    ).rejects.toThrow('always');
    expect(calls).toBe(3);
  });
});

describe('state machine', () => {
  test('only valid transitions are allowed', () => {
    expect(canTransition('PENDING', 'RUNNING')).toBe(true);
    expect(canTransition('RUNNING', 'COMPENSATING')).toBe(true);
    expect(canTransition('COMPENSATING', 'FAILED')).toBe(true);
    expect(canTransition('COMPLETED', 'RUNNING')).toBe(false);
    expect(canTransition('FAILED', 'RUNNING')).toBe(false);
    expect(canTransition('PENDING', 'COMPLETED')).toBe(false);
  });
});