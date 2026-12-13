const router = require('express').Router();
const mongoose = require('mongoose');
const Workflow = require('../models/Workflow');
const Execution = require('../models/Execution');
const auth = require('../middleware/auth');
const tenant = require('../middleware/tenant');
const { validateWorkflow } = require('../services/validation');
const { runExecution } = require('../engine').default;
const { emitUpdate } = require('../engine/stateMachine');

const MAX_NODES = 200;
const MAX_EDGES = 400;

// Sab routes: login + active company zaroori
router.use(auth, tenant);

router.param('id', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: 'Invalid workflow id' });
  }
  next();
});

// Workflow sirf usi tenant ka milega
const findOwn = (req) => Workflow.findOne(tenant.scope(req, { _id: req.params.id }));

const notFound = (res) => res.status(404).json({ success: false, message: 'Workflow not found' });

function graphError(nodes, edges) {
  if (!Array.isArray(nodes) || !Array.isArray(edges)) return 'nodes and edges must be arrays';
  if (nodes.length > MAX_NODES) return `A workflow can have at most ${MAX_NODES} nodes`;
  if (edges.length > MAX_EDGES) return `A workflow can have at most ${MAX_EDGES} edges`;
  return null;
}

// ---------- LIST ----------
router.get('/', async (req, res, next) => {
  try {
    const docs = await Workflow.find(tenant.scope(req))
      .select('name description status version publishedAt createdAt updatedAt nodes')
      .sort({ updatedAt: -1 })
      .lean();
    const data = docs.map(({ nodes, ...rest }) => ({ ...rest, nodeCount: (nodes || []).length }));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// ---------- CREATE (draft) ----------
router.post('/', async (req, res, next) => {
  try {
    const { name, description = '', nodes = [], edges = [] } = req.body || {};
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ success: false, message: 'Workflow name is required' });
    }
    const problem = graphError(nodes, edges);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const workflow = await Workflow.create({
      tenantId: req.tenantId, // body se kabhi nahi
      createdBy: req.user._id,
      name,
      description,
      nodes,
      edges,
      status: 'draft',
    });
    res.status(201).json({ success: true, data: workflow });
  } catch (err) {
    next(err);
  }
});

// ---------- GET ONE ----------
router.get('/:id', async (req, res, next) => {
  try {
    const workflow = await findOwn(req);
    if (!workflow) return notFound(res);
    res.json({ success: true, data: workflow });
  } catch (err) {
    next(err);
  }
});

// ---------- UPDATE ----------
router.put('/:id', async (req, res, next) => {
  try {
    const workflow = await findOwn(req);
    if (!workflow) return notFound(res);

    const { name, description, nodes, edges } = req.body || {};
    const problem = graphError(nodes === undefined ? [] : nodes, edges === undefined ? [] : edges);
    if (problem) return res.status(400).json({ success: false, message: problem });
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ success: false, message: 'Workflow name cannot be empty' });
    }

    if (name !== undefined) workflow.name = name;
    if (description !== undefined) workflow.description = description;
    if (nodes !== undefined) workflow.nodes = nodes;
    if (edges !== undefined) workflow.edges = edges;

    // Edit ke baad dobara validate + publish zaroori
    workflow.status = 'draft';

    await workflow.save();
    res.json({ success: true, data: workflow });
  } catch (err) {
    next(err);
  }
});

// ---------- DELETE ----------
router.delete('/:id', async (req, res, next) => {
  try {
    const workflow = await Workflow.findOneAndDelete(tenant.scope(req, { _id: req.params.id }));
    if (!workflow) return notFound(res);
    res.json({ success: true, message: 'Workflow deleted' });
  } catch (err) {
    next(err);
  }
});

// ---------- VALIDATE ----------
router.post('/:id/validate', async (req, res, next) => {
  try {
    const workflow = await findOwn(req);
    if (!workflow) return notFound(res);
    res.json({ success: true, data: validateWorkflow(workflow.toObject()) }); // { valid, errors }
  } catch (err) {
    next(err);
  }
});

// ---------- PUBLISH ----------
router.post('/:id/publish', async (req, res, next) => {
  try {
    const workflow = await findOwn(req);
    if (!workflow) return notFound(res);

    const result = validateWorkflow(workflow.toObject());
    if (!result.valid) {
      return res.status(400).json({
        success: false,
        message: 'Workflow is invalid, fix the errors before publishing',
        errors: result.errors,
      });
    }

    workflow.status = 'published';
    workflow.version += 1;
    workflow.publishedAt = new Date();
    await workflow.save();
    res.json({ success: true, data: workflow });
  } catch (err) {
    next(err);
  }
});

// ---------- RUN ----------
router.post('/:id/run', async (req, res, next) => {
  try {
    const workflow = await findOwn(req);
    if (!workflow) return notFound(res);

    if (workflow.status !== 'published') {
      return res.status(400).json({ success: false, message: 'Publish the workflow before running it' });
    }
    const result = validateWorkflow(workflow.toObject());
    if (!result.valid) {
      return res.status(400).json({ success: false, message: 'Workflow is invalid', errors: result.errors });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const execution = await Execution.create({
      tenantId: req.tenantId,
      workflowId: workflow._id,
      workflowName: workflow.name,
      workflowVersion: workflow.version,
      input: body,
    });
    emitUpdate(execution);

    // await nahi: engine background me chalta hai, response turant jaata hai
    runExecution(execution._id).catch((err) => console.error('[engine] crashed:', err));

    res.status(202).json({ success: true, data: execution });
  } catch (err) {
    next(err);
  }
});

module.exports = router;