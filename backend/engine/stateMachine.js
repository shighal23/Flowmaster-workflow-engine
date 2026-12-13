// Execution state machine + events.
//
// PENDING -> RUNNING -> COMPLETED
//               |
//               +-> COMPENSATING -> FAILED
// (PENDING / RUNNING se seedha FAILED sirf unexpected engine error pe)

const EventEmitter = require('events');

const STATES = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  COMPENSATING: 'COMPENSATING',
};

const TRANSITIONS = {
  PENDING: ['RUNNING', 'FAILED'],
  RUNNING: ['COMPLETED', 'COMPENSATING', 'FAILED'],
  COMPENSATING: ['FAILED'],
  COMPLETED: [],
  FAILED: [],
};

// Socket layer isi emitter ko sunta hai (jab Change Streams off ho)
const events = new EventEmitter();

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

// Frontend ko bheja jaane wala payload (Socket.IO event: "execution:update")
function toPayload(exec) {
  const d = typeof exec.toObject === 'function' ? exec.toObject() : exec;
  return {
    executionId: String(d._id),
    tenantId: String(d.tenantId),
    workflowId: String(d.workflowId),
    workflowName: d.workflowName,
    status: d.status,
    currentNodeId: d.currentNodeId || null,
    inDeadLetter: !!d.inDeadLetter,
    error: d.error || null,
    steps: (d.steps || []).map((s) => ({
      nodeId: s.nodeId,
      type: s.type,
      label: s.label,
      status: s.status,
      attempts: s.attempts,
      maxAttempts: s.maxAttempts,
      error: s.error || null,
    })),
    updatedAt: d.updatedAt,
  };
}

function emitUpdate(exec) {
  events.emit('execution:update', toPayload(exec));
}

// Sirf allowed transition chalegi, phir DB me save + event
async function transition(exec, to, patch = {}) {
  if (!canTransition(exec.status, to)) {
    throw new Error(`Invalid state transition: ${exec.status} -> ${to}`);
  }
  exec.status = to;
  Object.assign(exec, patch);
  if (to === STATES.RUNNING && !exec.startedAt) exec.startedAt = new Date();
  if (to === STATES.COMPLETED || to === STATES.FAILED) exec.finishedAt = new Date();
  await exec.save();
  emitUpdate(exec);
  return exec;
}

// Status same rehta hai (step progress), bas save + event
async function checkpoint(exec) {
  await exec.save();
  emitUpdate(exec);
}

module.exports = { STATES, TRANSITIONS, events, canTransition, transition, checkpoint, emitUpdate, toPayload };