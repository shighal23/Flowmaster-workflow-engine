const mongoose = require('mongoose');
const { NODE_TYPES } = require('../services/validation');

const { Schema } = mongoose;

const nodeSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: NODE_TYPES, required: true },
    label: { type: String },
    position: {
      x: { type: Number, default: 0 },
      y: { type: Number, default: 0 },
    },
    // Engine ke liye settings, e.g. { maxAttempts: 3, failRate: 0.2 }
    config: { type: Schema.Types.Mixed, default: {} },
    // React Flow ka extra data (frontend jo chahe rakh sakta hai)
    data: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false, id: false, minimize: false }
);

const edgeSchema = new Schema(
  {
    id: { type: String, required: true },
    source: { type: String, required: true },
    target: { type: String, required: true },
    sourceHandle: { type: String },
    targetHandle: { type: String },
  },
  { _id: false, id: false }
);

const workflowSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    // 0 = kabhi publish nahi hua. Har publish pe +1
    version: { type: Number, default: 0 },
    publishedAt: { type: Date },
    nodes: { type: [nodeSchema], default: [] },
    edges: { type: [edgeSchema], default: [] },
  },
  { timestamps: true, minimize: false }
);

workflowSchema.index({ tenantId: 1, updatedAt: -1 });

module.exports = mongoose.model('Workflow', workflowSchema);