// Execution engine: workflow ko node-by-node chalata hai.
// Retry (per node) + Saga compensation (failure pe) + Dead-letter + live events.

const Execution = require('../models/Execution');
const Workflow = require('../models/Workflow');
const { getExecutionOrder } = require('../services/validation');
const { getHandler } = require('./handlers');
const { withRetry } = require('./retry');
const { SagaCoordinator } = require('./saga');
const { markDeadLetter } = require('./deadLetter');
const { transition, checkpoint } = require('./stateMachine');

const DEFAULT_MAX_ATTEMPTS = () => Number(process.env.DEFAULT_MAX_ATTEMPTS) || 3;

const clampAttempts = (value) => {
  const n = Number.isInteger(value) ? value : DEFAULT_MAX_ATTEMPTS();
  return Math.min(Math.max(n, 1), 10);
};

async function failExecution(exec, reason) {
  markDeadLetter(exec, reason);
  return transition(exec, 'FAILED', { error: reason, currentNodeId: null });
}

async function run(exec) {
  const wf = await Workflow.findOne({ _id: exec.workflowId, tenantId: exec.tenantId }).lean();
  if (!wf) return failExecution(exec, 'Workflow not found');

  const order = getExecutionOrder(wf);
  if (order.length === 0) return failExecution(exec, 'Workflow has no runnable nodes');

  const ctx = { input: exec.input || {}, results: {} };
  const saga = new SagaCoordinator(exec);

  await transition(exec, 'RUNNING');

  for (const node of order) {
    const maxAttempts = clampAttempts(node.config && node.config.maxAttempts);

    exec.steps.push({
      nodeId: node.id,
      type: node.type,
      label: node.label || node.type,
      status: 'RUNNING',
      attempts: 0,
      maxAttempts,
      startedAt: new Date(),
    });
    const step = exec.steps[exec.steps.length - 1];
    exec.currentNodeId = node.id;
    await checkpoint(exec);

    try {
      const result = await withRetry((attempt) => getHandler(node.type)(node, ctx, attempt), {
        maxAttempts,
        onAttempt: async (attempt) => {
          step.attempts = attempt;
          step.status = attempt > 1 ? 'RETRYING' : 'RUNNING';
          await checkpoint(exec);
        },
        onFailure: async (err, attempt, max) => {
          step.error = err.message;
          if (attempt < max) step.status = 'RETRYING';
          await checkpoint(exec);
        },
      });

      ctx.results[node.id] = result;
      step.status = 'SUCCESS';
      step.output = result;
      step.error = undefined;
      step.finishedAt = new Date();
      saga.recordSuccess(node, result);
      await checkpoint(exec);
    } catch (err) {
      // ---- Failure: Saga compensation ----
      step.status = 'FAILED';
      step.error = err.message;
      step.finishedAt = new Date();
      const reason = `${node.label || node.type} failed after ${step.attempts} attempt(s): ${err.message}`;

      await transition(exec, 'COMPENSATING', { error: reason });
      await saga.rollback(ctx, () => checkpoint(exec));
      return failExecution(exec, reason);
    }
  }

  return transition(exec, 'COMPLETED', { output: ctx.results, currentNodeId: null });
}

// Public: execution ko background me chalane ke liye (await optional)
async function runExecution(executionId) {
  const exec = await Execution.findById(executionId);
  if (!exec) return null;
  if (exec.status !== 'PENDING') return exec; // double-run se bachav

  try {
    return await run(exec);
  } catch (err) {
    console.error(`[engine] Unexpected error in execution ${exec._id}:`, err);
    if (exec.status !== 'COMPLETED' && exec.status !== 'FAILED') {
      try {
        return await failExecution(exec, `Engine error: ${err.message}`);
      } catch (inner) {
        console.error('[engine] Could not mark execution as failed:', inner);
      }
    }
    return exec;
  }
}

// Server restart ke baad adhoore (stuck) executions ko FAILED mark karta hai
async function recoverStuckExecutions() {
  const stuck = await Execution.find({ status: { $in: ['PENDING', 'RUNNING', 'COMPENSATING'] } });
  for (const exec of stuck) {
    exec.steps.forEach((s) => {
      if (s.status === 'RUNNING' || s.status === 'RETRYING') {
        s.status = 'FAILED';
        s.error = s.error || 'Interrupted by server restart';
      }
    });
    await failExecution(exec, 'Server restarted while execution was in progress');
  }
  return stuck.length;
}

module.exports = { default: { runExecution, recoverStuckExecutions } };