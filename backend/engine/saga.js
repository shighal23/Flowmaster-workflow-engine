// Saga coordinator: jo steps successful hue unko yaad rakhta hai,
// aur failure pe ULTE order me unka compensation chalata hai.

const { compensateStep } = require('./compensation');

class SagaCoordinator {
  constructor(exec) {
    this.exec = exec;
    this.completed = []; // [{ node, result }]
  }

  recordSuccess(node, result) {
    this.completed.push({ node, result });
  }

  async rollback(ctx, onProgress) {
    const summary = { compensated: 0, failed: 0 };

    for (const { node, result } of [...this.completed].reverse()) {
      const step = this.exec.steps.find((s) => s.nodeId === node.id);
      if (!step) continue;

      try {
        const out = await compensateStep(node, result, ctx);
        if (!out.skipped) {
          step.status = 'COMPENSATED';
          step.compensatedAt = new Date();
          summary.compensated += 1;
        }
      } catch (err) {
        // Ek compensation fail ho to baaki ko rokna nahi hai
        step.status = 'COMPENSATION_FAILED';
        step.compensationError = err.message;
        summary.failed += 1;
      }

      if (onProgress) await onProgress(step);
    }

    return summary;
  }
}

module.exports = { SagaCoordinator };