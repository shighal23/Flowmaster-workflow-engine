const mongoose = require('mongoose');

const { Schema } = mongoose;

const EXECUTION_STATES = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'COMPENSATING'];
const STEP_STATES = [
  'RUNNING',
  'RETRYING',
  'SUCCESS',
  'FAILED',
  'COMPENSATED',
  'COMPENSATION_FAILED',
];

const stepSchema = new Schema(
  {
    nodeId: { type: String, required: true },
    type: { type: String },
    label: { type: String },
    status: { type: String, enum: STEP_STATES, default: 'RUNNING' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number },
    output: { type: Schema.Types.Mixed },
    error: { type: String },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    compensatedAt: { type: Date },
    compensationError: { type: String },
  },
  { _id: false, id: false }
);

const executionSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    workflowId: { type: Schema.Types.ObjectId, ref: 'Workflow', required: true, index: true },
    workflowName: { type: String },
    workflowVersion: { type: Number },
    status: { type: String, enum: EXECUTION_STATES, default: 'PENDING' },
    currentNodeId: { type: String },
    steps: { type: [stepSchema], default: [] },
    input: { type: Schema.Types.Mixed, default: {} },
    output: { type: Schema.Types.Mixed },
    error: { type: String },
    // Dead-letter queue: retries khatam hone ke baad fail hui executions
    inDeadLetter: { type: Boolean, default: false, index: true },
    deadLetterReason: { type: String },
    deadLetteredAt: { type: Date },
    startedAt: { type: Date },
    finishedAt: { type: Date },
  },
  { timestamps: true, minimize: false }
);

executionSchema.index({ tenantId: 1, createdAt: -1 });
executionSchema.index({ tenantId: 1, status: 1 });

const Execution = mongoose.model('Execution', executionSchema);
Execution.EXECUTION_STATES = EXECUTION_STATES;
module.exports = Execution;